CREATE OR REPLACE FUNCTION public.capture_register_import(_kind text, _file_name text, _raw_text text, _account_id uuid, _records jsonb, _parser_version text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE uid uuid:=auth.uid(); tid uuid:=public.get_my_tenant(); sid uuid; jid uuid; eid uuid; rec jsonb; hash text;
BEGIN
 IF uid IS NULL OR tid IS NULL THEN RAISE EXCEPTION 'Sign in to import'; END IF;
 SELECT id INTO sid FROM capture_sources WHERE user_id=uid AND tenant_id=tid AND kind=_kind AND enabled FOR UPDATE;
 IF sid IS NULL THEN RAISE EXCEPTION 'Source consent is required'; END IF;
 IF _raw_text IS NULL OR _file_name IS NULL OR _records IS NULL OR length(_raw_text)=0 OR octet_length(_raw_text)>1000000 OR length(_file_name)>255 OR jsonb_typeof(_records)<>'array' OR jsonb_array_length(_records)>200 OR jsonb_array_length(_records)=0 THEN RAISE EXCEPTION 'Import must contain 1–200 records and at most 1 MB of text'; END IF;
 IF (_account_id IS NOT NULL OR _kind <> 'sms') AND NOT EXISTS(SELECT 1 FROM accounts WHERE id=_account_id AND user_id=uid AND NOT is_archived AND currency='RWF') THEN RAISE EXCEPTION 'Select your active RWF account'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(uid::text||sid::text));
 IF _kind = 'sms' THEN
   SELECT j.id INTO jid FROM capture_import_jobs j JOIN capture_evidence e ON e.job_id=j.id WHERE j.user_id=uid AND j.tenant_id=tid AND j.source_id=sid AND e.user_id=uid AND e.tenant_id=tid AND e.raw_text=_raw_text LIMIT 1;
   IF jid IS NOT NULL THEN RETURN jid; END IF;
 END IF;
 hash:=encode(sha256(convert_to(CASE WHEN _kind='sms' THEN 'carrier-sms:' ELSE _account_id::text END||trim(_raw_text),'UTF8')),'hex');
 SELECT id INTO jid FROM capture_import_jobs WHERE user_id=uid AND source_id=sid AND input_hash=hash;
 IF jid IS NOT NULL THEN RETURN jid; END IF;
 INSERT INTO capture_import_jobs(user_id,tenant_id,source_id,file_name,input_hash,parser_version) VALUES(uid,tid,sid,_file_name,hash,left(_parser_version,100)) RETURNING id INTO jid;
 INSERT INTO capture_evidence(job_id,user_id,tenant_id,raw_text) VALUES(jid,uid,tid,_raw_text) RETURNING id INTO eid;
 FOR rec IN SELECT value FROM jsonb_array_elements(_records) LOOP
 INSERT INTO capture_candidates(job_id,evidence_id,user_id,tenant_id,account_id,amount_minor,currency,direction,treatment,occurred_on,occurred_time,provider,reference,description,category,evidence_excerpt,findings,field_confidence)
 VALUES(jid,eid,uid,tid,_account_id,nullif(rec->>'amount_minor','')::bigint,coalesce(rec->>'currency','RWF'),rec->>'direction',coalesce(rec->>'treatment','unknown'),nullif(rec->>'occurred_on','')::date,nullif(rec->>'occurred_time','')::time,left(coalesce(rec->>'provider','Unknown'),50),nullif(left(rec->>'reference',100),''),left(coalesce(rec->>'description',''),1000),left(coalesce(rec->>'category',''),100),left(coalesce(rec->>'evidence_excerpt',''),4000),coalesce(rec->'findings','[]'),coalesce(rec->'field_confidence','{}'));
 END LOOP;
 INSERT INTO capture_audit_events(user_id,tenant_id,job_id,event,details) VALUES(uid,tid,jid,'import_registered',jsonb_build_object('records',jsonb_array_length(_records),'parser',_parser_version));
 RETURN jid;
END $function$;
REVOKE ALL ON FUNCTION public.capture_register_import(text,text,text,uuid,jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.capture_register_import(text,text,text,uuid,jsonb,text) TO authenticated, service_role;
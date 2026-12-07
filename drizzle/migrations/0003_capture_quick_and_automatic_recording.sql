CREATE TABLE public.capture_settings (
  user_id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  auto_post boolean NOT NULL DEFAULT false,
  account_id uuid,
  consented_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.capture_settings TO authenticated;
GRANT ALL ON public.capture_settings TO service_role;
ALTER TABLE public.capture_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read their capture settings" ON public.capture_settings FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.capture_set_automation(_enabled boolean, _account_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE uid uuid:=auth.uid(); tid uuid:=public.get_my_tenant();
BEGIN
 IF uid IS NULL OR tid IS NULL THEN RAISE EXCEPTION 'Sign in to continue'; END IF;
 IF coalesce(_enabled,false) AND NOT EXISTS(SELECT 1 FROM accounts WHERE id=_account_id AND user_id=uid AND NOT is_archived AND currency='RWF') THEN RAISE EXCEPTION 'Select your active RWF account'; END IF;
 INSERT INTO capture_settings(user_id,tenant_id,auto_post,account_id,consented_at) VALUES(uid,tid,coalesce(_enabled,false),_account_id,CASE WHEN _enabled THEN now() END)
 ON CONFLICT(user_id) DO UPDATE SET tenant_id=tid,auto_post=coalesce(_enabled,false),account_id=coalesce(_account_id,capture_settings.account_id),consented_at=CASE WHEN _enabled THEN now() ELSE capture_settings.consented_at END,updated_at=now();
 INSERT INTO capture_audit_events(user_id,tenant_id,event,details) VALUES(uid,tid,CASE WHEN _enabled THEN 'automation_enabled' ELSE 'automation_disabled' END,jsonb_build_object('account_id',_account_id));
END $function$;

CREATE OR REPLACE FUNCTION public.capture_quick_post(_ids uuid[], _account_id uuid, _automatic boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE uid uuid:=auth.uid(); tid uuid:=public.get_my_tenant(); aid uuid; c public.capture_candidates%ROWTYPE; pay text; cat text; txid uuid;
  posted int:=0; skipped int:=0; today date:=(now() AT TIME ZONE 'Africa/Kigali')::date;
BEGIN
 IF uid IS NULL OR tid IS NULL THEN RAISE EXCEPTION 'Sign in to continue'; END IF;
 IF _ids IS NOT NULL AND cardinality(_ids)>500 THEN RAISE EXCEPTION 'Record at most 500 payments at a time'; END IF;
 IF coalesce(_automatic,false) THEN
   SELECT account_id INTO aid FROM capture_settings WHERE user_id=uid AND tenant_id=tid AND auto_post;
   IF aid IS NULL THEN RETURN jsonb_build_object('posted',0,'skipped',0,'enabled',false); END IF;
 ELSE aid:=_account_id; END IF;
 PERFORM 1 FROM accounts WHERE id=aid AND user_id=uid AND NOT is_archived AND currency='RWF' FOR UPDATE;
 IF NOT FOUND THEN
   IF coalesce(_automatic,false) THEN RETURN jsonb_build_object('posted',0,'skipped',0,'enabled',false); END IF;
   RAISE EXCEPTION 'Select your active RWF account';
 END IF;
 FOR c IN SELECT * FROM capture_candidates WHERE user_id=uid AND tenant_id=tid AND status='needs_review' AND (_ids IS NULL OR id=ANY(_ids)) ORDER BY occurred_on NULLS LAST, occurred_time NULLS LAST, id LIMIT 500 FOR UPDATE LOOP
   pay:=CASE c.provider WHEN 'MTN MoMo' THEN 'MTN MOMO' WHEN 'Airtel Money' THEN 'AIRTEL MONEY' WHEN 'Bank' THEN 'BANK CHEQUE' END;
   IF pay IS NULL OR c.treatment<>'payment' OR c.currency<>'RWF' OR c.amount_minor IS NULL OR c.amount_minor<=0 OR c.amount_minor>1000000000000
      OR c.direction IS NULL OR c.direction NOT IN ('INCOME','EXPENSE') OR c.occurred_on IS NULL OR c.occurred_on>today OR c.occurred_on<'2000-01-01'
      OR c.occurred_time IS NULL OR c.reference IS NULL OR c.reference='' OR coalesce(c.field_confidence->>'clarity','')<>'clear'
      OR EXISTS(SELECT 1 FROM capture_posting_links l WHERE l.user_id=uid AND l.provider=c.provider AND l.reference=c.reference)
      OR EXISTS(SELECT 1 FROM transactions t WHERE t.user_id=uid AND t.account_id=aid AND t.currency='RWF' AND t.type::text=c.direction AND t.total_amount=c.amount_minor AND t.transaction_date=c.occurred_on)
   THEN skipped:=skipped+1; CONTINUE; END IF;
   cat:=coalesce(nullif(trim(c.category),''),CASE WHEN c.direction='INCOME' THEN 'Other income' ELSE 'Other expense' END);
   INSERT INTO transactions(user_id,tenant_id,account_id,transaction_date,transaction_time,category,description,quantity,unit_price,total_amount,final_amount,currency,type,payment_method,status,notes)
   VALUES(uid,tid,aid,c.occurred_on,c.occurred_time,cat,left(c.description,1000),1,c.amount_minor,c.amount_minor,c.amount_minor,'RWF',c.direction::public.transaction_type,pay,'COMPLETED',CASE WHEN coalesce(_automatic,false) THEN 'Recorded automatically by Money Capture' ELSE 'Recorded through Money Capture' END) RETURNING id INTO txid;
   INSERT INTO capture_posting_links(user_id,tenant_id,candidate_id,transaction_id,account_id,provider,reference,treatment,amount_minor,direction,balance_applied) VALUES(uid,tid,c.id,txid,aid,c.provider,c.reference,c.treatment,c.amount_minor,c.direction,true);
   UPDATE accounts SET current_balance=current_balance+CASE WHEN c.direction='INCOME' THEN c.amount_minor ELSE -c.amount_minor END WHERE id=aid AND user_id=uid;
   UPDATE capture_candidates SET account_id=aid,category=cat,status='posted',version=version+1,posted_at=now() WHERE id=c.id;
   INSERT INTO capture_audit_events(user_id,tenant_id,candidate_id,job_id,event,details) VALUES(uid,tid,c.id,c.job_id,CASE WHEN coalesce(_automatic,false) THEN 'auto_posted' ELSE 'quick_posted' END,jsonb_build_object('transaction_id',txid,'amount',c.amount_minor,'account_id',aid));
   posted:=posted+1;
 END LOOP;
 RETURN jsonb_build_object('posted',posted,'skipped',skipped,'enabled',true);
END $function$;

REVOKE EXECUTE ON FUNCTION public.capture_set_automation(boolean, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.capture_quick_post(uuid[], uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.capture_set_automation(boolean, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.capture_quick_post(uuid[], uuid, boolean) TO authenticated, service_role;
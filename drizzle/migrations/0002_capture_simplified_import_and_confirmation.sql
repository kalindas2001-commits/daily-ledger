DO $migration$
DECLARE definition text;
BEGIN
 SELECT pg_get_functiondef('public.capture_register_import(text,text,text,uuid,jsonb,text)'::regprocedure) INTO definition;
 IF position('(_account_id IS NOT NULL OR _kind <> ''sms'')' IN definition) = 0 THEN RAISE EXCEPTION 'Unexpected import function; no changes applied'; END IF;
 definition := replace(definition, '(_account_id IS NOT NULL OR _kind <> ''sms'')', '_account_id IS NOT NULL');
 definition := replace(definition, 'IF _kind = ''sms'' THEN', 'IF _kind IN (''sms'',''document'',''statement'') THEN');
 definition := replace(definition, 'CASE WHEN _kind=''sms'' THEN ''carrier-sms:'' ELSE _account_id::text END', '''capture-evidence:''');
 EXECUTE definition;
 SELECT pg_get_functiondef('public.capture_resolve(uuid,integer,text,jsonb,uuid,boolean)'::regprocedure) INTO definition;
 IF position('cat:=trim(coalesce(_fields->>''category'',c.category))' IN definition) = 0 THEN RAISE EXCEPTION 'Unexpected decision function; no changes applied'; END IF;
 definition := replace(definition, 'cat:=trim(coalesce(_fields->>''category'',c.category))', 'cat:=trim(coalesce(_fields->>''category'',c.category,''''))');
 definition := replace(definition, 'c.occurred_time,''12:00''::time', 'c.occurred_time');
 definition := replace(definition, 'dat>current_date', 'dat>(now() AT TIME ZONE ''Africa/Kigali'')::date');
 definition := replace(definition, 'IF _action=''match'' THEN', 'IF c.status NOT IN (''needs_review'',''deferred'') THEN RAISE EXCEPTION ''Only pending or deferred records can be confirmed''; END IF;
 IF tim IS NULL OR coalesce((_fields->>''payment_confirmed'')::boolean,false)=false THEN RAISE EXCEPTION ''Confirm the completed payment and its original time''; END IF;
 IF c.treatment NOT IN (''payment'',''fee'',''unknown'') THEN RAISE EXCEPTION ''This financial treatment requires separate review''; END IF;
 IF _action=''match'' THEN');
 EXECUTE definition;
END
$migration$;
REVOKE ALL ON FUNCTION public.capture_register_import(text,text,text,uuid,jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.capture_register_import(text,text,text,uuid,jsonb,text) TO authenticated;
REVOKE ALL ON FUNCTION public.capture_resolve(uuid,integer,text,jsonb,uuid,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.capture_resolve(uuid,integer,text,jsonb,uuid,boolean) TO authenticated;
-- Read-only postflight. Every result should be true.
with expected as (
  select unnest(array['branch','currency','direction','amount','fx_rate_to_usd',
    'kind','entry_date','note','recorded_by','source','source_ref']) as col
), rpc as (
  select unnest(array[
    'public.cargo_record_payment_v1(text,uuid,text,text,uuid,text,numeric,numeric,text,text,date,uuid)'::regprocedure,
    'public.cargo_void_payment_v1(uuid,uuid,text)'::regprocedure
  ]) as fn
)
select
  (select bool_and(has_column_privilege('service_role', 'public.ledger_cash_entries', col, 'INSERT')) from expected) as can_post,
  not has_table_privilege('service_role', 'public.ledger_cash_entries', 'INSERT,UPDATE,DELETE,TRUNCATE')
    and not has_any_column_privilege('service_role', 'public.ledger_cash_entries', 'UPDATE')
    and not exists (
      select 1 from pg_attribute
      where attrelid = 'public.ledger_cash_entries'::regclass and attnum > 0 and not attisdropped
        and attname not in (select col from expected)
        and has_column_privilege('service_role', attrelid, attnum, 'INSERT')
    ) as service_writes_limited,
  (select bool_and(has_function_privilege('service_role', fn, 'EXECUTE')
      and not has_function_privilege('anon', fn, 'EXECUTE')
      and not has_function_privilege('authenticated', fn, 'EXECUTE')) from rpc) as rpc_server_only,
  (select relrowsecurity from pg_class where oid = 'public.ledger_cash_entries'::regclass) as ledger_rls,
  not has_any_column_privilege('anon', 'public.ledger_cash_entries', 'INSERT') as no_anonymous_insert;

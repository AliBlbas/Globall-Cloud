-- Read-only additions to the existing owner report. Keep the same role
-- check, Erbil period boundaries, receipt rules and grants. Do not replace
-- a different version of the report if it was changed independently.
do $patch$
declare
  prior text := pg_get_functiondef('public.gc_management_report(uuid,text,date)'::regprocedure);
  start_marker constant text := $old$  select jsonb_build_object(
    'unassigned',(select count(*) from public.ledger_cash_entries where branch is null or entry_date is null),
    'decisions',(select count(*) from public.gc_finance_requests f where not exists(
        select from public.gc_finance_decisions d where d.request_id=f.id)),$old$;
  end_marker constant text := $old$    'flags',coalesce((select jsonb_object_agg(kind,n) from (select kind,count(*) n from public.gc_warehouse_flags group by kind) f),'{}')$old$;
  revised text;
begin
  if position(start_marker in prior)=0 or position(end_marker in prior)=0
     or position('gc_forbidden' in prior)=0 or position('branch_checks' in prior)>0 then
    raise exception 'Unexpected management report. Check the current definition.';
  end if;
  -- A scan discrepancy is attributed to the load's origin. Missing means
  -- units not yet confirmed in Erbil, not lost or delivered items.
  revised := replace(prior,start_marker,$new$  with open_requests as materialized (
    select f.branch from public.gc_finance_requests f where not exists(
        select from public.gc_finance_decisions d where d.request_id=f.id)
  ), issues as materialized (
    select origin,kind,expected,actual from public.gc_warehouse_flags
  ), by_place as (
    select origin as place,kind,
       case when kind='missing' then greatest(expected-actual,0)
            when kind='extra' then greatest(actual-expected,0) else 0 end as units
    from issues
    union all
    select branch,'review',0 from open_requests
  ), checks as (
    select case when place in ('dubai','china','usa','hawler') then place
                when place='erbil' then 'hawler' else 'unknown' end as branch,
      count(*) filter(where kind='missing') as missing_rows,
      coalesce(sum(units) filter(where kind='missing'),0) as missing_units,
      coalesce(sum(units) filter(where kind='extra'),0) as extra_units,
      count(*) filter(where kind in ('waiting','wrong_owner')) as ownership,
      count(*) filter(where kind='review') as requests
    from by_place where kind in ('missing','extra','waiting','wrong_owner','review') group by 1
  )
  select jsonb_build_object(
    'unassigned',(select count(*) from public.ledger_cash_entries where branch is null or entry_date is null),
    'decisions',(select count(*) from open_requests),
    'branch_checks',coalesce((select jsonb_agg(to_jsonb(x) order by x.branch) from checks x),'[]'),$new$);
  revised := replace(revised,end_marker,$new$    'flags',coalesce((select jsonb_object_agg(kind,n) from (select kind,count(*) n from issues group by kind) f),'{}')$new$);
  execute revised;
end $patch$;

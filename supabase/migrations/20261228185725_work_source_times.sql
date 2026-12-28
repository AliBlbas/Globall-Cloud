-- Keep each version tied only to the facts that require a review.
-- The timestamps describe the source record and the last applicable staff
-- action. They do not claim to be the time a discrepancy was first observed.
-- This private helper retains its caller, argument list, result shape and ACL.
create or replace function private.gc_work_rows(who public.staff,p_load uuid,p_subject uuid default null,p_kind text default null)
returns table(kind text, subject uuid, scope text, load_id uuid, label text, facts jsonb, version text,
  revision int, state text, responsible uuid, owner_name text, deadline timestamptz, late boolean)
language sql stable security invoker set search_path=''
as $$
  select x.kind,x.subject,x.scope,x.load_id,x.label,
    x.facts || jsonb_strip_nulls(jsonb_build_object(
      'source_at',case when x.kind='proof' then i.delivered_at
                       when x.kind='cash' then cash.created_at
                       else i.created_at end,
      -- Match the 25-row finance review order only on a detail read. Page
      -- numbers are hints. The panel checks the identity again before display.
      'review_page',case
        when p_subject is not null and x.kind='cash' then (
          select q.pg from (select r.id,(row_number() over(order by r.entry_date,r.created_at,r.id)-1)/25 pg
            from public.ledger_cash_entries r where r.branch is null) q where q.id=x.subject)
        when p_subject is not null and x.kind='cost' then (
          select q.pg from (select g.id,(row_number() over(order by (g.status='closed') desc,g.load_code,g.gc_code,g.id)-1)/25 pg
            from public.gc_cost_gaps g) q where q.id=x.subject)
        end,
      'last_action_at',case when e.version=x.version and e.scope=x.scope then e.recorded_at end)),
    x.version,coalesce(e.revision,0),
    case when e.revision is null then 'new' when e.version<>x.version or e.scope<>x.scope then 'changed'
         when e.action='approve' then 'reviewed' when e.action='propose' then 'pending'
         when e.action='return' then 'returned' else 'assigned' end,
    case when e.version=x.version and e.scope=x.scope then e.responsible end,
    case when e.version=x.version and e.scope=x.scope then s.full_name end,
    case when e.version=x.version and e.scope=x.scope then e.deadline end,
    coalesce(e.version=x.version and e.scope=x.scope and e.deadline<statement_timestamp() and e.action<>'approve',false)
  from private.gc_work_sources(p_load,p_subject,p_kind) x
  left join public.cargo_load_items i
    on x.kind in ('recipient','mismatch','shortage','overage','cost','proof')
    and i.id=x.subject and i.load_id=x.load_id
  left join public.ledger_cash_entries cash on x.kind='cash' and cash.id=x.subject
  left join lateral (select e.* from private.gc_work_events e
    where e.kind=x.kind and e.subject=x.subject order by e.revision desc limit 1) e on true
  left join public.staff s on s.id=e.responsible
  where (p_kind is null or p_kind=x.kind) and private.gc_work_permitted(who,x.kind,x.scope)
$$;
revoke all on function private.gc_work_rows(public.staff,uuid,uuid,text) from public,anon,authenticated,service_role;

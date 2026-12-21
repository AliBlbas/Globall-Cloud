-- Extend the same audited, branch-scoped queue. No source data or prior decisions are rewritten.
alter table private.gc_work_events drop constraint gc_work_events_kind_check,
 add constraint gc_work_events_kind_check check(kind in ('recipient','mismatch','cost','cash','inventory','stock','delay','proof','shortage','overage'));

create or replace function private.gc_work_permitted(who public.staff,k text,place text)
returns boolean language sql stable security invoker set search_path=''
as $$
  -- Require both the recorded branch and the role's warehouse.
  -- An empty, unknown or inconsistent assignment never widens access.
  with normalized as (
    select case lower(trim(who.branch)) when 'erbil' then 'hawler'
      when 'uae' then 'dubai' else lower(trim(who.branch)) end as branch
  )
  select coalesce(who.active and who.is_active and
    k in ('recipient','mismatch','cost','cash','inventory','stock','delay','proof','shortage','overage') and
    (place in ('dubai','china','hawler','usa') or (place='unassigned' and k='cash')) and
    (branch='all' or (branch=place and place<>'unassigned')) and
    case
      when who.role in ('super_admin','admin') then true
      when k in ('cash','cost') then who.role in ('accountant','finance')
      when k='delay' then false
      when who.role='warehouse_uae' then place='dubai'
      when who.role='warehouse_china' then place='china'
      when who.role='warehouse_erbil' then place='hawler'
      else who.role in ('warehouse','operations') end,false)
  from normalized
$$;

create or replace function private.gc_work_sources(p_load uuid,p_subject uuid default null,p_kind text default null)
returns table(kind text, subject uuid, scope text, load_id uuid, label text, facts jsonb, version text)
language sql stable security invoker set search_path=''
as $$
  select * from private.gc_work_recipients(p_load,p_subject)
    where p_kind is null or p_kind in ('recipient','mismatch')
  union all
  select 'cost',g.id,g.origin,g.load_id,g.load_code,
    jsonb_build_object('quantity',g.quantity_missing,'unit',g.billing_unit,'price',g.price_missing,
       'carrier',g.carrier_missing,'status',g.status,'item',g.item_type),
    encode(sha256(convert_to(to_jsonb(g)::text,'UTF8')),'hex')
  from public.gc_cost_gaps g where (p_kind is null or p_kind='cost') and (p_subject is null or g.id=p_subject)
    and (p_load is null or g.load_id=p_load)
  union all
  select 'cash',e.id,'unassigned',null,e.source_ref,
    jsonb_build_object('day',e.entry_date,'currency',e.currency,'amount',e.amount,'direction',e.direction),
    encode(sha256(convert_to(jsonb_build_array(e.id,e.source_ref,e.amount,e.currency,e.entry_date,e.direction,e.branch)::text,'UTF8')),'hex')
  from public.ledger_cash_entries e where (p_kind is null or p_kind='cash')
    and (p_subject is null or e.id=p_subject) and p_load is null and e.branch is null
  union all
  select case when r.id is null then 'inventory' else 'stock' end,s.id,s.depot,null,coalesce(s.bin,upper(left(s.id::text,8))),
    jsonb_build_object('type',s.kind,'started',s.created_at,'expected',r.expected,'missing',r.expected-r.matched,'extra',r.extra),
    coalesce(r.id,s.id)::text
  from public.gc_stocktakes s left join public.gc_stocktake_results r on r.stocktake_id=s.id
  where (p_kind is null or p_kind in ('inventory','stock')) and (p_subject is null or s.id=p_subject)
    and p_load is null and (r.id is null or r.expected<>r.matched or r.extra<>0)
  union all
  select 'delay',s.id,'hawler',null,s.reference,
    jsonb_build_object('trip',s.trip_id,'position',s.position,'since',s.updated_at),s.revision::text
  from public.gc_live_stops s where (p_kind is null or p_kind='delay')
    and (p_subject is null or s.id=p_subject) and p_load is null and s.state='delayed'
  union all
  select 'proof',i.id,'hawler',i.load_id,l.load_code,
    jsonb_build_object('day',(i.delivered_at at time zone 'Asia/Baghdad')::date,
      'receiver',nullif(trim(i.delivery_receiver),'') is null,'photo',not evidence.has_photo),
    encode(sha256(convert_to(jsonb_build_array(i.id,i.load_id,i.directory_customer_id,i.gc_code,i.delivery_receiver,i.delivery_photos,extract(epoch from i.delivered_at))::text,'UTF8')),'hex')
  from public.cargo_load_items i join public.cargo_loads l on l.id=i.load_id
  cross join lateral (
    select exists (select 1 from jsonb_array_elements(case when jsonb_typeof(i.delivery_photos)='array' then i.delivery_photos else '[]' end) entry
      where nullif(trim(case when jsonb_typeof(entry)='string' then entry#>>'{}' else entry->>'path' end),'') is not null) as has_photo
  ) evidence
  where (p_kind is null or p_kind='proof') and (p_subject is null or i.id=p_subject)
    and (p_load is null or i.load_id=p_load) and i.delivered_at is not null and
    (nullif(trim(i.delivery_receiver),'') is null or not evidence.has_photo)
  union all
  -- Preserve the assignee as additional cartons are scanned. Changing the manifest or
-- the identity starts a fresh review, and a corrected source ends it immediately.
  select case f.kind when 'missing' then 'shortage' else 'overage' end, f.item_id,
    case f.kind when 'missing' then 'hawler' else f.origin end, f.load_id, f.code,
    jsonb_build_object('expected',f.expected,'actual',f.actual,'gc',f.gc_code,'item',i.item_type,'origin',f.origin),
    encode(sha256(convert_to(jsonb_build_array(f.kind,f.item_id,f.load_id,f.gc_code,i.item_type,
      f.expected,case when f.kind='extra' then f.actual end)::text,'UTF8')),'hex')
  from public.gc_warehouse_flags f join public.cargo_load_items i on i.id=f.item_id and i.load_id=f.load_id
  where f.kind in ('missing','extra')
    and (p_kind is null or (p_kind='shortage' and f.kind='missing') or (p_kind='overage' and f.kind='extra'))
    and (p_load is null or f.load_id=p_load) and (p_subject is null or f.item_id=p_subject)
$$;

create or replace function private.gc_work_queue(p_request jsonb)
returns jsonb language plpgsql volatile security definer set search_path=''
as $$
declare
  uid uuid:=private.gc_self_staff_id();
  me public.staff;
  management boolean;
  mode text:=coalesce(p_request->>'action','list');
  filter_type text:=coalesce(p_request->>'filter','active');
  branch_filter text:=coalesce(p_request->>'branch','all');
  p_load uuid;
  k text:=p_request->>'kind';
  target uuid;
  pg integer;
  current_row record;
  result jsonb;
  choices jsonb;
  trail jsonb;
  details jsonb;
  req uuid;
  expected_revision integer;
  prior private.gc_work_events;
  current_version text:=p_request->>'version';
  worker uuid;
  due timestamptz;
  note_value text:=nullif(btrim(p_request->>'note'),'');
  reference_value text;
  payload_digest text;
begin
  select * into me from public.staff where id=uid and active and is_active;
  if not found or me.role in ('delivery','driver') or uid is distinct from auth.uid() then
    raise exception 'gc_forbidden' using errcode='42501';
  end if;
  management:=me.role in ('super_admin','admin');
  if p_request is null or jsonb_typeof(p_request)<>'object' or octet_length(p_request::text)>5000 then
    raise exception 'gc_invalid' using errcode='22023';
  end if;
  if mode='list' then
    p_load:=(p_request->>'load_id')::uuid;
    pg:=coalesce((p_request->>'page')::int,0);
    if pg not between 0 and 100000 or filter_type not in ('active','mine','unassigned','late','pending','reviewed','recipients','finance','warehouse','delivery')
      or branch_filter not in ('all','dubai','hawler','china','usa','unassigned') then
      raise exception 'gc_invalid' using errcode='22023'; end if;
    with scoped as materialized (
      select x.* from private.gc_work_rows(me,p_load) x where branch_filter='all' or x.scope=branch_filter
    ), filtered as (
      select * from scoped x where
        case filter_type
          when 'reviewed' then x.state='reviewed'
          when 'pending' then x.state='pending'
          when 'mine' then x.state<>'reviewed' and x.responsible=uid
          when 'unassigned' then x.responsible is null
          when 'late' then x.late
          when 'recipients' then x.kind in ('recipient','mismatch') and x.state<>'reviewed'
          when 'finance' then x.kind in ('cost','cash') and x.state<>'reviewed'
          when 'warehouse' then x.kind in ('stock','inventory','shortage','overage') and x.state<>'reviewed'
          when 'delivery' then x.kind in ('proof','delay') and x.state<>'reviewed'
          else x.state<>'reviewed' end
    ), batch as (
      select x.*,row_number() over (order by x.late desc,
        case when x.kind='mismatch' then 1 when x.state='pending' then 2 when x.kind='recipient' then 3 when x.kind='delay' then 4 else 5 end,
        x.deadline nulls first,x.kind,x.subject) as pos from filtered x order by pos limit 12 offset 12*pg
    )
    select jsonb_build_object('checked_at',statement_timestamp(),'page',pg,'total',(select count(*) from filtered),
      'counts',jsonb_build_object('active',count(*) filter(where state<>'reviewed'),
        'late',count(*) filter(where late),'mine',count(*) filter(where responsible=uid and state<>'reviewed'),
        'pending',count(*) filter(where state='pending'),'reviewed',count(*) filter(where state='reviewed'),
        'unassigned',count(*) filter(where responsible is null),
        'recipients',count(*) filter(where kind in ('recipient','mismatch') and state<>'reviewed')),
      'rows',coalesce((select jsonb_agg(to_jsonb(b)-'pos' order by b.pos) from batch b),'[]'::jsonb))
      into result from scoped;
    return result;
  end if;

  if mode='history' then
    if not management then raise exception 'gc_forbidden' using errcode='42501'; end if;
    pg:=coalesce((p_request->>'page')::int,0);
    if pg not between 0 and 100000 then raise exception 'gc_invalid' using errcode='22023'; end if;
    select coalesce(jsonb_agg(to_jsonb(x) order by x.recorded_at desc,x.request_id),'[]') into trail from (
      select e.kind,e.subject,e.action,e.recorded_at,e.request_id,e.revision,e.scope,e.document_ref,e.note,e.deadline,
        a.full_name as author,s.full_name as owner_name from private.gc_work_events e
      join public.staff a on a.id=e.actor join public.staff s on s.id=e.responsible
      where private.gc_work_permitted(me,e.kind,e.scope) order by e.recorded_at desc,e.request_id limit 13 offset 12*pg
    ) x;
    return jsonb_build_object('page',pg,'events',trail);
  end if;

  target:=(p_request->>'subject')::uuid;
  if k is null or k not in ('recipient','mismatch','cost','cash','inventory','stock','delay','proof','shortage','overage')
    or target is null or mode not in ('detail','assign','propose','approve','return','reopen') then
    raise exception 'gc_invalid' using errcode='22023'; end if;
  if mode<>'detail' then
    req:=(p_request->>'request_id')::uuid;
    expected_revision:=(p_request->>'revision')::int;
    if req is null or expected_revision is null or current_version is null then
      raise exception 'gc_invalid' using errcode='22023'; end if;
    payload_digest:=encode(sha256(convert_to(p_request::text,'UTF8')),'hex');
    perform pg_advisory_xact_lock(hashtextextended('gc.work.request.'||req,0));
    select * into prior from private.gc_work_events where request_id=req;
    if found then
      if prior.actor<>uid or payload_digest<>prior.request_digest or not private.gc_work_permitted(me,prior.kind,prior.scope)
        then raise exception 'gc_conflict' using errcode='40001'; end if;
      return jsonb_build_object('saved',true,'revision',prior.revision,'replayed',true);
    end if;
    perform pg_advisory_xact_lock(hashtextextended('gc.work.'||k||'.'||target,0));
  end if;
  select x.* into current_row from private.gc_work_rows(me,null,target,k) x where x.kind=k and x.subject=target;
  if not found then raise exception 'gc_unavailable' using errcode='42501'; end if;
  if mode='detail' then
    select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',s.full_name) order by s.full_name,s.id),'[]')
      into choices from private.gc_work_assignable(k,current_row.scope) s
      where management or s.id=uid;
    select coalesce(jsonb_agg(to_jsonb(x) order by x.revision desc),'[]') into trail from (
      select e.revision,e.action,e.recorded_at,e.deadline,e.note,e.document_ref,
        e.version=current_row.version as applicable,a.full_name as author,s.full_name as owner_name
      from private.gc_work_events e join public.staff a on a.id=e.actor join public.staff s on s.id=e.responsible
      where e.kind=k and e.subject=target and e.scope=current_row.scope order by e.revision desc limit 20
    ) x;
    if k in ('recipient','mismatch') then
      select jsonb_build_object('name',i.customer_label,'code',i.gc_code,'load',l.load_code,
        'units',coalesce((select jsonb_agg(jsonb_build_object(
          'kind',u.kind,'tracking_number',u.tracking_number,'gc_code',u.gc_code) order by u.kind,u.tracking_number,u.id)
          from public.cargo_parcels u where u.item_id=target and u.load_id=i.load_id),'[]'))
        into details from public.cargo_load_items i join public.cargo_loads l on l.id=i.load_id where i.id=target and i.load_id=current_row.load_id and l.origin=current_row.scope;
      if not found then raise exception 'gc_conflict' using errcode='40001'; end if;
    end if;
    return jsonb_build_object('row',to_jsonb(current_row),'choices',choices,'events',trail,'details',details,
      'manage',management,'mine',current_row.responsible=uid,'can_reopen',management and auth.jwt()->>'aal'='aal2','can_review',
        management and uid<>current_row.responsible and auth.jwt()->>'aal'='aal2',
      'now',statement_timestamp());
  end if;
  if current_row.revision<>expected_revision or current_row.version<>current_version then
    raise exception 'gc_conflict' using errcode='40001'; end if;
  if note_value is not null and (length(note_value) not between 5 and 300 or note_value~'[[:cntrl:]]' or note_value~*'https?://')
     or (mode<>'assign' and note_value is null) then raise exception 'gc_invalid' using errcode='22023'; end if;
  worker:=current_row.responsible;
  due:=current_row.deadline;
  if mode='assign' then
    if current_row.state in ('pending','reviewed') then raise exception 'gc_conflict' using errcode='40001'; end if;
    worker:=(p_request->>'responsible')::uuid;
    if not management and (worker is distinct from uid or current_row.responsible is not null)
      then raise exception 'gc_forbidden' using errcode='42501'; end if;
    if not exists(select 1 from private.gc_work_assignable(k,current_row.scope) s where s.id=worker) then
      raise exception 'gc_forbidden' using errcode='42501'; end if;
    if coalesce(p_request->>'deadline','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]+)?Z$'
      then raise exception 'gc_invalid' using errcode='22023'; end if;
    due:=(p_request->>'deadline')::timestamptz;
    if due<=statement_timestamp() or due>statement_timestamp()+interval '31 days' then
      raise exception 'gc_invalid' using errcode='22023'; end if;
  elsif k not in ('recipient','stock','proof') then
    raise exception 'gc_source_only' using errcode='42501';
  elsif mode='propose' then
    if worker is distinct from uid or current_row.state not in ('assigned','returned')
      then raise exception 'gc_forbidden' using errcode='42501'; end if;
    reference_value:=upper(btrim(p_request->>'document_ref'));
    if coalesce(reference_value,'')!~'^[A-Z0-9][A-Z0-9./_-]{4,47}$' or reference_value!~'[A-Z]' or reference_value!~'[0-9]'
      or reference_value~'^GC[-_]?[0-9]+$' or (p_request->'confirmed') is distinct from 'true'::jsonb then
      raise exception 'gc_invalid' using errcode='22023'; end if;
    -- Never reuse a receipt for two different name-only consignments.
    if k='recipient' then
      perform pg_advisory_xact_lock(hashtextextended('gc.receipt.'||reference_value,0));
      if exists(select 1 from private.gc_work_events e where e.kind='recipient' and e.document_ref=reference_value
          and e.subject<>target) then raise exception 'gc_reference_used' using errcode='23505'; end if;
    end if;
  else
    if not management or (auth.jwt()->>'aal') is distinct from 'aal2'
      or (p_request->'confirmed') is distinct from 'true'::jsonb
      or not exists(select 1 from auth.sessions a join auth.mfa_factors f on f.id=a.factor_id and a.user_id=f.user_id
         where a.id=(auth.jwt()->>'session_id')::uuid and a.user_id=uid and a.aal::text='aal2' and f.status='verified')
      then raise exception 'gc_forbidden' using errcode='42501'; end if;
    if mode='reopen' then
      if current_row.state<>'reviewed' then raise exception 'gc_conflict' using errcode='40001'; end if;
    else
      if worker=uid or current_row.state<>'pending' then raise exception 'gc_forbidden' using errcode='42501'; end if;
      if mode='approve' then
        select e.document_ref into reference_value from private.gc_work_events e
          where e.kind=k and e.subject=target and e.action='propose' and e.revision=current_row.revision;
      end if;
    end if;
  end if;
  insert into private.gc_work_events(request_id,request_digest,kind,subject,revision,scope,load_id,version,
    action,responsible,actor,deadline,document_ref,note)
    values(req,payload_digest,k,target,expected_revision+1,current_row.scope,current_row.load_id,current_version,
      mode,worker,uid,due,reference_value,note_value);
  return jsonb_build_object('saved',true,'revision',expected_revision+1,'replayed',false);
end $$;



-- Keep all prior privileges, including the restricted authenticated RPC wrapper.
revoke all on function private.gc_work_sources(uuid,uuid,text),private.gc_work_permitted(public.staff,text,text) from public,anon,authenticated,service_role;
revoke all on function private.gc_work_queue(jsonb) from public,anon,service_role;
grant execute on function private.gc_work_queue(jsonb) to authenticated;

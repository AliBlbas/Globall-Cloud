-- Use the same receipt target as the load, scanner and customer journey.
-- One declared box with several loose labels must stay visible after scan one.
-- The origin's declaration is retained separately for the surplus-label check.
create or replace view public.gc_warehouse_flags with (security_invoker=true) as
with lines as (
  select l.id,l.load_code,l.origin,i.id as item_id,i.gc_code,
    case when i.packed_parcels>0 then 0 else i.boxes end as boxes,
    (i.expected-i.shared)::int as expected,
    (i.registered-i.shared)::int as registered,(i.scanned-i.shared_scanned)::int as scanned,l.status
  from public.gc_erbil_receipt_lines i join public.cargo_loads l on l.id=i.load_id
  where l.status<>'closed' and i.delivered_at is null
)
select 'missing' as kind,id as load_id,load_code as code,origin,item_id,gc_code,null::text as tracking,
  expected,scanned as actual,null::integer as days
from lines where status='arrived' and scanned<expected
union all
select 'extra',id,load_code,origin,item_id,gc_code,null,boxes,registered,null
from lines where boxes>0 and registered>boxes
union all
select 'late_'||kind,case when kind='load' then id end,code,origin,null,null,null,null,null,-days_left
from public.gc_transit_board where days_left<0
union all
select case when p.id is null then 'waiting' else 'wrong_owner' end,l.id,l.load_code,a.origin,p.item_id,d.gc_code,a.tracking_number,
  a.expected_boxes,null,(now() at time zone 'Asia/Baghdad')::date-(a.created_at at time zone 'Asia/Baghdad')::date
from public.cargo_prealerts a join public.customer_directory d on d.id=a.directory_customer_id
left join public.cargo_parcels p on p.tracking_number=a.tracking_number
left join public.cargo_loads l on l.id=p.load_id
where a.status='waiting' and ((p.id is not null and p.directory_customer_id is distinct from a.directory_customer_id)
  or (p.id is null and a.created_at<=now()-interval '7 days'));

-- An offline scan stays bound to the selected line, load and person even if
-- the label or recipient is corrected in another session. Counts can progress.
create view public.gc_receipt_targets_v1 with (security_invoker=true) as
  select i.id,i.load_id,encode(sha256(convert_to(jsonb_build_array(i.id,i.load_id,
    i.directory_customer_id,i.gc_code,i.customer_label,i.item_type)::text,'UTF8')),'hex') as version
  from public.cargo_load_items i;
revoke all on public.gc_receipt_targets_v1 from public,anon,authenticated,service_role;
grant select on public.gc_receipt_targets_v1 to service_role;

-- Read only. Paging is by scannable unit. A multi-line carton appears once
-- per load, or once in any one of the lines it actually contains.
create function public.gc_receipt_manifest_v1(p_actor uuid,p_load uuid,p_item uuid,p_tab text,p_find text,p_skip int)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  trip public.cargo_loads;
  query_code text:=upper(btrim(coalesce(p_find,'')));
  response jsonb;
begin
  if not ('hawler'=any(public.gc_depots(p_actor))) or not exists(
    select 1 from public.staff where id=p_actor and active is not false and is_active
      and (role<>'warehouse_erbil' or lower(btrim(branch)) in ('all','hawler','erbil'))
  ) then raise exception 'gc_forbidden'; end if;
  if p_tab is null or p_tab not in ('missing','received','issues','find') or p_skip is null or p_skip not between 0 and 10000000
    or length(query_code)>100 or query_code~'[[:cntrl:]]' or ((p_tab='find')<>(query_code<>'')) then
    raise exception 'gc_manifest_invalid';
  end if;
  select * into trip from public.cargo_loads where id=p_load and status in ('shipped','arrived');
  if not found or (p_item is not null and not exists(select 1 from public.cargo_load_items where id=p_item and load_id=p_load))
    then raise exception 'gc_receipt_changed'; end if;

  with lines as materialized (
    select i.id,i.item_type,i.customer_label,i.gc_code,i.boxes,i.pieces,i.delivered_at,
      i.expected-case when p_item is null then i.shared else 0 end as expected,
      i.registered-case when p_item is null then i.shared else 0 end as registered,
      i.scanned-case when p_item is null then i.shared_scanned else 0 end as scanned,
      greatest(0,i.expected-i.registered) as unlabelled,
      case when i.expected=0 then 'unknown'
           when i.expected>i.registered then 'unlabelled'
           when i.packed_parcels=0 and i.boxes>0 and i.registered>i.boxes then 'extra'
           when i.delivered_at is not null and i.scanned<i.expected then 'handed_over'
      end as issue
    from public.gc_erbil_receipt_lines i where i.load_id=p_load and (p_item is null or i.id=p_item)
  ), units as materialized (
    select p.id,p.item_id,p.tracking_number as tracking,p.kind,1 as members,p.erbil_scanned_at as stamp,
      p.erbil_scanned_by as actor,p.delivered_at is not null as handed_over
    from public.cargo_parcels p where p.load_id=p_load and p.packed_carton_id is null and (p_item is null or p.item_id=p_item)
    union all
    select b.id,coalesce(p_item,b.item_id),b.code,'packed',b.parcel_count,b.erbil_scanned_at,b.erbil_scanned_by,false
    from public.cargo_packed_cartons b where b.load_id=p_load and b.reopened_at is null
      and (p_item is null or p_item=any(b.item_ids))
  ), matches as (
    select u.* from units u join lines i on i.id=u.item_id
    where case p_tab
      when 'missing' then u.stamp is null
      when 'received' then u.stamp is not null
      when 'find' then case when query_code~'^GC[ -]?[0-9]+$'
        then translate(upper(i.gc_code),' -','')=translate(query_code,' -','')
        else strpos(upper(u.tracking),query_code)>0
        or (u.kind='packed' and exists(select 1 from public.cargo_parcels a
          where a.load_id=p_load and a.packed_carton_id=u.id and strpos(upper(a.tracking_number),query_code)>0)) end
      else false end
  ), selected as (
    select * from matches order by stamp desc nulls first,tracking,id limit 25 offset p_skip
  ), batch as (
    select s.item_id,s.tracking,s.kind,s.members,s.stamp,s.handed_over,op.full_name as operator,
      h.scanned_at as loaded_at
    from selected s left join public.staff op on op.id=s.actor
    left join public.gc_loading_checks h on h.load_id=p_load and h.pass=trip.loading_pass
      and h.unit_id=s.id and h.tracking=s.tracking and h.voided_at is null
    union all
    (select i.id,null,null,null,null,false,null,null from lines i
      where p_tab='issues' and i.issue is not null order by i.id limit 25 offset p_skip)
  ), listed as (
    select b.*,i.item_type,i.customer_label,i.gc_code,i.boxes,i.pieces,i.issue,i.expected,i.registered,i.scanned,
      i.unlabelled,t.version,i.delivered_at is null and not b.handed_over as scannable
    from batch b join lines i on i.id=b.item_id join public.gc_receipt_targets_v1 t on t.id=b.item_id
  )
  select jsonb_build_object('load_id',p_load,'load_code',trip.load_code,'status',trip.status,
    'tab',p_tab,'skip',p_skip,'item_id',p_item,'checked_at',statement_timestamp(),
    'expected',coalesce(sum(expected),0),'registered',coalesce(sum(registered),0),'scanned',coalesce(sum(scanned),0),
    'unlabelled',coalesce(sum(unlabelled),0),'unknown',count(*) filter(where issue='unknown'),
    'issues',count(*) filter(where issue is not null),
    'total',case when p_tab='issues' then count(*) filter(where issue is not null) else (select count(*) from matches) end,
    'focus',(select jsonb_build_object('item_id',i.id,'gc_code',i.gc_code,'customer_label',i.customer_label,
      'item_type',i.item_type,'version',t.version,'scannable',i.delivered_at is null) from lines i
      join public.gc_receipt_targets_v1 t on t.id=i.id where i.id=p_item),
    'units',(select jsonb_build_object('carriers',count(*) filter(where kind='carrier'),
      'stickers',count(*) filter(where kind='sticker'),'cartons',count(*) filter(where kind='packed'),
      'inside',coalesce(sum(members) filter(where kind='packed'),0)) from units),
    'rows',coalesce((select jsonb_agg(to_jsonb(b) order by b.stamp desc nulls first,b.tracking,b.item_id) from listed b),'[]'))
    into response from lines;
  return response;
end $$;

-- Constrain this mode to one line. A code from another line in the same
-- load must never reach the general load confirmation or notification path.
create function public.gc_scan_receipt_line_v1(p_actor uuid,p_load uuid,p_item uuid,p_version text,p_tracking text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  chosen public.cargo_load_items;
  scan jsonb;
  actual uuid;
begin
  if not ('hawler'=any(public.gc_depots(p_actor))) or not exists(
    select 1 from public.staff where id=p_actor and active is not false and is_active
      and (role<>'warehouse_erbil' or lower(btrim(branch)) in ('all','hawler','erbil'))
  ) then raise exception 'gc_forbidden'; end if;
  if p_load is null or p_item is null or p_tracking is null or btrim(p_tracking)=''
    or p_version is null or p_version!~'^[0-9a-f]{64}$' then raise exception 'gc_manifest_invalid'; end if;
  perform 1 from public.cargo_loads where id=p_load and status in ('shipped','arrived') for update;
  if not found then raise exception 'gc_receipt_changed'; end if;
  select * into chosen from public.cargo_load_items where id=p_item and load_id=p_load and delivered_at is null for share;
  if not found or not exists(select 1 from public.gc_receipt_targets_v1 where id=p_item and version=p_version)
    then raise exception 'gc_receipt_changed'; end if;

  -- Lock the actual label before accepting it. No customer or load information
  -- about an unrelated barcode is returned.
  select id into actual from public.cargo_parcels where load_id=p_load and item_id=p_item and tracking_number=p_tracking
    and delivered_at is null and directory_customer_id is not distinct from chosen.directory_customer_id
    and gc_code is not distinct from chosen.gc_code for update;
  if not found then
    select id into actual from public.cargo_packed_cartons where load_id=p_load and p_item=any(item_ids)
      and code=p_tracking and reopened_at is null and directory_customer_id=chosen.directory_customer_id
      and gc_code=chosen.gc_code for update;
  end if;
  if actual is null then raise exception 'gc_wrong_receipt_line'; end if;
  scan:=public.cargo_erbil_scan_v2(p_tracking,p_actor,p_load,null,null);
  if scan->>'outer_required'='true' then return scan; end if;
  if scan->>'parcel_id' is distinct from actual::text or scan#>>'{load,id}' is distinct from p_load::text then
    raise exception 'gc_receipt_changed';
  end if;
  -- A carton shared by two product lines updates both. Show progress for
  -- the line the operator chose even if it is not the carton's anchor.
  if scan#>>'{item,id}' is distinct from p_item::text then
    if not coalesce((scan#>'{packed,item_ids}') ? p_item::text,false) then raise exception 'gc_wrong_receipt_line'; end if;
    scan:=scan||public.gc_scan_load_progress(p_load,p_item)||jsonb_build_object('item',to_jsonb(chosen));
  end if;
  return scan;
end $$;
revoke all on function public.gc_receipt_manifest_v1(uuid,uuid,uuid,text,text,int),
  public.gc_scan_receipt_line_v1(uuid,uuid,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.gc_receipt_manifest_v1(uuid,uuid,uuid,text,text,int),
  public.gc_scan_receipt_line_v1(uuid,uuid,uuid,text,text) to service_role;

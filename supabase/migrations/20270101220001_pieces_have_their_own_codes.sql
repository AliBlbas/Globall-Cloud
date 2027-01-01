-- A line is received in steps. A box gets a code, and so do loose pieces, one
-- for each piece or one for all of them. So a line has as many codes as steps,
-- at most its boxes and pieces together. Only codes above that total are extra.
-- The departure check compared the two numbers for equality, and the Erbil
-- list and the owner's warnings looked at the boxes alone: correct lines were
-- reported as having extra codes, and a load with them needed a reason to leave.
create or replace view public.gc_warehouse_flags with (security_invoker=true) as
with lines as (
  select l.id,l.load_code,l.origin,i.id as item_id,i.gc_code,
    case when i.packed_parcels>0 then 0 else i.boxes end as boxes,i.boxes+coalesce(i.pieces,0) as declared,
    (i.expected-i.shared)::int as expected,
    (i.registered-i.shared)::int as registered,(i.scanned-i.shared_scanned)::int as scanned,l.status
  from public.gc_erbil_receipt_lines i join public.cargo_loads l on l.id=i.load_id
  where l.status<>'closed' and i.delivered_at is null
)
select 'missing' as kind,id as load_id,load_code as code,origin,item_id,gc_code,null::text as tracking,
  expected,scanned as actual,null::integer as days
from lines where status='arrived' and scanned<expected
union all
select 'extra',id,load_code,origin,item_id,gc_code,null,declared,registered,null
from lines where boxes>0 and registered>declared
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

create or replace view public.gc_loading_lines with (security_invoker=true) as
 select i.load_id,i.id as item_id,i.gc_code,i.item_type,i.customer_label,
   (i.expected-i.shared) as expected,(i.registered-i.shared) as registered,i.boxes,
   greatest(0,i.expected-i.registered) as unlabelled,
   case when i.erbil_arrived_at is not null or i.delivered_at is not null then 'moved'
        when i.expected=0 then 'unknown'
        when i.expected>i.registered then 'unlabelled'
        when i.packed_parcels=0 and i.boxes>0 and i.registered>i.boxes+coalesce(i.pieces,0) then 'extra'
   end as issue
 from public.gc_erbil_receipt_lines i;

-- The Erbil list keeps its own text. Change one condition and nothing else, and
-- stop when the function is not the one that was checked.
do $patch$
declare
  prior text := pg_get_functiondef('public.gc_receipt_manifest_v1(uuid,uuid,uuid,text,text,integer)'::regprocedure);
  rule constant text := $rule$when i.packed_parcels=0 and i.boxes>0 and i.registered>i.boxes then 'extra'$rule$;
begin
  if (length(prior)-length(replace(prior,rule,'')))<>length(rule) then
    raise exception 'Unexpected receipt manifest. Check the current definition.';
  end if;
  execute replace(prior,rule,$rule$when i.packed_parcels=0 and i.boxes>0 and i.registered>i.boxes+coalesce(i.pieces,0) then 'extra'$rule$);
end $patch$;

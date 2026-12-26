-- Customer inbox. The Edge Function supplies both identities after getUser().
-- Reading a page never acknowledges it, queues a message or signs a photo.
-- Paging by the last visible ID avoids offset drift on live inserts and reads.
create function public.gc_customer_inbox_v1(
  p_user uuid, p_customer uuid, p_filter text default 'all',
  p_before uuid default null, p_mark uuid[] default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  anchor timestamptz;
  result jsonb;
  acknowledged timestamptz;
begin
  if p_filter is null or p_filter not in ('all','unread','cargo')
    or (p_mark is not null and (p_filter <> 'all' or p_before is not null
      or cardinality(p_mark) not between 1 and 30 or array_ndims(p_mark) <> 1
      or (select count(distinct id) from unnest(p_mark) ids(id)) <> cardinality(p_mark))) then
    raise exception 'gc_invalid';
  end if;

  -- Never let an old tab acknowledge notices after the login has been relinked.
  if p_mark is not null then
    perform 1 from public.customer_directory d
      where d.id=p_customer and d.auth_user_id=p_user and d.is_active for share;
  else
    perform 1 from public.customer_directory d
      where d.id=p_customer and d.auth_user_id=p_user and d.is_active;
  end if;
  if not found then raise exception 'gc_forbidden'; end if;

  if p_before is not null then
    select n.created_at into anchor from public.customer_notifications n
      where n.id=p_before and n.customer_user_id=p_user;
    if not found then raise exception 'gc_conflict'; end if;
  end if;

  -- Use the same ownership and Dubai receipt checks for counters, pages and
  -- acknowledgements. Keep long bodies and photos out of the counting pass.
  with visible as materialized (
    select n.id,n.created_at,n.read_at is null as unread,
      (n.shipment_id is not null or starts_with(n.kind,'shipment_') or
       (starts_with(n.kind,'cargo_') and n.kind <> 'cargo_payment') or
       n.kind='warehouse_received') as shipping
    from public.customer_notifications n
    where n.customer_user_id=p_user and (p_mark is null or n.id=any(p_mark))
      and ((n.kind is distinct from 'warehouse_received' and not coalesce(starts_with(n.event_key,'warehouse_received:'),false)) or exists (
        select 1 from public.warehouse_receipts r
        where r.directory_customer_id=p_customer and n.event_key='warehouse_received:'||r.id::text
          and lower(btrim(regexp_replace(normalize(coalesce(nullif(r.location,''),nullif(r.source_warehouse,''),r.warehouse,''),NFKC),
              '[[:space:]]+',' ','g'))) in ('dubai','uae','united arab emirates','دوبەی','دوبی')
      ))
  ), batch as materialized (
    select id,created_at from visible
    where p_mark is null and (anchor is null or (created_at,id)<(anchor,p_before))
      and (p_filter='all' or (p_filter='unread' and unread) or (p_filter='cargo' and shipping))
    order by created_at desc,id desc limit 31
  ), page as (
    select n.id,n.shipment_id,n.kind,n.title,n.body,n.action_url,n.event_key,n.read_at,n.created_at,
      coalesce(starts_with(n.event_key,'cargo:'),false) as cargo_event,
      case when n.event_key ~ '^cargo:[0-9A-Fa-f]{8}-([0-9A-Fa-f]{4}-){3}[0-9A-Fa-f]{12}:'
        then split_part(n.event_key,':',2)::uuid end as ref
    from (select id from batch order by created_at desc,id desc limit 30) b
    join public.customer_notifications n on n.id=b.id and n.customer_user_id=p_user
  ), scoped as (
    -- A packed-parcel event uses the parcel ID, not the goods line ID.
    select n.*,i.id as cargo_id,(n.cargo_event and i.id is null) as archived
    from page n
    left join public.cargo_parcels p on p.id=n.ref and p.directory_customer_id=p_customer
      and split_part(n.event_key,':',3)='packed'
    left join public.cargo_load_items i on i.directory_customer_id=p_customer
      and i.id=case when split_part(n.event_key,':',3)='packed' then p.item_id else n.ref end
  )
  select case when p_mark is not null then jsonb_build_object('matched',count(*))
    else jsonb_build_object(
      'total',count(*),'unread',count(*) filter(where unread),'cargo',count(*) filter(where shipping),
      'more',(select count(*)>30 from batch),
      'items',coalesce((select jsonb_agg(
          case when x.archived then
            jsonb_build_object('id',x.id,'created_at',x.created_at,'read_at',x.read_at,
              'kind','cargo_archive','archived',true,'title','ئاگادارکردنەوەی پێشووی بار')
          else jsonb_build_object('id',x.id,'created_at',x.created_at,'read_at',x.read_at,
            'kind',x.kind,'title',x.title,'body',x.body,'action_url',x.action_url,
            'cargo_id',x.cargo_id,'shipment_id',x.shipment_id,
            -- Older versions of the portal use this reference to open the load.
            'event_key',case when starts_with(x.event_key,'warehouse_received:') then x.event_key
              when x.cargo_id is not null then 'cargo:'||x.cargo_id::text||':view' end)
          end order by x.created_at desc,x.id desc) from scoped x),'[]'::jsonb))
    end into result from visible;

  if p_mark is null then return result; end if;
  -- Acknowledgements are limited to one explicit page of this customer's IDs.
  -- Repeating the same acknowledgement preserves the original read timestamp.
  if (result->>'matched')::int<>cardinality(p_mark) then raise exception 'gc_conflict'; end if;
  acknowledged:=clock_timestamp();
  update public.customer_notifications set read_at=acknowledged
    where customer_user_id=p_user and id=any(p_mark) and read_at is null;
  if (select count(*) from public.customer_notifications where customer_user_id=p_user
      and id=any(p_mark) and read_at is not null)<>cardinality(p_mark) then
    raise exception 'gc_conflict';
  end if;
  return jsonb_build_object('ids',p_mark,'at',acknowledged);
end;
$$;
revoke all on function public.gc_customer_inbox_v1(uuid,uuid,text,uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.gc_customer_inbox_v1(uuid,uuid,text,uuid,uuid[]) to service_role;

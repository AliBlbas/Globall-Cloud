-- Review origin evidence on existing Dubai lines. No receipt, tracking-number
-- insertion, inventory, notification, financial or load-state writes.
begin;
set local lock_timeout = '3s';

-- No object keys leave the service. The overview never needs a signed URL.
-- On a single line the Edge Function signs one requested page, preserving
-- original array positions even when some photos cannot be used.
create function public.cargo_dubai_photo_review_v1(p_actor uuid,p_load uuid,p_item uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  result jsonb;
begin
  if not exists (select 1 from public.staff s where s.id=p_actor and s.is_active and (
      s.role in ('admin','super_admin','warehouse_uae') or
      (s.role in ('warehouse','operations') and lower(btrim(coalesce(s.branch,'all'))) in ('','all','uae','dubai'))
    )) then raise exception 'gc_forbidden'; end if;

  with lines as materialized (
    select i.id,i.load_id,i.directory_customer_id,i.gc_code,i.customer_label,i.item_type,i.updated_at,
      l.load_code,l.mode,l.status,l.opened_at,i.dubai_photos,
      case when i.directory_customer_id is null then nullif(btrim(i.customer_label),'')
        when c.is_active and i.gc_code=coalesce(nullif(c.gc_code,''),c.code) then coalesce(nullif(c.name,''),i.gc_code)
      end as name,
      public.cargo_photo_waybills_v1(i.id) as links
    from public.cargo_load_items i join public.cargo_loads l on l.id=i.load_id
    left join public.customer_directory c on c.id=i.directory_customer_id
    where l.origin='dubai' and l.status in ('receiving','shipped','arrived')
      and i.delivered_at is null and not coalesce(l.registered_in_erbil,false) and not coalesce(i.registered_in_erbil,false)
      and (p_item is null or i.id=p_item) and (p_load is null or l.id=p_load)
      and jsonb_array_length(i.dubai_photos)>0
  ), files as materialized (
    -- Include every line and stage when detecting a copied path,
    -- even if one of the lines belongs to an inactive customer.
    select i.load_id,i.id,src.is_origin,p.pos-1 as n,
      case when jsonb_typeof(v)='string' then v#>>'{}' else v->>'path' end as path
    from public.cargo_load_items i join (select distinct load_id from lines) g on g.load_id=i.load_id
    cross join lateral (values(true,i.dubai_photos),(false,i.erbil_photos),(false,i.delivery_photos)) src(is_origin,photos)
    cross join lateral jsonb_array_elements(src.photos) with ordinality p(v,pos)
  ), unique_files as (
    select load_id,path from files group by load_id,path having count(*)=1
  ), labels as (
    select l.id,f.path,f.n,l.links->f.path->>'tracking' as tracking,
      coalesce((l.links->f.path->>'booked')::boolean,false) as booked,
      l.name is not null and (l.directory_customer_id is not null or l.gc_code is null)
        and u.path is not null and starts_with(f.path,'cargo/'||f.load_id::text||'/')
        and length(f.path)<=512 and f.path ~ '^cargo/[a-zA-Z0-9_-]+([./][a-zA-Z0-9_-]+)+$'
        and (p.id is null or (p.item_id=l.id and p.load_id=l.load_id and p.kind='carrier'
          and p.directory_customer_id is not distinct from l.directory_customer_id
          and p.gc_code is not distinct from l.gc_code))
        and (not coalesce((l.links->f.path->>'booked')::boolean,false) or p.id is not null)
        and not exists(select 1 from public.cargo_parcels x where x.load_id=l.load_id and x.photo_path=f.path
          and (x.item_id<>l.id or x.tracking_number is distinct from (l.links->f.path->>'tracking')))
        as usable,
      p.id is not null as matched
    from lines l join files f on f.id=l.id and f.is_origin
    left join unique_files u on u.load_id=f.load_id and u.path=f.path
    left join public.cargo_parcels p on p.tracking_number=(l.links->f.path->>'tracking')
  ), grouped as (
    select id,count(*) as total,
      count(*) filter(where usable and booked) as linked,
      count(*) filter(where usable and tracking is null) as missing,
      count(*) filter(where usable and not booked and tracking is not null) as refs,
      count(*) filter(where usable and not booked and matched) as matches,
      count(*) filter(where usable is not true) as blocked,
      jsonb_agg(jsonb_build_object('index',n,'path',path,'before',tracking,'match',matched) order by n)
        filter(where p_item is not null and usable and not booked) as entries
    from labels group by id
  )
  select jsonb_build_object(
    'total',coalesce(sum(g.total),0),'linked',coalesce(sum(g.linked),0),
    'missing',coalesce(sum(g.missing),0),'refs',coalesce(sum(g.refs),0),
    'matches',coalesce(sum(g.matches),0),'blocked',coalesce(sum(g.blocked),0),
    'lines',coalesce(jsonb_agg(to_jsonb(g)||jsonb_build_object(
      'load_id',l.load_id,'load_code',l.load_code,'status',l.status,'mode',l.mode,
      'customer_id',l.directory_customer_id,'gc_code',l.gc_code,'name',l.name,
      'item_type',l.item_type,'updated_at',l.updated_at)
      order by g.missing>0 desc,g.matches>0 desc,l.opened_at desc,l.id)
      filter(where (p_item is not null or g.missing+g.refs>0) and l.name is not null),'[]'::jsonb)
  ) into result from grouped g join lines l on l.id=g.id;
  return result;
end $$;
revoke all on function public.cargo_dubai_photo_review_v1(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.cargo_dubai_photo_review_v1(uuid,uuid,uuid) to service_role;

-- A null plan is a read-only preview. For a confirmation, hold the row
-- and the same claim locks as intake and correction, then derive the plan
-- again. Only the established tag RPC can write and log the association.
create function public.cargo_check_dubai_photos_v1(
  p_actor uuid,p_load uuid,p_item uuid,p_meta jsonb,p_changes jsonb,p_plan jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  line jsonb;
  proposal jsonb;
  old_links jsonb;
  new_links jsonb;
  code text;
  n integer;
  changed integer;
  conflict integer;
  owner_id uuid;
begin
  if p_item is null or p_load is null or jsonb_typeof(p_changes) is distinct from 'array' then
    raise exception 'cargo_photo_invalid'; end if;
  n:=jsonb_array_length(p_changes);
  if n not between 1 and 12 or (select count(distinct c->>'path') from jsonb_array_elements(p_changes) c)<>n
    or exists(select 1 from jsonb_array_elements(p_changes) c where
      not (c ?& array['index','path','before','tracking']) or jsonb_typeof(c->'tracking')<>'string'
      or c->>'tracking' !~ '^[A-Z0-9][A-Z0-9._/-]{3,59}$' or c->>'tracking' ~ '^(GCN?[-_]|GC[0-9]+$|GCBIN)'
      or c->>'tracking' ~ '^(JT[A-Z]?[0-9]{9,13}|(49|50)[0-9]{12}|(YT|SF|JJ?D)[0-9]{10,18}|1Z[A-Z0-9]{16}){2,}$')
    then raise exception 'cargo_photo_invalid'; end if;

  if p_plan is not null then
    perform 1 from public.cargo_loads where id=p_load for share;
    perform 1 from public.cargo_load_items where id=p_item and load_id=p_load for update;
    if not found then raise exception 'cargo_photo_changed'; end if;
    perform 1 from public.customer_directory c join public.cargo_load_items i on i.directory_customer_id=c.id
      where i.id=p_item for share of c;
    for code in select distinct c->>'tracking' from jsonb_array_elements(p_changes) c loop
      if not pg_try_advisory_xact_lock(hashtextextended('cargo_prealert_tracking:'||code,0))
        then raise exception 'cargo_photo_changed'; end if;
    end loop;
  end if;
  line:=public.cargo_dubai_photo_review_v1(p_actor,p_load,p_item)#>'{lines,0}';
  if line is null or (line-'entries') is distinct from p_meta or jsonb_typeof(line->'entries') is distinct from 'array' then
    raise exception 'cargo_photo_changed'; end if;
  if (select count(*) from jsonb_array_elements(p_changes) c join jsonb_array_elements(line->'entries') f
      on f->'index'=c->'index' and f->'path'=c->'path' and f->'before'=c->'before'
      and (c->'tracking'<>c->'before' or f->'match'='true'::jsonb))<>n
    then raise exception 'cargo_photo_changed'; end if;
  owner_id:=(line->>'customer_id')::uuid;
  select min((c->>'index')::integer) into conflict from jsonb_array_elements(p_changes) c
    where exists(select 1 from public.cargo_parcels p where p.tracking_number=c->>'tracking' and
       (p.item_id is distinct from p_item or p.load_id is distinct from p_load or p.kind is distinct from 'carrier'
        or p.directory_customer_id is distinct from owner_id or p.gc_code is distinct from (line->>'gc_code')))
    or exists(select 1 from public.cargo_prealerts a where a.tracking_number=c->>'tracking' and a.status='waiting'
        and a.directory_customer_id is distinct from owner_id)
    or exists(select 1 from gc_receiving.photo_waybills w where w.reference=c->>'tracking' and w.item_id<>p_item);
  if conflict is not null then
    return jsonb_build_object('conflict',conflict);
  end if;
  old_links:=public.cargo_photo_waybills_v1(p_item);
  select jsonb_agg(jsonb_build_object('index',c->'index','tracking',c->'tracking','parcel',p.id,
    'repeated',count_for_code>1 or exists(select 1 from jsonb_each(old_links) e
      where e.key<>c->>'path' and e.value->>'tracking'=c->>'tracking')) order by pos)
    into proposal from (
      select c,pos,count(*) over(partition by c->>'tracking') count_for_code
      from jsonb_array_elements(p_changes) with ordinality x(c,pos)
    ) a left join public.cargo_parcels p on p.tracking_number=c->>'tracking' and p.item_id=p_item
      and p.kind='carrier' and p.load_id=p_load and p.directory_customer_id is not distinct from owner_id
      and p.gc_code is not distinct from (line->>'gc_code');
  if p_plan is null then return jsonb_build_object('plan',proposal); end if;
  if p_plan is distinct from proposal then raise exception 'cargo_photo_changed'; end if;

  changed:=public.cargo_tag_photos_v1(p_item,p_actor,'origin',(line->>'updated_at')::timestamptz,
    owner_id,(select jsonb_agg(c-'index' order by pos) from jsonb_array_elements(p_changes) with ordinality t(c,pos)));
  new_links:=public.cargo_photo_waybills_v1(p_item);
  if changed is distinct from n or exists(select 1 from jsonb_array_elements(p_changes) c
    join jsonb_array_elements(proposal) o on o->'index'=c->'index'
    where new_links->(c->>'path') is distinct from
      jsonb_build_object('tracking',c->'tracking','booked',o->>'parcel' is not null))
    then raise exception 'cargo_photo_changed'; end if;
  return jsonb_build_object('saved',n);
end $$;
revoke all on function public.cargo_check_dubai_photos_v1(uuid,uuid,uuid,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.cargo_check_dubai_photos_v1(uuid,uuid,uuid,jsonb,jsonb,jsonb) to service_role;
commit;

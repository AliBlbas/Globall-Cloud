-- Read only. No changes to receipts, links, codes, counts, prices or photos.
begin;
set local lock_timeout='3s';

-- Work from the photos actually on each item, including historical string
-- paths. A caption alone is not a parcel, even if its text matches a label.
create function gc_receiving.customer_photos_v1(p_owners uuid[],p_open_only boolean)
returns table(owner_id uuid,item_id uuid,stage text,pos bigint,path text,tracking text,booked boolean)
language sql stable security invoker set search_path='' as $$
  with lines as materialized (
    select i.id,i.load_id,i.directory_customer_id,i.gc_code,i.dubai_photos,i.erbil_photos
    from public.cargo_load_items i join public.customer_directory c on c.id=i.directory_customer_id
    where i.directory_customer_id=any(p_owners) and c.is_active
      and i.gc_code=coalesce(nullif(c.gc_code,''),c.code)
      and (not p_open_only or i.delivered_at is null)
  ), files as (
    select i.id,s.stage,f.pos,case when jsonb_typeof(f.photo)='string' then f.photo#>>'{}'
      else f.photo->>'path' end as path
    from lines i cross join lateral (values ('origin',i.dubai_photos),('erbil',i.erbil_photos)) s(stage,photos)
      cross join lateral jsonb_array_elements(s.photos) with ordinality f(photo,pos)
    where not p_open_only or s.stage='origin'
  ), conflicts as materialized (
    -- A copied path within the same load must never sign a photo for
    -- two accounts. Limit this check to the loads that we are reading.
    select x.load_id,x.path
    from (
      select i.load_id,i.directory_customer_id,
        case when jsonb_typeof(p.photo)='string' then p.photo#>>'{}' else p.photo->>'path' end as path
      from public.cargo_load_items i join (select distinct load_id from lines) own on own.load_id=i.load_id
      cross join lateral (values (i.dubai_photos),(i.erbil_photos)) pics(photos)
      cross join lateral jsonb_array_elements(pics.photos) p(photo)
    ) x
    group by x.load_id,x.path
    having count(distinct x.directory_customer_id)>1 or bool_or(x.directory_customer_id is null)
  ), links as materialized (
    select i.id,j.key,j.value->>'tracking' as code,j.value->'booked'='true'::jsonb as booked
    from lines i cross join lateral jsonb_each(public.cargo_photo_waybills_v1(i.id)) j
  )
  select i.directory_customer_id,i.id,f.stage,f.pos,f.path,
    case when not l.booked or p.id is not null then l.code end,p.id is not null
  from lines i join files f on f.id=i.id
  left join links l on l.id=i.id and l.key=f.path
  left join public.cargo_parcels p on l.booked and p.item_id=i.id and p.load_id=i.load_id
    and p.directory_customer_id=i.directory_customer_id and p.gc_code=i.gc_code
    and p.kind='carrier' and p.tracking_number=l.code
  where not exists (select 1 from conflicts c where c.load_id=i.load_id and c.path=f.path)
    and starts_with(f.path,'cargo/'||i.load_id::text||'/')
    and length(f.path)<=512 and f.path ~ '^cargo/[a-zA-Z0-9_-]+([./][a-zA-Z0-9_-]+)+$';
$$;
revoke all on function gc_receiving.customer_photos_v1(uuid[],boolean) from public,anon,authenticated;
grant execute on function gc_receiving.customer_photos_v1(uuid[],boolean) to service_role;

-- Staff's optional first-invite shortlist needs counts only. Include every
-- original photo in the denominator, even a path that could not be verified.
create function public.gc_invite_photo_counts_v1(p_customers uuid[])
returns jsonb language sql stable security invoker set search_path='' as $$
  with totals as (
    select i.directory_customer_id as id,sum(jsonb_array_length(i.dubai_photos)) as photos
    from public.cargo_load_items i
    where i.directory_customer_id=any(p_customers) and i.delivered_at is null
    group by i.directory_customer_id
  ), linked as (
    select owner_id,count(*) as booked from gc_receiving.customer_photos_v1(p_customers,true)
    where booked group by owner_id
  )
  select coalesce(jsonb_object_agg(t.id,jsonb_build_object('photos',t.photos,'booked',coalesce(l.booked,0))),'{}')
  from totals t left join linked l on l.owner_id=t.id;
$$;
revoke all on function public.gc_invite_photo_counts_v1(uuid[]) from public,anon,authenticated;
grant execute on function public.gc_invite_photo_counts_v1(uuid[]) to service_role;

-- One snapshot per page. Identity comes from customer-self, never from a GC
-- or a phone search. Count the individual labels inside a sealed carton.
create function public.gc_customer_parcels_v1(p_user uuid,p_customer uuid,p_mode text,p_find text,p_skip integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  owner_code text;
  report jsonb;
begin
  if p_mode is null or p_mode not in ('all','pending','scanned','delivered','photos')
    or p_find is null or p_find !~ '^[A-Z0-9._/-]{0,60}$'
    or p_skip is null or p_skip not between 0 and 1000000 or p_skip%24<>0 then
    raise exception 'gc_invalid';
  end if;
  select coalesce(nullif(c.gc_code,''),c.code) into owner_code from public.customer_directory c
    where c.id=p_customer and c.auth_user_id=p_user and c.is_active;
  if not found or owner_code is null then return null; end if;

  with lines as materialized (
    select i.id,i.load_id,i.item_type,i.delivered_at,i.created_at,i.gc_code,
      l.load_code,l.origin,l.status
    from public.cargo_load_items i join public.cargo_loads l on l.id=i.load_id
    where i.directory_customer_id=p_customer
  ), labels as materialized (
    select i.id,p.tracking_number as tracking,p.kind,p.created_at,b.code as carton,
      case when coalesce(i.delivered_at,p.delivered_at) is not null then 'delivered'
        when p.erbil_scanned_at is not null then 'scanned' else 'pending' end as state,
      coalesce(i.delivered_at,p.delivered_at,p.erbil_scanned_at,p.created_at) as stamp,
      i.gc_code=owner_code and p.directory_customer_id=p_customer and p.load_id=i.load_id
        and p.gc_code=owner_code and p.kind in ('carrier','sticker')
        and (p.packed_carton_id is null or (b.id is not null and b.reopened_at is null
          and b.load_id=i.load_id and b.directory_customer_id=p_customer and b.gc_code=owner_code
          and p.id=any(b.member_ids) and i.id=any(b.item_ids)
          and b.erbil_scanned_at is not distinct from p.erbil_scanned_at)) as valid
    from lines i join public.cargo_parcels p on p.item_id=i.id
    left join public.cargo_packed_cartons b on b.id=p.packed_carton_id
  ), photos as materialized (
    select item_id,stage,pos,path,tracking,booked
    from gc_receiving.customer_photos_v1(array[p_customer],false)
  ), cover as (
    select distinct on (item_id,tracking) item_id,tracking,path,stage
    from photos where booked order by item_id,tracking,stage desc,pos desc
  ), entries as (
    select p.id,p.tracking,p.kind,p.carton,p.state,p.stamp,c.path,c.stage,p.created_at,0::bigint as pos
    from labels p left join cover c on c.item_id=p.id and c.tracking=p.tracking
    where p_mode<>'photos' and (p_mode='all' or p.state=p_mode)
    union all
    select f.item_id,f.tracking,p.kind,p.carton,coalesce(p.state,'photo'),p.stamp,f.path,f.stage,i.created_at,f.pos
    from photos f join lines i on i.id=f.item_id
    left join labels p on f.booked and p.id=f.item_id and p.tracking=f.tracking
    where p_mode='photos'
  ), matches as materialized (
    select e.*,i.load_id,i.load_code,i.origin,i.status,i.item_type,i.delivered_at is null as active
    from entries e join lines i on i.id=e.id
    where p_find='' or strpos(e.tracking,p_find)>0 or strpos(e.carton,p_find)>0
      or strpos(upper(i.load_code),p_find)>0
  ), page as (
    select *,row_number() over (order by active desc,created_at desc,id,stage,pos desc,tracking) as n
    from matches order by n limit 24 offset p_skip
  )
  select jsonb_build_object(
    'all',count(*),'pending',count(*) filter(where state='pending'),
    'scanned',count(*) filter(where state='scanned'),'delivered',count(*) filter(where state='delivered'),
    'photos',(select count(*) from photos),'matches',(select count(*) from matches),
    'rows',coalesce((select jsonb_agg(jsonb_build_object(
      'load_id',r.load_id,'load_code',r.load_code,'origin',r.origin,'status',r.status,'item_type',r.item_type,
      'tracking',r.tracking,'kind',r.kind,'carton',r.carton,'state',r.state,'stamp',r.stamp,
      'path',r.path,'stage',r.stage) order by r.n) from page r),'[]'::jsonb)
  ) into report from labels
  having not exists(select 1 from lines where gc_code is distinct from owner_code)
    and not exists(select 1 from labels where valid is not true);
  return report;
end $$;
revoke all on function public.gc_customer_parcels_v1(uuid,uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.gc_customer_parcels_v1(uuid,uuid,text,text,integer) to service_role;
commit;

\ir handover-fixture.sql
-- Driver fixture isolates the existing trip gate and evidence validator from code verification.
create table public.gc_trip_stops(id uuid,trip_id uuid,item_id uuid);
insert into public.gc_trip_stops values(fixture.id(811),fixture.id(810),fixture.id(61));
grant select on public.gc_trip_stops to service_role;
create function public.gc_trip_check(uuid,uuid,uuid,text,uuid,int,jsonb) returns boolean language plpgsql as $$
begin
 if $1<>fixture.id(6) or $3<>fixture.id(810) or $4<>'delivered' or $5<>fixture.id(811) or $6<>1 then raise exception 'gc_forbidden'; end if;
 return false;
end $$;
create function public.gc_trip_update(uuid,uuid,uuid,text,uuid,int,jsonb) returns uuid language plpgsql as $$
begin
 if $7->>'photo' is null or $7 ? 'pin' then raise exception 'gc_invalid'; end if;
 perform 1 from public.cargo_deliver_v1(array[fixture.id(61)],$1,null,'Driver test',jsonb_build_array($7));
 return $2;
end $$;

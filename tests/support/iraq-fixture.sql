-- File metadata only. No real images, tokens, recipients or messages.
create function fixture.ship_photo(n int, ticket int, purpose text default 'delivery') returns void language sql as $$
 insert into public.gc_evidence_intents(id,actor,purpose,subject,sha256,bytes,path)
 values(fixture.id(n),fixture.id(8),purpose,fixture.id(ticket),repeat('a',64),420,
   case when purpose='delivery' then 'cargo/' else '' end||purpose||'/'||fixture.id(n)::text||'/'||repeat('a',64)||'.jpg')
$$;
create function fixture.ship_data(ticket int,ship int default null) returns text language sql as $$
 select public.gc_iraq_manifest_v1(fixture.id(ticket),fixture.id(ship))->>'version'
$$;
create function fixture.ship_event(n int,ticket int,ship int,action text,version text default null,worker int default 8,
  commit_photo boolean default true,code text default null,protected_item uuid default null,tracking text default null)
returns jsonb language sql as $$
 select public.gc_iraq_event_v1(fixture.id(worker),fixture.id(n),fixture.id(ticket),fixture.id(ship),action,
   coalesce(version,fixture.ship_data(ticket,ship)),case when action='send' then 'Example Courier' end,
   case when action='send' then coalesce(tracking,'SHIP-'||n) end,
   case when action='returned' then 'Returned to office' when action='delivered' then 'Pilot Receiver' end,
   protected_item,code,commit_photo)
$$;

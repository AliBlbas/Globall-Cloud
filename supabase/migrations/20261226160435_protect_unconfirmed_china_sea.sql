-- Keep the sea tile for old and new clients, but never publish the unverified
-- street or phone numbers. Existing RLS limits inactive rows to active staff.
do $migration$
declare
  previous public.gc_warehouse_addresses%rowtype;
begin
  select * into strict previous from public.gc_warehouse_addresses
    where id = 'china-sea' for update;

  -- Do not overwrite an address confirmed after this migration was prepared.
  if previous.fields <> '[]'::jsonb then
    raise exception 'China sea now has form lines. Review the confirmed address before applying this migration.';
  end if;

  -- Copy the original row, including the office contact and its original date.
  -- An archive ID collision must roll back instead of overwriting staff data.
  previous.id := 'china-sea-unconfirmed';
  previous.is_active := false;
  insert into public.gc_warehouse_addresses select previous.*;

  update public.gc_warehouse_addresses
    set address = '', contact = null, phones = '{}', supplier_note = null,
        map_url = null, pickup_hours = null, closed_days = '{}', updated_at = now()
    where id = 'china-sea';

  alter table public.gc_warehouse_addresses
    add constraint gc_china_sea_archive_inactive
      check (id <> 'china-sea-unconfirmed' or not is_active),
    add constraint gc_china_sea_no_unconfirmed_details
      check (id <> 'china-sea' or fields <> '[]'::jsonb or (
        address = '' and contact is null and phones = '{}' and supplier_note is null
        and map_url is null and pickup_hours is null and closed_days = '{}'
      ));
end $migration$;

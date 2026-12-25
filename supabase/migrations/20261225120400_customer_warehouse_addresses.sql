-- The addresses customers send their purchases to, line by line as a shop's form asks for them.
-- The Dubai warehouse has moved from Deira to Al Qusais. The owner gave the new address, the branch
-- details of Dubai and Erbil, and the text for sellers in China by air on 24 December 2026.
-- China by sea and the USA are not confirmed: they keep no lines, and the portal then tells the
-- customer to ask before buying.

alter table public.gc_warehouse_addresses
  add column if not exists fields jsonb not null default '[]'::jsonb,
  add column if not exists supplier_note text,
  add column if not exists phones text[] not null default '{}',
  add column if not exists map_url text,
  add column if not exists closed_days smallint[] not null default '{}';

alter table public.gc_warehouse_addresses
  drop constraint if exists gc_warehouse_addresses_fields_check,
  drop constraint if exists gc_warehouse_addresses_map_url_check,
  drop constraint if exists gc_warehouse_addresses_closed_days_check;
alter table public.gc_warehouse_addresses
  add constraint gc_warehouse_addresses_fields_check check (jsonb_typeof(fields) = 'array' and not jsonb_path_exists(fields,
    '$[*] ? (@.type() != "object" || !exists(@.key) || !exists(@.label) || !exists(@.value))')),
  add constraint gc_warehouse_addresses_map_url_check check (map_url ~ '^https://[^[:space:]<>"]+$'),
  add constraint gc_warehouse_addresses_closed_days_check check (closed_days <@ array[0,1,2,3,4,5,6]::smallint[]);

comment on table public.gc_warehouse_addresses is 'Warehouse addresses shown to customers. Goods are sent to what stands here, so only an administrator may change it.';
comment on column public.gc_warehouse_addresses.fields is 'Lines in the order of the form: key, label (as the form words it), value (a text, or one per language: ckb, ar, en), optional prefix, alt (the same in Arabic) and pick (chosen from a list). {code} and {name} stand for the customer. Without lines the portal asks the customer to write first.';
comment on column public.gc_warehouse_addresses.supplier_note is 'Request to the seller, added at the end of the copied text.';
comment on column public.gc_warehouse_addresses.closed_days is 'Days of the week without opening hours, 0 is Sunday.';

-- Every warehouse and delivery role could change these rows, and no screen used that.
drop policy if exists gc_warehouse_addresses_operator_insert on public.gc_warehouse_addresses;
drop policy if exists gc_warehouse_addresses_operator_update on public.gc_warehouse_addresses;
drop policy if exists gc_warehouse_addresses_operator_delete on public.gc_warehouse_addresses;
drop policy if exists gc_warehouse_addresses_admin_insert on public.gc_warehouse_addresses;
drop policy if exists gc_warehouse_addresses_admin_update on public.gc_warehouse_addresses;
drop policy if exists gc_warehouse_addresses_admin_delete on public.gc_warehouse_addresses;
create policy gc_warehouse_addresses_admin_insert on public.gc_warehouse_addresses for insert to authenticated
  with check ((select public.is_admin()));
create policy gc_warehouse_addresses_admin_update on public.gc_warehouse_addresses for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy gc_warehouse_addresses_admin_delete on public.gc_warehouse_addresses for delete to authenticated
  using ((select public.is_admin()));

update public.gc_warehouse_addresses set
  address = 'Al Qusais Industrial Area 1, Al Qusais Ind. First Street 5th, Al Mulla Warehouses, Warehouse B-24, Dubai, United Arab Emirates',
  contact = '+971 50 720 6201 · +971 50 451 1341',
  fields = '[
    {"key":"country","label":"Location","value":"United Arab Emirates","pick":true},
    {"key":"first","label":"First Name","value":"{code}"},
    {"key":"family","label":"Family Name","value":"{name}"},
    {"key":"phone","label":"Phone Number","prefix":"+971","value":"507206201"},
    {"key":"emirate","label":"Emirates","value":"Dubai","alt":"دبي","pick":true},
    {"key":"city","label":"City","value":"Dubai","alt":"دبي","pick":true},
    {"key":"district","label":"District","value":"Al Qusais Industrial Area 1","alt":"القصيص منطقة صناعية 1","pick":true},
    {"key":"street","label":"Street Name/Street Number/Nearby Landmark","value":"Street 5th Al mulla warehouses-Al Qusais Ind.1"},
    {"key":"building","label":"Building Number/Apartment Number","value":"Warehouse B-24"},
    {"key":"detail","label":"Detailed address(optional)","value":"Global cloud company-GCX point shipping"},
    {"key":"postcode","label":"Postcode","value":"0000"}
  ]',
  phones = array['+971 50 720 6201','+971 50 451 1341'],
  map_url = 'https://maps.app.goo.gl/hahSgn97WpYL261d6',
  pickup_hours = '10:30–19:30', closed_days = array[0]::smallint[],
  sort_order = 5, is_active = true, updated_at = now()
where id = 'dubai';

update public.gc_warehouse_addresses set
  fields = '[
    {"key":"receiver","label":"收货人","value":"{code}"},
    {"key":"phone","label":"电话","value":"18128741185"},
    {"key":"address","label":"地址","value":"广东省佛山市南海区里水镇草场海南州工业区32号 B区 212号-2459 ({code})"}
  ]',
  supplier_note = '发货时务必请备注以下信息：
产品名称：
数量：
是否带内置电池或者液体或者膏体？

如不清楚填写，发货前请提前联系填好入仓资料，如货物资料不清晰，会导致拒收。谢谢合作。
如有不清楚的，请致电咨询或者直接添加微信咨询（手机微信同号）',
  phones = array['+86 181 2874 1185'], updated_at = now()
where id = 'china-air';

-- The hours are the ones the front page has shown for the Erbil branch since 22 December.
update public.gc_warehouse_addresses set
  address = '120m Road, Hawleri Nwe, next to Gasha Institute, Erbil, Iraq',
  contact = '+964 751 727 1686 · +964 750 429 1341 · +964 750 768 1884',
  fields = '[{"key":"address","label":"Address","value":{
    "ckb":"هەولێر، شەقامی 120 مەتری، هەولێری نوێ، تەنیشت پەیمانگای گەشە",
    "ar":"أربيل، شارع 120 متري، هوليري نوي، بجوار معهد گەشە",
    "en":"120m Road, Hawleri Nwe, next to Gasha Institute, Erbil, Iraq"}}]',
  phones = array['+964 751 727 1686','+964 750 429 1341','+964 750 768 1884'],
  map_url = 'https://maps.app.goo.gl/voDBiX3PwevoDjWJ8',
  pickup_hours = '09:00–17:00', closed_days = array[5]::smallint[],
  is_active = true, updated_at = now()
where id = 'erbil';

-- The table behind the staff pages held the old address too.
update public.warehouse_locations set
  address_line = 'Al Qusais Industrial Area 1, Street 5th, Al Mulla Warehouses, Dubai',
  building_number = 'Warehouse B-24', postal_code = '0000', updated_at = now()
where code = 'AE-DXB';
update public.warehouse_locations set
  address_line = '120m Road, Hawleri Nwe, next to Gasha Institute, Erbil, Iraq',
  contact_phone = '+964 751 727 1686', updated_at = now()
where code = 'IQ-EBL';

do $check$
begin
  if (select count(*) from public.gc_warehouse_addresses where is_active and (
      (id = 'dubai' and jsonb_array_length(fields) = 11 and address like '%Al Qusais%B-24%')
      or (id = 'china-air' and jsonb_array_length(fields) = 3 and supplier_note is not null)
      or (id = 'erbil' and jsonb_array_length(fields) = 1 and cardinality(phones) = 3))) <> 3
    then raise exception 'The customer addresses were not corrected'; end if;
  if (select count(*) from public.warehouse_locations where (code = 'AE-DXB' and building_number = 'Warehouse B-24')
      or (code = 'IQ-EBL' and address_line like '%Gasha%')) <> 2
    then raise exception 'The staff warehouse table was not corrected'; end if;
end $check$;

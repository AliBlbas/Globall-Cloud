-- Quote cargo rules: "No Battery" is not a battery (2026-12-11)
--
-- The default product type is "General Cargo (No Battery/Screen)". The battery check matched the word "Battery"
-- inside "No Battery", so every general-cargo quote request was marked has_battery = true and refused unless the
-- customer uploaded an MSDS file. Negated phrases ("no battery", "without liquid", "non-liquid", "بێ باتری") are now
-- removed before the battery and liquid words are looked for. Everything else in the trigger is unchanged:
-- medical goods are still refused, real battery or liquid cargo still needs an MSDS file, and the request is
-- still priced with calculate_logistics_price.

begin;

create or replace function public.enforce_logistics_quote_rules()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_catalog', 'pg_temp'
as $function$
declare
  c jsonb;
  p jsonb;
  v_cargo_text text;
  v_scan_text text;
  v_has_battery boolean;
  v_has_liquid boolean;
  v_medical_device boolean;
begin
  v_cargo_text := concat_ws(' ', nullif(new.product_type, ''), nullif(new.cargo_description, ''), nullif(new.notes, ''));
  -- Drop phrases that say the cargo has NO battery or liquid before looking for battery and liquid words.
  v_scan_text := regexp_replace(coalesce(v_cargo_text, ''), '\m(no|without|non)[[:space:]-]+(battery|batteries|liquids?)\M', ' ', 'gi');
  v_scan_text := regexp_replace(v_scan_text, 'بێ[[:space:]]*(باتری|پاتری|شلەمەنی|شلە)', ' ', 'g');

  v_medical_device := coalesce(new.medical_device, false)
    or v_cargo_text ~* '(medical|medicine|medication|surgical|clinic|hospital|پزیشک|دەرمان|نەشتەرگەری)';
  v_has_battery := coalesce(new.has_battery, false)
    or v_scan_text ~* '(^|[^[:alnum:]])(battery|batteries|lithium|power[[:space:]]?bank)([^[:alnum:]]|$)|باتری|پاتری';
  v_has_liquid := coalesce(new.has_liquid, false)
    or v_scan_text ~* '(^|[^[:alnum:]])(liquid|perfume|fragrance|shampoo|gel|oil)([^[:alnum:]]|$)|شلە|شلەمەنی|عەتری|پەرفیوم';

  new.medical_device := v_medical_device;
  new.has_battery := v_has_battery;
  new.has_liquid := v_has_liquid;

  if v_medical_device then
    raise exception 'MEDICAL_EQUIPMENT_PROHIBITED';
  end if;
  if (v_has_battery or v_has_liquid)
     and (coalesce(new.msds_provided, false) = false or nullif(btrim(new.msds_document_path), '') is null) then
    raise exception 'MSDS_REQUIRED';
  end if;

  c := public.validate_logistics_cargo(
    v_cargo_text,
    v_has_battery,
    v_has_liquid,
    coalesce(new.msds_provided, false),
    v_medical_device
  );
  if coalesce((c->>'allowed')::boolean, false) = false then
    raise exception '%', coalesce(c->>'code', 'CARGO_NOT_ALLOWED');
  end if;

  if lower(coalesce(new.transport_mode, '')) in ('air', 'sea', 'land') then
    p := public.calculate_logistics_price(
      new.origin_key, new.dest_key, new.transport_mode,
      coalesce(new.product_type, 'general'), new.weight_kg, new.volume_cbm, null
    );
    new.calculated_amount := coalesce((p->>'iqd')::numeric, (p->>'usd')::numeric);
    new.calculated_currency := coalesce(p->>'currency', 'IQD');
    new.calculated_rate_key := p->>'rate_key';
  end if;

  new.compliance_status := 'approved';
  return new;
end;
$function$;

commit;

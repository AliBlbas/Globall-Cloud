CREATE OR REPLACE FUNCTION public.calculate_logistics_price(p_origin_key text, p_destination_key text DEFAULT 'Erbil'::text, p_transport_mode text DEFAULT 'air'::text, p_product_type text DEFAULT 'general'::text, p_weight_kg numeric DEFAULT NULL::numeric, p_volume_cbm numeric DEFAULT NULL::numeric, p_rate_key text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  v_origin text;
  v_dest text := 'Erbil';
  v_mode text := lower(trim(coalesce(p_transport_mode, '')));
  v_raw_type text := lower(trim(coalesce(p_product_type, '')));
  v_type text := regexp_replace(lower(trim(coalesce(p_product_type, 'general'))), '[^a-z0-9]+', '', 'g');
  v_selected_rate_key text;
  v_rate record;
  v_rate_count integer := 0;
  v_fx numeric;
  v_min_iqd numeric;
  v_usd numeric;
  v_iqd numeric;
  v_minimum_applied boolean := false;
BEGIN
  v_origin := CASE lower(trim(coalesce(p_origin_key, '')))
    WHEN 'china' THEN 'China'
    WHEN 'cn' THEN 'China'
    WHEN 'foshan' THEN 'China'
    WHEN 'guangzhou' THEN 'China'
    WHEN 'dubai' THEN 'UAE'
    WHEN 'uae' THEN 'UAE'
    WHEN 'united arab emirates' THEN 'UAE'
    WHEN 'unitedarabemirates' THEN 'UAE'
    WHEN 'usa' THEN 'USA'
    WHEN 'us' THEN 'USA'
    WHEN 'america' THEN 'USA'
    ELSE NULL
  END;

  IF v_origin IS NULL THEN RAISE EXCEPTION 'Unsupported origin'; END IF;
  IF lower(trim(coalesce(p_destination_key, 'erbil'))) NOT IN ('erbil', 'hawler', 'hwr') THEN
    RAISE EXCEPTION 'This pricing contract is currently for Erbil';
  END IF;
  IF v_mode NOT IN ('air', 'sea', 'land') THEN RAISE EXCEPTION 'Unsupported transport mode'; END IF;
  IF p_weight_kg IS NOT NULL AND (p_weight_kg < 0 OR p_weight_kg > 100000) THEN RAISE EXCEPTION 'Invalid weight'; END IF;
  IF p_volume_cbm IS NOT NULL AND (p_volume_cbm < 0 OR p_volume_cbm > 100000) THEN RAISE EXCEPTION 'Invalid volume'; END IF;
  IF p_weight_kg IS NULL AND p_volume_cbm IS NULL THEN RAISE EXCEPTION 'Weight or volume is required'; END IF;

  SELECT value INTO v_min_iqd
  FROM public.app_settings
  WHERE key = 'minimum_charge_iqd'
  LIMIT 1;
  v_min_iqd := coalesce(v_min_iqd, 5000);
  IF v_min_iqd <= 0 THEN RAISE EXCEPTION 'Minimum charge is not configured'; END IF;

  SELECT er.usd_to_iqd INTO v_fx
  FROM public.exchange_rates er
  WHERE er.usd_to_iqd > 0
    AND coalesce(er.is_active, true) = true
    AND coalesce(er.base_currency, 'USD') = 'USD'
    AND coalesce(er.quote_currency, 'IQD') = 'IQD'
    AND (er.effective_from IS NULL OR er.effective_from <= current_date)
    AND (er.effective_to IS NULL OR er.effective_to >= current_date)
  ORDER BY er.effective_from DESC NULLS LAST, er.updated_at DESC NULLS LAST, er.created_at DESC NULLS LAST
  LIMIT 1;

  IF v_fx IS NULL THEN
    SELECT value INTO v_fx FROM public.app_settings WHERE key = 'usd_iqd_rate' LIMIT 1;
  END IF;
  IF v_fx IS NULL OR v_fx <= 0 THEN RAISE EXCEPTION 'USD/IQD exchange rate is not configured'; END IF;

  -- Explicit rate_key is used by trusted staff/server workflows.
  -- Public pricing calls use NULL and are resolved to one exact, canonical key below.
  v_selected_rate_key := nullif(trim(p_rate_key), '');

  IF v_selected_rate_key IS NULL THEN
    IF v_mode = 'sea' THEN
      IF v_origin <> 'China' THEN RAISE EXCEPTION 'Sea rate is configured for China to Erbil only'; END IF;
      IF p_volume_cbm IS NULL OR p_volume_cbm <= 0 THEN RAISE EXCEPTION 'CBM volume is required for sea cargo'; END IF;
      v_selected_rate_key := 'china_erbil_sea_container_per_meter_';

    ELSIF v_origin = 'China' THEN
      IF v_mode <> 'air' THEN RAISE EXCEPTION 'China is configured for Air and Sea only'; END IF;
      IF p_weight_kg IS NULL OR p_weight_kg <= 0 THEN RAISE EXCEPTION 'Weight is required for air cargo'; END IF;

      IF v_type IN (
        'general',
        'generalcargo',
        'generalcargonobatteryscreen',
        'generalcargonobatterynoscreen',
        'generalgoods',
        'generalgoodsnobatteryscreen',
        'generalgoodsnobatterynoscreen'
      ) THEN
        -- Explicit general-cargo labels must win before the word "screen"
        -- inside "No Battery/Screen" can be mistaken for a screen product.
        v_selected_rate_key := 'china_erbil_air_general_cargo_no_battery_screen_';
      ELSIF (
        v_type IN ('battery','lithiumbattery','powerbank','powerbankbattery','pattery','patry','lithium')
        OR (v_type LIKE '%battery%' AND v_type NOT LIKE '%nobattery%')
        OR v_raw_type ~ '(باتری|پاتری)'
      ) THEN
        v_selected_rate_key := 'china_erbil_air_battery';
      ELSIF (
        v_type IN ('screen','display','monitor','screendisplay','displaypanel','lcd','ledscreen')
        OR (v_type LIKE '%screen%' AND v_type NOT LIKE '%noscreen%')
        OR v_raw_type ~ '(شاشە|شاشة)'
      ) THEN
        v_selected_rate_key := 'china_erbil_air_screen_display';
      ELSE
        v_selected_rate_key := 'china_erbil_air_general_cargo_no_battery_screen_';
      END IF;

    ELSIF v_origin = 'USA' THEN
      IF v_mode <> 'air' THEN RAISE EXCEPTION 'USA is configured for Air only'; END IF;
      IF p_weight_kg IS NULL OR p_weight_kg <= 0 THEN RAISE EXCEPTION 'Weight is required for air cargo'; END IF;
      v_selected_rate_key := 'usa_erbil_air_general_goods';

    ELSIF v_origin = 'UAE' THEN
      IF p_weight_kg IS NULL OR p_weight_kg <= 0 THEN RAISE EXCEPTION 'Weight is required for UAE cargo'; END IF;

      IF v_mode = 'air' THEN
        IF v_type ~ '(accessories|accessory)' THEN
          v_selected_rate_key := 'dubai_erbil_air_accessories';
        ELSIF v_type ~ '(camera)' THEN
          v_selected_rate_key := 'dubai_erbil_air_camera';
        ELSIF v_type ~ '(tablet|tab)' THEN
          v_selected_rate_key := 'dubai_erbil_air_tablet';
        ELSIF v_type ~ '(usediphone|used)' THEN
          v_selected_rate_key := 'dubai_erbil_air_used_iphone';
        ELSIF v_type ~ '(android)' THEN
          v_selected_rate_key := 'dubai_erbil_air_android_phone';
        ELSIF v_type ~ '(iphone17|samsung.*s25|samsung.*s26|s25|s26|flagship|premiumphone)' THEN
          v_selected_rate_key := 'dubai_erbil_air_iphone_17_samsung_s25_s26';
        ELSIF v_type ~ '(laptop|labtop)' THEN
          v_selected_rate_key := 'dubai_erbil_air_laptop';
        ELSIF v_type ~ '(playstation|ps4|ps5|^ps$)' THEN
          v_selected_rate_key := 'dubai_erbil_air_playstation';
        ELSE
          RAISE EXCEPTION 'Unsupported Dubai Air product category';
        END IF;

      ELSIF v_mode = 'land' THEN
        IF v_type ~ '(clothing|clothes|shoes|shein)' THEN
          v_selected_rate_key := 'dubai_erbil_land_shoes_clothes';
        ELSIF v_type ~ '(airpods|perfume|fragrance|iherb)' THEN
          v_selected_rate_key := 'dubai_erbil_land_iherb_perfume';
        ELSIF v_type ~ '(cosmetics|electronics|makeup)' THEN
          v_selected_rate_key := 'dubai_erbil_land_cosmetics_electronics';
        ELSE
          RAISE EXCEPTION 'Unsupported Dubai Land product category';
        END IF;
      ELSE
        RAISE EXCEPTION 'Unsupported UAE transport mode';
      END IF;
    END IF;
  END IF;

  -- Fail closed when a key is missing or duplicated; never choose an arbitrary rate row.
  SELECT count(*) INTO v_rate_count
  FROM public.pricing_rates r
  WHERE r.rate_key = v_selected_rate_key
    AND r.is_active = true
    AND lower(r.destination_key) = 'erbil'
    AND lower(r.transport_mode) = v_mode
    AND (r.effective_from IS NULL OR r.effective_from <= current_date)
    AND (r.effective_to IS NULL OR r.effective_to >= current_date)
    AND (
      (v_origin = 'China' AND lower(r.origin_key) = 'china')
      OR (v_origin = 'UAE' AND lower(r.origin_key) IN ('uae','dubai'))
      OR (v_origin = 'USA' AND lower(r.origin_key) IN ('usa','us'))
    );

  IF v_rate_count = 0 THEN
    RAISE EXCEPTION 'No active rate configured for the requested route/category (%).', v_selected_rate_key;
  ELSIF v_rate_count > 1 THEN
    RAISE EXCEPTION 'Multiple active rates configured for key (%); Super Admin review required.', v_selected_rate_key;
  END IF;

  SELECT r.* INTO v_rate
  FROM public.pricing_rates r
  WHERE r.rate_key = v_selected_rate_key
    AND r.is_active = true
    AND lower(r.destination_key) = 'erbil'
    AND lower(r.transport_mode) = v_mode
    AND (r.effective_from IS NULL OR r.effective_from <= current_date)
    AND (r.effective_to IS NULL OR r.effective_to >= current_date)
    AND (
      (v_origin = 'China' AND lower(r.origin_key) = 'china')
      OR (v_origin = 'UAE' AND lower(r.origin_key) IN ('uae','dubai'))
      OR (v_origin = 'USA' AND lower(r.origin_key) IN ('usa','us'))
    )
  LIMIT 1;

  IF upper(coalesce(v_rate.currency, 'USD')) <> 'USD' THEN
    RAISE EXCEPTION 'The selected pricing rate must be stored in USD';
  END IF;

  IF v_mode = 'sea' THEN
    IF lower(coalesce(v_rate.unit,'')) NOT IN ('cbm','meter','per cbm') THEN
      RAISE EXCEPTION 'Sea pricing rate must use CBM';
    END IF;
    v_usd := v_rate.amount * p_volume_cbm;
  ELSE
    IF lower(coalesce(v_rate.unit,'')) <> 'kg' THEN
      RAISE EXCEPTION 'Air and Land pricing rates must use KG';
    END IF;
    v_usd := v_rate.amount * p_weight_kg;
  END IF;

  -- Contract: any recorded positive shipment weight below 1kg has a fixed minimum of 5,000 IQD.
  IF p_weight_kg > 0 AND p_weight_kg < 1 THEN
    v_iqd := round(v_min_iqd, 0);
    v_usd := round(v_min_iqd / v_fx, 4);
    v_minimum_applied := true;
  ELSE
    v_iqd := round(v_usd * v_fx, 0);
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'minimum_applied', v_minimum_applied,
    'rate_key', v_rate.rate_key,
    'product_type', v_rate.product_type,
    'unit', CASE WHEN v_mode = 'sea' THEN 'cbm' ELSE coalesce(v_rate.unit, 'kg') END,
    'rate_usd', v_rate.amount,
    'usd', round(v_usd, 2),
    'iqd', v_iqd,
    'currency', 'IQD',
    'exchange_rate', v_fx,
    'origin_key', v_origin,
    'destination_key', v_dest,
    'transport_mode', v_mode,
    'weight_kg', p_weight_kg,
    'volume_cbm', p_volume_cbm
  );
END;
$function$; 

DO $verification$
DECLARE
  general_quote jsonb;
  screen_quote jsonb;
  battery_quote jsonb;
BEGIN
  general_quote := public.calculate_logistics_price('china', 'erbil', 'air', 'General Cargo (No Battery/Screen)', 1.25, NULL, NULL);
  screen_quote := public.calculate_logistics_price('china', 'erbil', 'air', 'Screen/Display', 1.25, NULL, NULL);
  battery_quote := public.calculate_logistics_price('china', 'erbil', 'air', 'Battery', 1.25, NULL, NULL);

  IF general_quote->>'rate_key' <> 'china_erbil_air_general_cargo_no_battery_screen_'
     OR general_quote->>'rate_usd' <> '9.00' THEN
    RAISE EXCEPTION 'General Cargo selected the wrong rate: %', general_quote;
  END IF;
  IF screen_quote->>'rate_key' <> 'china_erbil_air_screen_display'
     OR screen_quote->>'rate_usd' <> '12.00' THEN
    RAISE EXCEPTION 'Screen/Display selected the wrong rate: %', screen_quote;
  END IF;
  IF battery_quote->>'rate_key' <> 'china_erbil_air_battery'
     OR battery_quote->>'rate_usd' <> '14.00' THEN
    RAISE EXCEPTION 'Battery selected the wrong rate: %', battery_quote;
  END IF;
END
$verification$;

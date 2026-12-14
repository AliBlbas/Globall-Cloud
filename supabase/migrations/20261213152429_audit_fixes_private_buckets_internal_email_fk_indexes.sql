-- Audit fixes, 2026-12-13.
-- 1) Two storage buckets were public although nothing in the site or the database links to them.
--    Private keeps the files; only the anonymous public URL stops working.
update storage.buckets set public = false where id in ('Globall Cloud', 'shipment-photos') and public;

-- 2) Customers who sign in with their GC code have a made-up Auth email
--    (gc-<uuid>@customers.globall-cloud.internal). Emails queued to it can never be delivered:
--    61 such emails sat failed in notification_outbox. Skip internal addresses when queueing.
create or replace function public.fanout_customer_notification()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
DECLARE
  v_email text;
  v_phone text;
  v_email_enabled boolean := false;
  v_whatsapp_enabled boolean := false;
  v_sms_enabled boolean := false;
  v_event_key text := COALESCE(NULLIF(TRIM(NEW.event_key), ''), 'customer_notification:' || NEW.id::text);
  v_payload jsonb := jsonb_build_object(
    'title', LEFT(NEW.title, 180),
    'body', LEFT(COALESCE(NEW.body, ''), 4000),
    'action_url', COALESCE(NEW.action_url, '/customer-portal.html')
  );
BEGIN
  IF NEW.customer_user_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.event_key IS NULL THEN
    UPDATE public.customer_notifications
       SET event_key = v_event_key
     WHERE id = NEW.id;
  END IF;

  SELECT
    COALESCE(NULLIF(TRIM(s.customer_email), ''), u.email),
    COALESCE(NULLIF(TRIM(s.customer_phone), ''), NULLIF(TRIM(u.phone), '')),
    COALESCE(p.email_enabled, false),
    COALESCE(p.whatsapp_enabled, false),
    COALESCE(p.sms_enabled, false)
  INTO v_email, v_phone, v_email_enabled, v_whatsapp_enabled, v_sms_enabled
  FROM auth.users AS u
  LEFT JOIN public.shipments AS s
    ON s.id::text = NULLIF(BTRIM(NEW.shipment_id), '')
  LEFT JOIN public.customer_notification_preferences AS p
    ON p.customer_user_id = u.id
  WHERE u.id = NEW.customer_user_id;

  -- Internal sign-in addresses cannot receive mail.
  IF LOWER(TRIM(COALESCE(v_email, ''))) LIKE '%@customers.globall-cloud.internal'
     OR LOWER(TRIM(COALESCE(v_email, ''))) LIKE '%@globall-cloud.local' THEN
    v_email := NULL;
  END IF;

  IF v_email_enabled AND v_email IS NOT NULL THEN
    INSERT INTO public.notification_outbox(customer_user_id, shipment_id, channel, event_key, recipient, payload)
    VALUES (NEW.customer_user_id, NEW.shipment_id, 'email', v_event_key, v_email, v_payload)
    ON CONFLICT (event_key, channel) DO NOTHING;
  END IF;

  IF v_phone IS NOT NULL AND (v_whatsapp_enabled OR v_sms_enabled) THEN
    IF v_whatsapp_enabled THEN
      INSERT INTO public.notification_outbox(customer_user_id, shipment_id, channel, event_key, recipient, payload)
      VALUES (NEW.customer_user_id, NEW.shipment_id, 'whatsapp', v_event_key, v_phone, v_payload)
      ON CONFLICT (event_key, channel) DO NOTHING;
    END IF;

    IF v_sms_enabled THEN
      INSERT INTO public.notification_outbox(customer_user_id, shipment_id, channel, event_key, recipient, payload)
      VALUES (NEW.customer_user_id, NEW.shipment_id, 'sms', v_event_key, v_phone, v_payload)
      ON CONFLICT (event_key, channel) DO NOTHING;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

create or replace function public.enqueue_customer_account_created_notification()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
DECLARE
  v_payload jsonb;
  v_event_key text;
BEGIN
  IF NEW.auth_user_id IS NULL
     OR COALESCE(NEW.is_active, true) IS DISTINCT FROM true THEN
    RETURN NEW;
  END IF;

  -- The outbox has a global UNIQUE(event_key, channel) constraint.
  -- Include the stable Auth user id so each customer's account-created event
  -- is distinct while retries for the same customer remain idempotent.
  v_event_key := 'account.created:' || NEW.auth_user_id::text;

  v_payload := jsonb_build_object(
    'title', 'ئەکاونتی Globall Cloud ـت دروستکرا',
    'body', format(
      'کۆدی ناسینەوەی تۆ %s ـە. لە ئێستاوە دەتوانیت Tracking و زانیارییەکانی بارەکانت لە Customer Portal ببینیت.',
      COALESCE(NEW.gc_code, NEW.code, 'GC')
    ),
    'action_url', '/customer-portal.html'
  );

  INSERT INTO public.notification_outbox (
    customer_user_id, shipment_id, channel, event_key, recipient, payload, status
  )
  VALUES (
    NEW.auth_user_id, NULL, 'in_app', v_event_key, NULL, v_payload, 'pending'
  )
  ON CONFLICT (event_key, channel) DO NOTHING;

  IF NULLIF(TRIM(COALESCE(NEW.email, '')), '') IS NOT NULL
     AND LOWER(TRIM(NEW.email)) NOT LIKE '%@globall-cloud.local'
     AND LOWER(TRIM(NEW.email)) NOT LIKE '%@customers.globall-cloud.internal' THEN
    INSERT INTO public.notification_outbox (
      customer_user_id, shipment_id, channel, event_key, recipient, payload, status
    )
    VALUES (
      NEW.auth_user_id, NULL, 'email', v_event_key, TRIM(NEW.email), v_payload, 'pending'
    )
    ON CONFLICT (event_key, channel) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$function$;

-- Close the emails already stuck on an internal address, so the outbox shows only real work.
update public.notification_outbox
   set status = 'cancelled',
       last_error = 'Recipient is an internal sign-in address, not a mailbox'
 where channel = 'email'
   and status in ('pending', 'failed')
   and (lower(recipient) like '%@customers.globall-cloud.internal' or lower(recipient) like '%@globall-cloud.local');

-- 3) Foreign keys without an index (performance advisor): deletes and joins on staff scan the table.
create index if not exists ledger_cash_entries_recorded_by_idx on public.ledger_cash_entries (recorded_by);
create index if not exists cargo_rate_card_updated_by_idx on public.cargo_rate_card (updated_by);
create index if not exists cargo_customer_rates_updated_by_idx on public.cargo_customer_rates (updated_by);
create index if not exists cargo_loads_created_by_idx on public.cargo_loads (created_by);
create index if not exists cargo_loads_updated_by_idx on public.cargo_loads (updated_by);
create index if not exists cargo_load_items_created_by_idx on public.cargo_load_items (created_by);
create index if not exists cargo_load_items_updated_by_idx on public.cargo_load_items (updated_by);
create index if not exists cargo_parcels_created_by_idx on public.cargo_parcels (created_by);

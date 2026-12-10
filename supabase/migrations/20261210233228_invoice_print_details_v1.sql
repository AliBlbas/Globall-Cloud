-- Invoice print details (2026-12-11)
--
-- The classic invoice prints a shipment date, a shipment description, BOX and PCS counts and two phone numbers.
-- Until now they only lived in the print form, so a reprint from Invoice History showed them as "—".
-- This adds them to shipment_invoices (all optional) and a narrow function that saves them for an existing invoice.
--
-- Who may call it: an active admin, super_admin or accountant (the same roles that may save invoices), checked against
-- public.staff with the caller's own auth.uid(). It only writes these six print columns; totals, status and payments
-- stay with upsert_shipment_invoice_template and record_payment_transaction.

begin;

alter table public.shipment_invoices
  add column if not exists shipment_date text,
  add column if not exists shipment_description text,
  add column if not exists box_count integer,
  add column if not exists pcs_count integer,
  add column if not exists customer_mobile text,
  add column if not exists customer_mobile2 text;

alter table public.shipment_invoices
  drop constraint if exists shipment_invoices_print_details_check;
alter table public.shipment_invoices
  add constraint shipment_invoices_print_details_check check (
    (shipment_date is null or char_length(shipment_date) <= 40)
    and (shipment_description is null or char_length(shipment_description) <= 300)
    and (box_count is null or box_count between 0 and 1000000)
    and (pcs_count is null or pcs_count between 0 and 1000000)
    and (customer_mobile is null or char_length(customer_mobile) <= 40)
    and (customer_mobile2 is null or char_length(customer_mobile2) <= 40)
  );

create or replace function public.set_shipment_invoice_print_details(
  p_invoice_id uuid,
  p_shipment_date text default null,
  p_shipment_description text default null,
  p_box_count integer default null,
  p_pcs_count integer default null,
  p_customer_mobile text default null,
  p_customer_mobile2 text default null
)
returns public.shipment_invoices
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor public.staff%rowtype;
  v_row public.shipment_invoices%rowtype;
  v_date text := nullif(trim(coalesce(p_shipment_date, '')), '');
  v_description text := nullif(trim(coalesce(p_shipment_description, '')), '');
  v_mobile text := nullif(trim(coalesce(p_customer_mobile, '')), '');
  v_mobile2 text := nullif(trim(coalesce(p_customer_mobile2, '')), '');
begin
  if auth.uid() is null then
    raise exception 'Active finance staff account required' using errcode = '42501';
  end if;

  select * into v_actor from public.staff where id = auth.uid() and is_active = true;
  if not found or v_actor.role not in ('admin', 'super_admin', 'accountant') then
    raise exception 'Active finance staff account required' using errcode = '42501';
  end if;

  if p_invoice_id is null then
    raise exception 'Invoice id is required' using errcode = '22023';
  end if;
  if coalesce(p_box_count, 0) < 0 or coalesce(p_pcs_count, 0) < 0 then
    raise exception 'BOX and PCS cannot be negative' using errcode = '22023';
  end if;
  if char_length(coalesce(v_date, '')) > 40
     or char_length(coalesce(v_description, '')) > 300
     or char_length(coalesce(v_mobile, '')) > 40
     or char_length(coalesce(v_mobile2, '')) > 40 then
    raise exception 'Invoice print details are too long' using errcode = '22023';
  end if;

  update public.shipment_invoices
     set shipment_date = v_date,
         shipment_description = v_description,
         box_count = p_box_count,
         pcs_count = p_pcs_count,
         customer_mobile = v_mobile,
         customer_mobile2 = v_mobile2,
         updated_by = v_actor.id,
         updated_at = now()
   where id = p_invoice_id
  returning * into v_row;

  if not found then
    raise exception 'Invoice not found' using errcode = 'P0002';
  end if;

  return v_row;
end;
$$;

revoke all on function public.set_shipment_invoice_print_details(uuid, text, text, integer, integer, text, text)
  from public, anon;
grant execute on function public.set_shipment_invoice_print_details(uuid, text, text, integer, integer, text, text)
  to authenticated, service_role;

comment on function public.set_shipment_invoice_print_details(uuid, text, text, integer, integer, text, text) is
  'Saves the classic invoice print fields (shipment date/description, BOX, PCS, mobile, phone) for an existing invoice. Active admin, super_admin or accountant only.';

commit;

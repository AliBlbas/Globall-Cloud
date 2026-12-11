ALTER FUNCTION public.set_shipment_invoice_print_details(
  uuid, text, text, integer, integer, text, text
) SET SCHEMA private;

ALTER FUNCTION private.set_shipment_invoice_print_details(
  uuid, text, text, integer, integer, text, text
) SET search_path = pg_catalog;

CREATE OR REPLACE FUNCTION public.set_shipment_invoice_print_details(
  p_invoice_id uuid,
  p_shipment_date text DEFAULT NULL::text,
  p_shipment_description text DEFAULT NULL::text,
  p_box_count integer DEFAULT NULL::integer,
  p_pcs_count integer DEFAULT NULL::integer,
  p_customer_mobile text DEFAULT NULL::text,
  p_customer_mobile2 text DEFAULT NULL::text
)
RETURNS public.shipment_invoices
LANGUAGE sql
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
  SELECT private.set_shipment_invoice_print_details(
    p_invoice_id,
    p_shipment_date,
    p_shipment_description,
    p_box_count,
    p_pcs_count,
    p_customer_mobile,
    p_customer_mobile2
  );
$function$;

REVOKE ALL ON FUNCTION public.set_shipment_invoice_print_details(
  uuid, text, text, integer, integer, text, text
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.set_shipment_invoice_print_details(
  uuid, text, text, integer, integer, text, text
) TO authenticated, service_role;

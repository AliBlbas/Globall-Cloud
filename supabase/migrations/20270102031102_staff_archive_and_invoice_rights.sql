-- Two things staff do through the server could not be saved, because the server's role had no right to write:
-- adding a record to the shipment archive (staff-shipment-v5; DELETE takes back a record whose goods could not be saved)
-- and the Super Admin's correction, cancelling or deletion of a finance invoice (super-admin-control).
-- Both functions check the role of the caller; browsers get nothing here.
grant insert, delete on table public.shipments to service_role;
grant update, delete on table public.shipment_invoices to service_role;

-- The guard on a customer's GC code and address is meant to let the server through: account-admin for the Super Admin and
-- customer-self for the customer's own address. As SECURITY DEFINER it saw its own owner as the acting role, so it refused
-- the server as well, and no customer ever got an address. It only compares the old row with the new one.
alter function public.protect_customer_identity_fields() security invoker;

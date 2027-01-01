-- The server removes a customer's notice when what it says is no longer true: a
-- load put back, a delivery undone, a line registered in Erbil by mistake and
-- deleted. Its role could add and read notices but not delete one, so the old
-- notice stayed on the customer's phone.
grant delete on public.customer_notifications to service_role;

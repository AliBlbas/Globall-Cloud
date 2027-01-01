-- A customer is told when a load leaves, when goods reach Erbil and when they
-- are handed over. When staff take such a step back, the server removes its own
-- notice. It could write and change notices but not delete them, so customers
-- kept reading about a step that was undone. Signed-in accounts gain nothing.
grant delete on public.customer_notifications to service_role;

-- Staff decide customer requests through the account-admin Edge Function,
-- which signs in with the service role and checks the staff role itself.
-- The guard only recognised a signed-in staff user (auth.uid()), so every
-- accept, reject or price from the server, and the customer's own
-- accept_quote_request call, failed with "Quote approval fields are
-- controlled by staff". Customers still cannot change these fields directly.
create or replace function public.guard_quote_request_update()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $function$
begin
  if current_user = 'service_role' or coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;
  if not (select is_staff()) then
    if new.id is distinct from old.id
       or new.customer_user_id is distinct from old.customer_user_id
       or new.status is distinct from old.status
       or new.quoted_amount is distinct from old.quoted_amount
       or new.currency is distinct from old.currency
       or new.valid_until is distinct from old.valid_until
       or new.created_at is distinct from old.created_at then
      raise exception 'Quote approval fields are controlled by staff';
    end if;
  end if;
  return new;
end;
$function$;

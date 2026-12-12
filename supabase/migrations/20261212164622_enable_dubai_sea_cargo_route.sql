-- Enable the Dubai -> Erbil sea-freight route.
-- Sea freight is billed by CBM. The route remains protected by the existing
-- cargo-loads Edge Function role checks and server-only table permissions.
begin;

alter table public.cargo_loads
  drop constraint if exists cargo_loads_route_check;
alter table public.cargo_loads
  add constraint cargo_loads_route_check check (
    (origin = 'dubai' and mode in ('land', 'air', 'sea'))
    or (origin = 'china' and mode in ('air', 'sea'))
    or (origin = 'usa' and mode = 'air')
  );

alter table public.cargo_rate_card
  drop constraint if exists cargo_rate_card_route_check;
alter table public.cargo_rate_card
  add constraint cargo_rate_card_route_check check (
    (origin = 'dubai' and mode in ('land', 'air', 'sea'))
    or (origin = 'china' and mode in ('air', 'sea'))
    or (origin = 'usa' and mode = 'air')
  );

alter table public.cargo_customer_rates
  drop constraint if exists cargo_customer_rates_route_check;
alter table public.cargo_customer_rates
  add constraint cargo_customer_rates_route_check check (
    (origin = 'dubai' and mode in ('land', 'air', 'sea'))
    or (origin = 'china' and mode in ('air', 'sea'))
    or (origin = 'usa' and mode = 'air')
  );

comment on table public.cargo_loads is
  'Loads to Erbil by route: Dubai land/air/sea, China air/sea, USA air. Sea loads are billed per CBM. Reached only through the cargo-loads Edge Function.';
comment on table public.cargo_rate_card is
  'Default customer price and carrier cost per billing unit (kg, or CBM for sea) for each route and goods type.';
comment on table public.cargo_customer_rates is
  'A customer''s own price per billing unit for a route and goods type.';

commit;

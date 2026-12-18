-- Fixture schema for isolated migration tests. No production connection required.
create table pricing_rates (
  id uuid,
  origin character varying,
  destination character varying,
  transport_type character varying,
  item_category character varying,
  price_usd numeric,
  estimated_days character varying,
  updated_at timestamp with time zone,
  rate_key text,
  origin_key text,
  destination_key text,
  transport_mode text,
  product_type text,
  unit text,
  amount numeric,
  currency text,
  transit_min_days integer,
  transit_max_days integer,
  effective_from date,
  effective_to date,
  is_active boolean,
  notes text,
  created_by uuid,
  updated_by uuid,
  created_at timestamp with time zone
);
create table finance_transactions (
  id uuid primary key default gen_random_uuid(),
  type text,
  gc_code text,
  amount_usd numeric,
  created_at timestamp,
  reference text,
  note text
);
create table company_costs (
  id uuid primary key default gen_random_uuid(),
  amount_iqd bigint,
  occurred_at timestamptz
);
grant select,insert,update on pricing_rates,finance_transactions,company_costs to service_role;

-- Customer onboarding: single-use activation links.
--
-- Super Admin creates portal accounts for many customers at once and sends each
-- one a link on WhatsApp (to the phone on file). The link lets the customer set
-- their own password; no password is ever sent in a chat. Only a SHA-256 hash of
-- the link's token is stored, a link works once, expires after at most 30 days
-- (7 by default, set by account-admin), and a customer has at most one open link:
-- a new link replaces the old one.
--
-- Service role only (account-admin creates links, customer-activate redeems them).

create table if not exists public.customer_activation_links (
  id uuid primary key default gen_random_uuid(),
  directory_customer_id uuid not null references public.customer_directory(id) on delete cascade,
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null,
  phone text,
  expires_at timestamptz not null,
  used_at timestamptz,
  revoked_at timestamptz,
  created_by uuid references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint customer_activation_links_hash_chk check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint customer_activation_links_window_chk check (expires_at > created_at and expires_at <= created_at + interval '30 days'),
  constraint customer_activation_links_phone_chk check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$')
);

create unique index if not exists customer_activation_links_hash_uq
  on public.customer_activation_links (token_hash);
create index if not exists customer_activation_links_customer_idx
  on public.customer_activation_links (directory_customer_id, created_at desc);
-- At most one open (not used, not replaced) link per customer.
create unique index if not exists customer_activation_links_open_uq
  on public.customer_activation_links (directory_customer_id)
  where used_at is null and revoked_at is null;
create index if not exists customer_activation_links_created_by_idx
  on public.customer_activation_links (created_by);
create index if not exists customer_activation_links_auth_user_idx
  on public.customer_activation_links (auth_user_id);

alter table public.customer_activation_links enable row level security;
revoke all on table public.customer_activation_links from public, anon, authenticated;
grant select, insert, update, delete on table public.customer_activation_links to service_role;

comment on table public.customer_activation_links is
  'Single-use customer activation links (SHA-256 of the token only). Service role only: account-admin creates, customer-activate redeems.';

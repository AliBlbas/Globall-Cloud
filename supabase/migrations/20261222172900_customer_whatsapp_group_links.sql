-- Invite URLs are bearer invitations, not public directory fields.
create table public.customer_whatsapp_group_links (
  customer_id uuid primary key references public.customer_directory(id) on delete cascade,
  gc_code text not null check (gc_code ~ '^GC-[0-9]+$'),
  invite_url text not null unique check (invite_url ~ '^https://chat[.]whatsapp[.]com/[A-Za-z0-9]{16,64}$'),
  updated_at timestamptz not null default now()
);
alter table public.customer_whatsapp_group_links enable row level security;
revoke all on public.customer_whatsapp_group_links from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.customer_whatsapp_group_links to service_role;

-- A lost response must not create another quote or another staff notification.
-- Legacy clients and all existing records retain their previous behaviour.
alter table public.quote_requests
  add column submission_id uuid,
  add column submission_hash text,
  add constraint quote_submission_pair check (
    (submission_id is null and submission_hash is null)
    -- Existing account removal uses ON DELETE SET NULL. The receipt remains
    -- inaccessible to requests authenticated as a different customer.
    or (submission_id is not null and submission_hash is not null and submission_hash ~ '^[0-9a-f]{64}$')
  );
create unique index quote_requests_submission_once
on public.quote_requests (customer_user_id, submission_id) where submission_id is not null;

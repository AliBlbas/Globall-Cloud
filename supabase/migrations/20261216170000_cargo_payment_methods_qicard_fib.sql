-- Cargo payments: allow explicit QiCard and FIB methods in addition to the generic card/transfer options.
alter table public.cargo_payments
  drop constraint if exists cargo_payments_method_check;

alter table public.cargo_payments
  add constraint cargo_payments_method_check
  check (method in ('cash', 'transfer', 'card', 'qicard', 'fib', 'other'));

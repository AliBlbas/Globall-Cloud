-- Two phones can pass the read-before-upload check at the same time.
-- Match the warehouse-receiving service's cross-branch waybill check at
-- insert time too. Only standard carrier codes on this intake path count.
-- Do not reinterpret legacy imports, manual receipts or nonstandard labels as waybills.
set local lock_timeout = '2s';
create unique index warehouse_receipts_waybill_uidx
  on public.warehouse_receipts
  ((upper(regexp_replace(normalize(barcode, NFKC) collate "C", '[[:space:]]+', '', 'g'))))
  where label_metadata->>'source' = 'warehouse_receiving'
    and barcode is not null
    and upper(regexp_replace(normalize(barcode, NFKC) collate "C", '[[:space:]]+', '', 'g'))
      ~ '^[A-Z0-9._/-]{5,160}$';

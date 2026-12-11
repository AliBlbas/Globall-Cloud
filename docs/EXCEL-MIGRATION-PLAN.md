# Excel migration — phase 1

## Goal

Turn `WSHKANIcopy.xlsx` from a manually maintained operational ledger into a reviewable, lineage-preserving staging input. Phase 1 does not overwrite production customer, shipment, invoice, payment, or cash records.

## What is now in the repository

- `scripts/prepare_excel_migration.py` reads the workbook in read-only business terms and emits a lossless `rows.ndjson` plus `manifest.json`.
- `supabase/migrations/20261101000100_excel_import_staging_v1.sql` creates private staging tables for batches and source rows. It grants access only to `service_role`.

Run locally:

```bash
python3 scripts/prepare_excel_migration.py \
  /home/ubuntu/upload/WSHKANIcopy.xlsx \
  --output /tmp/globall-excel-stage
```

The generated row records preserve `source_sheet`, `source_row`, `raw_values`, normalized date/GC candidates, and warnings. Generated exports are review artifacts and must not be committed because they contain customer and finance data.

## Source-to-system mapping

| Workbook area | Existing target surface | Phase-two decision needed |
|---|---|---|
| `2026wshkani barekra`, `baraurd` | `shipments`, `shipment_packages`, `shipment_cargo_items`, `shipment_financial_ledger` | Deduplicate by stable shipment/reference and approve customer matches |
| `qard `, `7ISAB`, `7ISAB DARGUL` | customer finance/receivable ledger and `customer_directory` | Resolve party aliases, branch, and currency semantics |
| `QASA HAWLER`, `QASA DUBAI` | `ledger_cash_entries`, `ledger_transfers`, `company_cost_entries` | Reconcile duplicate Dubai/Hawler blocks and choose base-currency policy |
| `ROZHANA` | `company_cost_entries` | Categorize free-text expenses and confirm missing dates/amounts |
| `---`, `مانگانە`, `BARAWRD MANGANA` | reporting views | Recompute from transaction facts; do not import formula cells as source truth |

## Review gates before committing business data

1. Verify the workbook SHA-256 and retain the original file as an immutable source artifact.
2. Resolve rows with missing customer, date, currency, amount, or shipment references.
3. Review date outliers, especially apparent 2027 values in historical blocks.
4. Normalize currencies and record effective exchange rates separately from transactions.
5. Deduplicate customers and generate stable GC/customer aliases.
6. Match shipment rows to existing `customer_directory` and `shipments` records before any upsert.
7. Reconcile cash, receivables, shipment totals, and monthly rollups against the workbook.
8. Approve the batch in the staff console; only then run a controlled import through a server-side function.

## Security boundary

The staging tables are in the private schema and are not exposed to browser clients. No workbook value should be inserted into public tables from a client-side page. The eventual import must be server-side, idempotent, auditable, and scoped to an approved batch.


## Phase 1 — branch cash foundation (2026-12-11)

The first live slice connects the workbook's two cashier sheets to the existing Staff OS Finance surface without importing workbook rows.

- Migration `20261211014454_20261211014500_branch_cash_ledger_v1.sql` extends the existing `ledger_cash_entries` table with nullable `branch` (`hawler` / `dubai`), `fx_rate_to_usd`, and `recorded_by`. The currency constraint now supports IQD, USD, and AED; branch/currency combinations are validated.
- Existing `ledger_cash_entries` rows are deliberately left with `branch IS NULL`. They are not assigned to Hawler or Dubai by guesswork.
- `ledger_transfers` now has nullable `from_branch` and `to_branch` fields for future reconciled transfers.
- `finance_branch_cash_balances` is a `security_invoker` view. Authenticated reads still pass through the underlying Finance RLS policies; anonymous access is revoked.
- `finance-control` now returns branch balances, recent cash entries, unassigned legacy cash count, loans, and transfers. Cash/loan/transfer reads use the caller's authenticated JWT and RLS, not extra `service_role` table grants.
- Staff OS loads `gc-staff-branch-cash-20261211.js` on the staff-only page. Finance users can view the branch/currency balances and add an opening, incoming, or outgoing cash entry. New entries store the staff user, source reference, and a per-entry FX snapshot; the table remains append-only for staff clients (no edit/delete UI).
- The workbook has not been imported into production. The existing Excel staging/review workflow remains the required route for later shipment, customer debt, operating expense, and historical cashier reconciliation.

At the first schema review, the existing database had 9 cash entries (all still unassigned to a branch), 29 open branch loans (15 Hawler / 14 Dubai), and 3 transfers. These are pre-existing database records, not imported workbook totals.

### Remaining phase-one verification

1. Confirm the newest Product commit has completed a Cloudflare Pages deployment.
2. Open Staff OS as an active Finance/Admin user and verify the branch cash module loads on the Finance tab.
3. Create one small test entry only in an agreed test account or with a clearly labelled test reference; verify the calculated branch balance and RLS rejection for non-Finance roles before operational use.
4. Reconcile the 9 legacy cash rows and all 3 legacy transfers to source sheet, branch, currency, and date before assigning any branch.
5. Do not import customer debt, cash opening balances, or expense totals until their customer/branch/currency mappings have been reviewed and approved.

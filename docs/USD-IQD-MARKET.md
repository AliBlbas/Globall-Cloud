# USD to IQD for new work

The rate in the database is **IQD per 1 USD**. Staff can enter either one dollar or one hundred dollars in Pricing. The official [TNFX display in Sorani](https://tnfx.co/ku/dollar-price-iraq/) labels its upper price as the USD selling price. The desk feed calls that side `buy` from the customer's perspective. For example, a displayed sale of 168,750 IQD for $100 gives 1,687.50 per dollar. Confirm both the page labels and the units if the provider changes its format.

## Source and failure behaviour

- The server reads only the public [USDIQD file](https://tnfx.co/data/iqd-rate.json) and the optional [Kurdistan comparison](https://tnfx.co/data/kurdistan-market.json). Requests include no staff, order, customer, payment or session data. The second file quotes whole IQD per $100. Its Erbil sale is shown for comparison for up to 24 hours. An absent Erbil quote stays unavailable.
- `market_set_at` records when TNFX changed the price. `market_published_at` records the file's Last-Modified time, falling back to the change time. `market_checked_at` records the last successful database check. Staff times use Asia/Baghdad.
- The existing worker runs at minutes 11 and 41. Do not add another job. A failed request, an invalid quote, a file older than 36 hours, a backward timestamp, or an automatic move over 15% leaves the previous rate intact. A staff preview and approval can handle a large move. The panel warns after two hours without confirmation.
- A manual entry pauses automatic replacement. Resume from the TNFX preview after verifying the sale price. The server fetches a new quote and verifies the displayed amount and previous rate ID before resuming. Saving a manual rate or changing the source creates a version. Repeated automatic checks of the same price refresh timestamps without a second price or second audit event.
- Existing loads keep their recorded rate. A customer balance expressed in IQD uses a current estimate. A historical receipt or invoice uses its original amounts. Suggested new IQD payments are checked against the active row under the same rate lock as the writer. Retry with the original request ID after a lost response.

## Operational checks

1. Check the staff Pricing page, public-config key `usd_iqd_rate`, and the signed worker response. The public endpoint may be briefly cached. Never copy the worker header, stored credential or a full job command into diagnostics.
2. The read-only query below should give one matching row and a recent check time for automatic mode. For manual mode the market timestamps are empty.
3. If the source is delayed, review the last price or agree a manual rate with finance. Do not change a historical receipt, load or an individual settings key to repair the live rate.
4. For an earlier environment with multiple active quotes, apply `unify_usd_iqd_market_rate` and `confirm_current_market_payment`, deploy the verified worker, preview and publish once, verify the single matching row, then apply `align_usd_iqd_refresh_schedule`. This last step preserves the original job identity and command. If the job is missing or disabled, inspect the environment before enabling it.

```sql
select r.source, r.effective_from, r.usd_to_iqd, r.rate * 100 as per_hundred,
       (r.rate = r.usd_to_iqd and r.rate = s.value) as aligned,
       r.market_set_at, r.market_published_at, r.market_checked_at
from public.exchange_rates r
left join public.app_settings s on s.key = 'usd_iqd_rate'
where r.base_currency = 'USD' and r.quote_currency = 'IQD' and r.is_active;
```

Run `tests/usd-iqd-market.sql` and `tests/cargo-payment-retry.sql` only in a disposable local PostgreSQL instance following the fixture guard. The browser checks use synthetic data. No live customer payment or sample invoice is needed.

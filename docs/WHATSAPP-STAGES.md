# WhatsApp shipment updates

## بۆ بەڕێوەبەر

لە داشبۆردی خاوەنکاردا بەشی واتسئاپ بکەرەوە. لەوێ دۆخی پەیوەندیی Meta، قاڵب، واژۆی وەڵام و کارکردنی سێرڤەر دەبینیت. هەتا ڕێکخستنەکان تەواو دەبن دۆخی ناردن ناچالاک دەمێنێتەوە. کلیلەکان تەنها لە بەشی نهێنییەکانی Supabase دابنێ. هیچ کلیلێک لە نامە، چات، GitHub یان وێنەی شاشەدا مەنووسە.

دوای چالاککردن، کڕیار لە ڕێکخستنەکان واتسئاپ هەڵدەبژێرێت و پاشەکەوتی دەکات. بۆ ئاگاداریی قۆناغی بار پێویستە چوار ژمارەی کۆتایی ژمارەکەی بنووسێت، ڕەزامەندی بدات و چالاکی بکات. کاتەکانی بێدەنگی بە کاتی هەولێرن. بە وەستاندنی ئاگادارییەکان یان گۆڕینی ژمارە، ڕەزامەندیی کۆن کۆتایی دێت. دووبارە چالاککردنەوە پێویستی بە ڕەزامەندیی نوێ هەیە.

## Operator checklist

This feature starts off. It uses the existing secret-protected notification dispatcher. There is no new schedule. A successful configuration check only confirms that the worker has the required settings. It cannot prove that Meta has approved the template, that the token works or that a message was delivered.

1. Use the company's authorized Meta Business account and WhatsApp Business sender. Confirm the phone number ID and the sender's access to the **WhatsApp Business** account. Use a server token with the minimum permissions needed for WhatsApp messaging. Review charges and any pending notifications for existing channels before configuring a shared sender. Other WhatsApp notifications use the same provider credentials.
2. In WhatsApp Manager, obtain approval for a **utility** template for shipment status updates. The integration uses one positional text variable in the body, such as `Shipment update — {{1}}.` The single parameter includes a localized stage and a validated shipment or load reference when available. An example English value is `Cargo DEMO-123 · In transit.` Match the exact language code and parameter count approved for the template. Use fixed wording appropriate for all intended recipients. The body variable follows the language chosen when subscribing. The fixed template text stays in its approved language.
3. Keep `GC_WA_STAGE_ENABLED` set to `false` while preparing. Store values only in [Supabase Edge Function Secrets](https://supabase.com/dashboard/project/ahslifnthiwfkmaswjno/functions/secrets). Check any existing shared sender first. Avoid setting conflicting aliases. Never copy access tokens or verification values into this public repository, browser code, screenshots or chat.

| Setting | Value |
| --- | --- |
| `META_ACCESS_TOKEN` | Meta server access token. The worker can also read `WHATSAPP_ACCESS_TOKEN`. |
| `META_PHONE_NUMBER_ID` | Numeric sender ID from Meta. The fallback is `WHATSAPP_PHONE_NUMBER_ID`. |
| `WHATSAPP_WEBHOOK_APP_SECRET` | The Meta application's App Secret used to verify signatures. The fallback is `META_APP_SECRET`. |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | A separate, randomly generated verification value also entered in the webhook setup screen. The fallback is `META_WEBHOOK_VERIFY_TOKEN`. |
| `GC_WA_STAGE_TEMPLATE` | Exact approved template name, using lowercase characters, digits and underscores. |
| `GC_WA_STAGE_LANGUAGE` | Exact approved language code, for example `en_US` if approved for that locale. |
| `GC_WA_STAGE_ENABLED` | Only the exact value `true` enables processing. |

4. In Meta's webhook settings for WhatsApp Business Account, configure the following callback URL and subscribe to `messages`. Supply the matching verification token in Meta's form. Keep signature verification enabled. Confirm the app is subscribed to the correct business account.

   `https://ahslifnthiwfkmaswjno.supabase.co/functions/v1/notification-webhook?provider=whatsapp`

5. Review the WhatsApp section in the **Owner** dashboard. The existing dispatcher typically checks every two minutes. A last check older than ten minutes disables new opt-ins. Confirm the provider, template, and webhook checks are present. The dispatcher uses its own secret. There is no need to invoke it from a browser or change the scheduler.
6. After the operator has verified approval, subscription, sender and billing, set `GC_WA_STAGE_ENABLED` to `true`. Check the dashboard again after the next worker run. Only consenting customers can receive stage updates. For a real delivery test use an authorized test recipient and a permitted shipment change. Verify the signed delivery event and customer history. **Accepted** means Meta returned a message ID. **Delivered** requires a delivery confirmation.
7. To pause stage sending, set `GC_WA_STAGE_ENABLED` to `false`. Check the next heartbeat. This cannot recall a message already handed to Meta. Pending stage rows are deferred and rechecked. Check for pending changes before resuming. Individual opt-out remains available while the provider is paused.

## Customer controls and delivery rules

- An active customer account with an eligible, unique contact is required. Use the registered WhatsApp number or a matching confirmed account phone. Staff accounts and ambiguous customer links are excluded. Support must correct an unavailable contact through the normal identity checks.
- In **Settings**, enable and save WhatsApp, then confirm the last four digits and consent to shipment updates. The form shows only the final two digits. Quiet hours use Erbil time and can cross midnight. Leave both empty to clear them. The language at opt-in applies to the stage text. To change it, stop, switch language and subscribe again.
- Subscribing takes a snapshot of existing statuses. The next checks compare the latest stage and do not replay the whole shipment history. Each load is grouped per recipient. Receipt at origin is announced for Dubai only. Erbil arrival and delivery require confirmation for all the recipient's relevant pieces.
- Changes to phone, account link or channel can invalidate a subscription. Turning off the WhatsApp channel revokes the subscription. Re-enabling the channel alone does not re-enrol a customer.
- The dispatcher rechecks consent, linked account, current number, stage and quiet hours before a send. Outdated rows and rows queued more than 48 hours ago are cancelled. A provider rate limit allows a bounded retry. An ambiguous response or timeout is held for review. Confirm the outcome in Meta before considering manual intervention. Do not reset delivery flags to force retries.
- The customer sees up to twelve recent stage updates. Events are matched with a signed provider message ID. Names, phones, prices, addresses and arbitrary customer notes are excluded from the stage text.

## Verification without sending

Run these from the repository with Node 22.13 or newer and Deno 2. The fixture suite uses a disposable database in memory. The notification worker test uses a fake sender and signed sample callbacks. The browser test uses a locally served build, a configured Playwright installation and synthetic account data.

```sh
npm ci
npm ci --prefix tests/database
node tests/database/ops.mjs
node tests/notification-worker.mjs
deno test --node-modules-dir=none --no-lock tests/whatsapp-stages.test.ts tests/business-controls.test.ts
npm run build
node tests/harness/dev-server.mjs 8798
```

In a second terminal with `PLAYWRIGHT_PACKAGE` pointing at the Playwright package, run `GC_SITE_URL=http://127.0.0.1:8798 node tests/whatsapp-preferences.browser.mjs`. No live account, access token or real notification is required.

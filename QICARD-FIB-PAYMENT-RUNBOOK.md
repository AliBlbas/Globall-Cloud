# ڕێنمایی Payment ـی Globall Cloud — Qicard و FIB

ئەم وەشانە payment ـەکان بە شێوەی **server-side** جێبەجێ دەکات. Browser تەنها invoice balance، payment link، QR و status دەبینێت؛ هیچ password، client secret، terminal credential یان private key لە browser bundle ـدا نییە.

## Flow ـی کاروباری

| قۆناغ | Qicard | FIB |
|---|---|---|
| دروستکردن | `POST /api/v1/payment` بە terminal header و Basic Auth | OAuth2 Client Credentials، پاشان `POST /protected/v1/payments` |
| پیشاندانی پارەدان | `formUrl` ـی provider | QR، readable code و app link |
| پشتڕاستکردنەوە | `X-Signature` ـی RSA لە webhook و status re-query | callback ـی `id/status` و status re-query بە Bearer token |
| دۆخی کۆتایی | `SUCCESS` → succeeded، `FAILED`/`AUTHENTICATION_FAILED` → failed | `PAID` → succeeded؛ `DECLINED` بە هۆکاری `PAYMENT_CANCELLATION` → cancelled، بە هۆکاری `PAYMENT_EXPIRATION` → expired، هەر `DECLINED`ـێکی تر → failed؛ `REFUNDED` و `REFUND_REQUESTED` → `review_refund` |
| ledger | تەنها دوای amount/currency match و settlement RPC | تەنها دوای amount/currency match و settlement RPC |

## Secret ـە پێویستەکان

ئەم secret ـانە تەنها لە Supabase Edge Function secrets دابنێ؛ لە `.html`، `.js`، GitHub source یان Cloudflare public variables دانەبنێ:

```text
QICARD_API_BASE_URL=https://uat-sandbox-3ds-api.qi.iq
QICARD_USERNAME=...
QICARD_PASSWORD=...
QICARD_TERMINAL_ID=...
QICARD_WEBHOOK_PUBLIC_KEY=-----BEGIN PUBLIC KEY-----...
FIB_API_BASE_URL=https://fib-stage.fib.iq
FIB_CLIENT_ID=...
FIB_CLIENT_SECRET=...
FIB_CALLBACK_URL=https://<project>.supabase.co/functions/v1/payment-webhook/fib
QICARD_WEBHOOK_URL=https://<project>.supabase.co/functions/v1/payment-webhook/qicard
PAYMENT_FINISH_URL=https://globallcloud.com/#finance
QICARD_CHECKOUT_ENABLED=false
FIB_CHECKOUT_ENABLED=false
PAYMENT_WORKER_SECRET=...
```

بە بنەڕەت هەردوو بانک ناچالاکن. هەر بانکێک تەنها بە ڕێکخستنی `true` لە گۆڕاوەی تایبەت بەو بانکە و تەواوبوونی زانیارییەکانی کار دەکات. تەنها لە پڕۆژەی تاقیکردنەوەدا ناونیشانەکانی سەرەوەی تاقیکردنەوە بەکاربهێنە. بۆ کارکردنی ڕاستەقینە، پێش چالاککردن ناونیشانی فەرمی و هەژماری بازرگانیی پەسەندکراوی بانک و ئەنجامی تاقیکردنەوەکان بپشکنە. ناونیشانی FIB بۆ تاقیکردنەوە `https://fib-stage.fib.iq` ـە و بۆ کاری ڕاستەقینە `https://fib.prod.fib.iq` ـە [7]. گەڕاندنەوە بۆ `false` ڕێگری لە دەستپێکردنی پارەدانی نوێ دەکات. زانیارییەکانی بانک لە کاتی پشکنینی پارەدانە هەڵواسراوەکاندا بپارێزە.

## دامەزراندن و پاراستن

دوای پاشەکەوتکردن، لەسەر بنکەدراوەی نوێکراوەی پڕۆژەکە، گۆڕانکارییەکانی `verified_gateway_settlement` و `fib_refund_requested_review` بە ڕیز جێبەجێ بکە. پاشان `payment-webhook` و `payment-reconcile` و `payment-checkout` بڵاو بکەرەوە. تەنها `payment-checkout` بۆ کڕیاری چووەژوورەوە یان بەڕێوەبەری داراییە. هەژماری دوو قۆناغی پێویستی بە `aal2` هەیە.

واژۆی QiCard بە RSA-SHA256 دەپشکنرێت. لە هەردوو بانکدا هەمیشە سێرڤەر دۆخی مامەڵە، ژمارەی پارەدان، بڕ و دراو لە بانک دەخوێنێتەوە. وەڵامی دووبارە هەمان ئەنجامی گشتی دەگەڕێنێتەوە و هیچ تۆمارێکی دووەم زیاد ناکات. ئەگەر پشکنین کاتییەن سەرنەکەوێت، وەڵامی `503` دەدرێتەوە بۆ هەوڵدانەوە. فاکتۆری نیوەدراو بە تەواوی دراو هەژمار ناکرێت. دۆخەکانی گەڕاندنەوەی پارە بە `review_refund` لە `payment_webhook_events` بۆ پشکنینی دارایی تۆمار دەکرێن. پارە بە خۆکار ناگەڕێتەوە و پسووڵەی کۆن ناگۆڕێت.

## تاقیکردنەوە

`node tests/database/ops.mjs` دوای `npm ci` و `npm ci --prefix tests/database` بۆ پشکنینی ناوخۆیی بە داتابەیسی کاتی و وەڵامی دەستکردی بانک بەکاربهێنە. تاقیکردنەوەکە هیچ پەیوەندییەک بە بانکەوە ناکات.

بۆ تاقیکردنەوە لەگەڵ خودی بانک لە ژینگەی جیاکراوە، فاکتۆری IQD بە هەژمار و بارێکی تاقیکردنەوەوە ببەستەوە. لە `/#finance` هەر بانکێک بە جیا بپشکنە. دوو پەنجەرە، پەیامی دووبارە، وەڵامی هەڵە، بەسەرچوونی QR، هەڵوەشاندنەوە، پارەدانی بەشی و گەڕاندنەوە تاقی بکەرەوە. بڕی وەرگیراو لە فاکتۆر و پسووڵە و تۆماری دارایی بەراورد بکە. تەنها گەڕانەوە بۆ وێبگە دۆخی فاکتۆر ناگۆڕێت.

### سەرچاوەکان

[1] [QiCard API Features](https://developers-gate.qi.iq/docs/getting-started/api-features) — REST API و webhooks.

[2] [QiCard Create Payment](https://developers-gate.qi.iq/docs/api-endpoints/create-payment) — request/response و `formUrl`.

[3] [QiCard Basic Authentication](https://developers-gate.qi.iq/docs/api-auth/basic-auth) — Basic Auth و terminal header.

[4] [QiCard Webhook Verification](https://developers-gate.qi.iq/docs/webhook-guide/message-verification) — RSA-SHA256 و `X-Signature`.

[5] [QiCard Enable Webhooks](https://developers-gate.qi.iq/docs/webhook-guide/webhook-setup) — HTTPS callback و HTTP 200.

[6] [FIB Web Payments](https://fib.iq/integrations/web-payments/) — OAuth2، create/status/cancel، IQD، QR و callback.

[7] [@first-iraqi-bank/sdk](https://www.npmjs.com/package/@first-iraqi-bank/sdk) — SDK ـی فەرمیی FIB (وەشانی 1.5.0): ناونیشانەکانی dev و stage و prod، بڕی پارە وەک ژمارە، دۆخەکانی پارەدان و هۆکاری `DECLINED`.

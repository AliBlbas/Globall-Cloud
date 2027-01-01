# Dubai parcel photos and WhatsApp groups

## بۆ ستافی دوبەی

١. لە داشبۆرد «دەستپێکردنی سکانی دوبەی» دابگرە. ئەگەر چەند بارێک کاڵا وەردەگرن، بارەکە هەڵبژێرە. کۆدی GC و ناوی کڕیار بپشکنە. بۆ کڕیاری بێ کۆد ناوەکە بنووسە.

٢. کامێرای بەردەوام بکەرەوە. کاتێک سێرڤەر وەرگرتن پشتڕاست دەکاتەوە، پارسێلەکە تۆمار دەکرێت. کڕیاری خاوەن هەژمار ڕەنگە پێش ناردنی ئاگادارکردنەوەش تۆمارەکە ببینێت. لە سکانی تاکە لیبڵ، دوای پشکنین «پشتڕاستکردنەوە و تۆمارکردن» دابگرە.

٣. لە «پشکنینی کۆتایی» ژمارەی ئەم جارەی سکان و کۆی ڕیزی بارەکە جیاوازن. «تراک نەمبەرەکان» بکەرەوە و وێنەکان بپشکنە. ٢٠ تراکی جیاواز بە بنەڕەت ٢٠ پارچەیە. ئەگەر کۆی ڕیزەکە ٢٠ بێت، لە «گۆڕینی پارچە و بۆکس» ٥ بۆکس دابنێ و دڵنیا بە ١٥ پارچە دەمێنێتەوە.

٤. «پشتڕاستکردنەوە و ناردن» پوختەکە بۆ پۆرتاڵی هەر کڕیارێکی خاوەن هەژمار تۆمار دەکات. «پاشەکەوتکردن بۆ دواتر» و داخستنی پەنجەرە پوختە نانێرن. لە هەمان ئامێر و وێبگەڕ، بە هەمان ناونیشانی سایت و هەژماری ستاف، «سکانە چاوەڕوانەکان» بکەرەوە. لابردنی پشکنین لە ڕیزی ئامێر پارسێلی تۆمارکراو ناسڕێتەوە.

٥. بۆ ئەو کڕیارانەی هێشتا پێویستیان بە واتسئەپە، دوای پشتڕاستکردنەوە «ناردن بۆ واتسەپ» بکەرەوە. کردنەوەی پەنجەرەکە خۆی هیچ نامەیەک نانێرێت.

٦. لە واتساپی مۆبایل، ناوی گروپ کۆپی بکە. لە لیستی هاوبەشکردندا واتساپ هەڵبژێرە، بە ناوەکە بگەڕێ و کۆدی تەواو و ئەندامەکان بپشکنە. بۆ گروپی بەستراوەی فەرمی، وێنە و تراک نەمبەرەکان ببینە و «ناردن بۆ گروپ» دابگرە.

٧. ئەگەر دۆخی نامە نادیارە، سەرەتا ناو گروپەکە بپشکنە. وەرگرتنی داواکاری لەلایەن واتساپەوە بەڵگەی گەیشتنی وێنەکە بە کڕیار نییە.

## Which groups can receive photos?

- **Existing WhatsApp Business app groups.** Every unique active customer code supplies a search name. Staff copy it and choose the exact group on the phone. A contact QR or `wa.me` chat link gives no access to group membership. Browser sharing cannot select a WhatsApp group. The group directory supports different phone search names through a reviewed plain-text import. Never paste messages, phone lists or invite links.
- **Cloud API groups.** Meta limits the [Groups API](https://developers.facebook.com/documentation/business-messaging/whatsapp/groups/) to eligible Official Business Accounts. Meta excludes WhatsApp Business app numbers and multi-solution conversations. Its documented limit is eight participants per group. An authorized business phone can only list its own active API groups. This feature never creates groups, moves a phone number or invites customers. See [onboarding](https://developers.facebook.com/documentation/business-messaging/whatsapp/groups/get-started), [API reference](https://developers.facebook.com/documentation/business-messaging/whatsapp/groups/reference) and [per-message pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing).
- **Other workflows.** Named customers without a GC code, other origins and Erbil keep the existing manual tools. Personal shipment status templates and portal notices are independent. No scan, edit, directory sync or approval starts a send.

## Release and activation

1. Follow the checked Product release process. Apply the Dubai photo waybill and quantity migrations first, then `20270101003617_cargo_whatsapp_groups.sql`. The two new tables live under `gc_receiving`. The migration never updates existing directory entries, parcels, invoices or phone numbers.
2. Deploy `cargo-group-photos` through the validated Supabase function workflow with JWT verification enabled, then release the staff assets. Keep group mode unset for manual operation. Test a non-production account and synthetic photos first.
3. For an eligible sender, store `GC_WA_PHONE_ID` (the Meta phone number ID), `GC_WA_GROUP_TOKEN` (a scoped system-user token with WhatsApp business messaging access) and `GC_WA_GROUP_MODE=check` in Supabase Edge Function secrets only. Keep credentials out of client bundles, screenshots and Git. Check mode permits discovery and local binding review. It cannot upload media or send messages.
4. An active admin or super admin opens **Dubai loads → گروپەکانی واتساپ → دۆزینەوە لە Meta** and reviews the proposed matches before saving. Group titles must start with the complete GC code, optionally followed by a space and a name. Eastern Arabic digits and case normalize. Leading zeros are significant. Duplicate, unknown, invalid or conflicting rows are skipped. Changing a saved link requires a separate confirmed unlink and a fresh review.
5. Check an open Dubai line. The active group ID, sender and exact subject must match the saved binding. Where a customer number exists, that number in international format must appear in current WhatsApp membership. A mismatch cannot be overridden. If there is no number, an admin must check the actual members in WhatsApp, type the exact GC and approve the roster separately. The console displays only the last four digits when available. Hold approval if a member cannot be verified. A changed roster stops the send until reverified. Confirm consent and authorization for all recipients before enabling paid delivery.
6. Enable `GC_WA_GROUP_MODE=send` only for a verified eligible sender. A single deliberate staff click submits the pending set sequentially while the panel remains open. Each image is a separate API message with the GC and tracking number in its caption. Only booked, matching Dubai photos from the selected line are eligible. Each request rechecks authorization, the line version and group membership. The service accepts JPEG and PNG up to 5 MB. The on-device share and PDF tools remain available for other formats. Up to 1,000 photos can be reviewed together. Reviews expire after an hour. Reopen a long batch to resume after rechecking its status.
7. Confirm receipt with the intended test group before operational use. To stop new provider requests, unset group mode and reload staff views. An in-flight request may finish. Do not reset the delivery ledger or replay a timed-out send.

## Dubai review release

Deploy the compatible `cargo-loads` function with JWT verification before the staff build. This change uses the current schema. The encrypted draft stays on the receiving device with its operator. Preserve the review-aware function during a Pages rollback so older tabs cannot auto-confirm new sessions tagged `8dba`. Do not clear the browser’s site data to troubleshoot an outstanding draft.

Run the staff function checks and the synthetic dashboard, receipt, offline and photo suites before publishing. Confirm that closing a scan, a reload and a failed preview never call the summary writer. Exercise WhatsApp with mocked sharing only.

## Recovery and checks

The delivery ledger retains one claim per storage path across devices and group changes. A provider message ID records acceptance. Only a definite rejection permits a new attempt after fresh review. A missing result or unfinished claim requires staff to check the group and reconcile with the provider. No automatic retry occurs. Portal notifications and the existing phone share sheet do not update this ledger.

`npm test` exercises the actual handler with isolated Auth, database and Graph fixtures. Run `tests/cargo-photo-waybills.sql` from the tests directory in the disposable PostgreSQL 17 fixture. It includes the group permissions, approval and claim tests. Run `tests/cargo-group-photos.browser.mjs` with the local staff browser harness in Chromium and WebKit. Never use live customers as fixtures.

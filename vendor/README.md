# Vendored browser libraries

These files are served from our own origin so the Content-Security-Policy can
allow scripts from `'self'` only. Do not edit them. To upgrade, download the
new release, check it against the registry checksum, replace the file, rename
it with the new version and update every page that loads it.

| File | Package | Source | Tarball checksum |
| --- | --- | --- | --- |
| `supabase-2.120.0.js` | `@supabase/supabase-js@2.120.0`, `dist/umd/supabase.js` | npm | sha1 `06204d7d622cdd825e257e0345f4eadbdd7d67c4` (matches `npm view @supabase/supabase-js@2.120.0 dist.shasum`) |
| `qrcode-1.5.1.js` | `qrcode@1.5.1`, `build/qrcode.js` | npm | sha1 `0103f97317409f7bc91772ef30793a54cd59f0cb` |
| `jsbarcode-3.11.6.min.js` | `jsbarcode@3.11.6`, `dist/JsBarcode.all.min.js` | npm | sha1 `96e8fbc3395476e162982a6064b98a09b5ea02c0` |
| `xlsx-0.20.3.full.min.js` | SheetJS CE `0.20.3`, `dist/xlsx.full.min.js` | cdn.sheetjs.com (the npm registry only has 0.18.5, which is affected by CVE-2023-30533 and CVE-2024-22363) | sha256 `8dc73fc3b00203e72d176e85b50938627c7b086e607c682e8d3c22c02bb99fe8` |
| `zxing-browser-0.2.1.min.js` | `@zxing/browser@0.2.1`, `umd/zxing-browser.min.js` (self-contained, used by the staff barcode scanner) | npm | sha1 `41ca0b80648d131dec5d8cc18efbd62fae4646e7` |
| `fonts/vazirmatn-variable-33.0.3.woff2` | `vazirmatn@33.0.3`, `fonts/webfonts/Vazirmatn[wght].woff2` | npm | SIL Open Font License 1.1, see `fonts/Vazirmatn-OFL.txt` |

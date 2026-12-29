# ڕێنمایی باکئەپ و گەڕاندنەوە — Globall Cloud

**Workflow:** `.github/workflows/backup.yml` (ڕۆژانە، کاتژمێر 03:23ی هەولێر)  
**شوێنی هەڵگرتن:** Cloudflare R2، bucket ـی تایبەت `globall-cloud-backups`  
**ئامرازەکان:** `scripts/backup/` · **تاقیکردنەوە:** `tests/backup.behavior.mjs` و `.github/workflows/backup-selftest.yml`

## پشکنینی دۆخ · حالة النسخة الاحتياطية · Backup status

- **کوردی** بە هەژماری بەڕێوەبەری گشتی لە [دارایی](https://globallcloud.com/staff?tab=finance) یان [ڕێکخستنەکان](https://globallcloud.com/staff?tab=settings) «پاشەکەوتی ڕۆژانە» بکەرەوە. کاتی دیاریکراو ٠٣:٢٣ی بەیانییە بە کاتی هەولێر و دەکرێت جێبەجێکردن دوا بکەوێت. خشتە و ئەنجامی دوایین هەوڵ جیا پیشان دەدرێن. دۆخەکە تا خولەکێک لەبیرگەدا دەمێنێتەوە.
- **العربية** افتح «النسخ الاحتياطي اليومي» من [المالية](https://globallcloud.com/staff?tab=finance) أو [الإعدادات](https://globallcloud.com/staff?tab=settings) بحساب المدير العام. الموعد اليومي 03:23 بتوقيت أربيل وقد يتأخر التنفيذ. تأكد من نجاح النسخ واختبار الاستعادة وتسجيل النتيجة. قد يتأخر تحديث الحالة دقيقة واحدة.
- **English** As a super admin, open **Daily backup** in [Finance](https://globallcloud.com/staff?tab=finance) or [Settings](https://globallcloud.com/staff?tab=settings). The target time is 03:23 in Erbil. GitHub may start later. Look for a successful backup, restore test and result report. The status may be cached for a minute.

## چی باکئەپ دەکرێت

| بەش | چی تێدایە | چەند جار |
|---|---|---|
| Database | `roles.sql`، `schema.sql`، `data.sql` (بە `supabase db dump`ـی فەرمی)؛ `extras.sql` (policy و trigger ـەکانی سەر `auth`/`storage`، و cron job ـەکانی pg_cron، کە dump ـی ئاسایی جێیان دەهێڵێت)؛ `outbound.sql` (تەنها بۆ زانیاری: webhook، cron job وەک خۆی، ناوی Vault secret) | هەموو ڕۆژێک، کۆپییەکی تەواو |
| Storage | هەموو فایلێکی هەموو bucket ـێک (avatars، وێنەی بار، بەڵگەنامە، …) | هەموو ڕۆژێک؛ تەنها فایلی نوێ یان گۆڕاو بار دەکرێت |
| مێژوو | هەر run ـێک تۆماری `status/runs/…-ok.json` یان `-failed.json` دەنووسێت | هەموو run ـێک |

**ئەوەی تێیدا نییە** (لە کاتی گەڕاندنەوەی تەواودا بە دەست دووبارە دادەنرێنەوە): بەهای Vault secret ـەکان (تەنها ناوەکانیان لە `outbound.sql` هەن)، secret ـەکانی Edge Functions، ڕێکخستنەکانی Auth لە dashboard (SMTP، redirect URL)، و کۆدی Edge Functions (ئەوە لە git ـدایە). مێژووی run ـی cron job ـەکانیش (`cron.job_run_details`) تێیدا نییە: تەنها log ـە و pg_cron خاوەنیەتی.

## چۆن دەتپارێزێت

- **شاردنەوە (encryption):** هەموو فایلێک پێش ناردن بە gpg (OpenPGP، AES-256) دادەخرێت. بێ `BACKUP_PASSPHRASE` کەس ناتوانێت بیخوێنێتەوە، Cloudflare خۆیشی نا.
- **پشکنینی سەلامەتی:** هەر فایلێک دوای ناردن دووبارە دادەبەزێنرێت و checksum ـەکەی (SHA-256) بەراورد دەکرێت. دواتر ڕۆژانە نموونەی 50 فایل، و ڕۆژانی یەکشەممە هەموو فایلەکان، دادەبەزێنرێن و دەکرێنەوە.
- **تاقیکردنەوەی Restore ڕۆژانە:** هەر شەوێک backup ـی نوێ دەخرێتە Supabase ـێکی کاتی لەسەر runner. ژمارەی ڕیزی هەموو خشتەکان، policy، trigger و هەموو فایلەکان بەراورد دەکرێن، دواتر هەمووی دەسڕدرێتەوە.
- **پاراستن لە سڕینەوەی هەڵە:** هیچ ئامرازێک فەرمانی سڕینەوەی (DELETE) تێدا نییە. هەر کلیلێک تەنها یەک جار دەنووسرێت (`If-None-Match: *`). **Bucket lock rule** ـی R2 ڕێگە نادات هیچ فایلێک پێش 30 ڕۆژ بسڕدرێتەوە یان بگۆڕدرێت، تەنانەت بە token ـی دزراویش. ئەگەر خشتەیەک لە ڕۆژێکەوە بۆ ڕۆژێکی تر زیاتر لە 20% کەم بێتەوە، issue ـی `backup-anomaly` دەکرێتەوە (تەنها ناوی خشتە و ڕێژەی سەدی، هیچ داتا یان ژمارەیەک نا).
- **جیاکردنەوە لە Database ـی سەرەکی:** backup لە دابینکەرێکی تر (Cloudflare) هەڵدەگیرێت، نەک لە Supabase. `restore-db` هەرگیز نانووسێتە سەر project ـی production (`ahslifnthiwfkmaswjno`) و ڕەتی دەکاتەوە. job ـی restore drill هیچ کلیلێکی production ـی نییە.
- **ئاگادارکردنەوە:** ئەگەر هەر قۆناغێک شکست بهێنێت، issue ـێک بە label ـی `backup-failure` دەکرێتەوە (یان comment لەسەر ئەوەی کراوەیە دادەنرێت). issue ـەکە دەدرێتە خاوەنی repository (assign)، بۆیە GitHub بە ئیمەیڵ و لە ئەپی مۆبایل ئاگادارت دەکاتەوە، هەر ڕێکخستنێکی Watch ـت هەبێت. کە دواتر سەرکەوتوو بوو، issue ـەکە خۆی دادەخرێت.
- **Log ـی گشتی:** repository گشتییە، بۆیە log ـەکان تەنها کۆی گشتی نیشان دەدەن (ژمارەی خشتە و فایل، قەبارە). هیچ ڕیزێکی داتا، ناوی فایل یان secret ـێک تێیاندا نییە، و هەڵەکانی psql پێش نیشاندان پاک دەکرێنەوە.

## ڕێگای خێرای ڕێکخستنی یەکجارە

ئامرازەکە لەسەر کۆمپیوتەرێکی متمانەپێکراو بەکاربهێنە. [Node.js](https://nodejs.org/) وەشانی ٢٠ یان نوێتر و [GitHub CLI](https://cli.github.com/) پێویستن. هەژمارەکەت لە GitHub CLI دەبێت بتوانێت نهێنییەکانی Actions بۆ `AliBlbas/Globall-Cloud` دابنێت و workflow بەڕێوە ببات. بۆ ئەم ئامرازە پێویست بە `npm install` نییە.

**ئەگەر کلیل یان تۆکنێک لە چات یان فایلێکی گشتیدا دەرکەوتووە، پێش دەستپێکردن لە Cloudflare هەڵیبەشێنەوە و کلیلێکی نوێ تەنها بۆ `globall-cloud-backups` دروست بکە.** هیچ بەهایەک لە کۆد، چات، Issue، فەرمانی تێرمیناڵ یان وێنەی شاشە دانەنێ.

١. لە ناو فۆڵدەری پڕۆژەکە، `npm run backup:check` تەنها دەسەڵات، چالاکیی workflow و ناوی ڕێکخستنە کەمەکان دەپشکنێت. هەڵەی `403` واتە پێویستت بە دەستگەیشتن بە Actions Secrets هەیە. گۆڕینی کۆد بە تەنها ئەو دەسەڵاتە نادات.
٢. لە بەشی Setup لە خوارەوە کلیلە نوێیەکانی R2، ناونیشانی Session pooler و کلیلی نهێنیی Supabase ئامادە بکە. بۆ یەکەم کۆپی، وشەیەکی نهێنیی درێژ و هەڕەمەکی لە بەڕێوەبەری وشە نهێنییەکاندا دروست بکە و بە جیا بیپارێزە. بۆ کۆپیی پێشوو هەمان وشەی ڕەسەن بەکاربهێنە.
٣. `npm run backup:setup` جێبەجێ بکە. دەتوانیت ڕاستەوخۆ `node scripts/backup/setup.mjs --apply` بەکاربهێنیت. کاتێک ناوی خانەکە دەرکەوت، بەهاکە بە تەنها یەک دێڕ لە تێرمیناڵ دابنێ و Enter دابگرە. لە کاتی نووسیندا هیچ پیتێک پیشان نادرێت. ئەگەر ناسنامەی هەژمار لە ڕێکخستنی Cloudflare Pages دیار بێت، ئامرازەکە خۆی دایدەنێت. ئەگەر داوای `R2_ACCOUNT_ID` کرا، دەتوانیت ناونیشانی بنەڕەتیی R2 بە تەواوی لەو خانەیە دابنێیت.
٤. ئامرازەکە تەنها نهێنییە کەمەکان لە GitHub دادەنێت، ئەوانەی هەن ناگۆڕێت. ئەگەر کلیلەکانی R2 بە تەواوی بەردەست بن، پێش دانانیان توانای خوێندنەوەی bucket دەپشکنێت. کلیلی نوێی Supabase بە خوێندنەوەی لیستی bucket ـەکان تاقی دەکرێتەوە. تەنها لە کاتی پاشەکەوتی ڕاستەقینەدا دەسەڵاتی نووسین و پەیوەندی بە داتابەیس پشتڕاست دەبنەوە.
٥. ئەگەر هەموو ناوەکان هەبن، پاشەکەوتێکی ڕاستەقینە دەست پێدەکات. هەموو فایلەکان دووبارە دەخوێنرێنەوە و داتابەیس و فایلەکان لە ژینگەیەکی کاتی تاقی دەکرێنەوە. ئەگەر پەیوەندی پچڕا، پێش دووبارەکردنەوە [ئەنجامی جێبەجێکردن](https://github.com/AliBlbas/Globall-Cloud/actions/workflows/backup.yml) بپشکنە. سەرکەوتنی `backup-selftest.yml` تەنها تاقیکردنەوەیە بە داتای ساختە.

بۆ گۆڕینی کلیلێکی پێشتر تۆمارکراو [Actions Secrets](https://github.com/AliBlbas/Globall-Cloud/settings/secrets/actions) بەکاربهێنە. `BACKUP_PASSPHRASE` مەگۆڕە تا دڵنیابیت کۆپییە کۆنەکان و هەموو فایلە هاوبەشەکان بە وشەی ڕەسەن دەکرێنەوە.

## Setup · ڕێکخستنی یەکجاری

### 1. Cloudflare R2 token

سەرەتا لە Cloudflare R2 دڵنیابە کە `globall-cloud-backups` هەیە و تایبەتە. ئەگەر نییە، بە هەمان ناو دروستی بکە. بۆ ئەم شوێنە دەستگەیشتنی گشتی بە ڕێگەی `r2.dev` یان دۆمەینی تایبەت چالاک مەکە. ئەگەر تۆکنەکە پێشتر لە چات نێردراوە، لە **Manage API tokens** هەڵیبەشێنەوە و کلیلی نوێ بەکاربهێنە.


Dashboard → **R2 Object Storage** → **Manage API tokens** (<https://dash.cloudflare.com/?to=/:account/r2/api-tokens>) → **Create Account API token**:
- **Permissions:** `Object Read & Write`
- **Specify bucket(s):** `Apply to specific buckets only` → `globall-cloud-backups`
- **TTL:** Forever (یان بەرواری کۆتایی، و پێش ئەوە token ـی نوێ دروست بکە)
- **Client IP Address Filtering:** بەتاڵی بهێڵە (runner ـەکانی GitHub IP ـی جێگیریان نییە)

دوای Create سێ شت دەردەکەون: **Access Key ID**، **Secret Access Key** و **Account ID** (لە ناو endpoint ـەکەدایە: `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`). Secret تەنها یەک جار نیشان دەدرێت.

### 2. Bucket lock (پاراستن لە سڕینەوە)

ئەم هەنگاوە و هەنگاوی ٣ هەڵبژاردەن. ماوەکان نموونەن. ئامرازی ڕێکخستن هیچ یاسای قوفڵکردن یان سڕینەوە دانانێت. ئەگەر بڕیارێک بۆ سڕینەوەی کۆپییە کۆنەکان نەدراوە، یاسای سڕینەوە دامەنێ.

R2 → `globall-cloud-backups` → **Settings** → **Bucket lock rules** → **Add rule**:
- Rule name: `keep-30-days` · Prefix: بەتاڵ (هەموو bucket) · Retention: **30 days**

### 3. Lifecycle (نموونەی ماوەی هەڵگرتن لە ئەگەری هەڵبژاردنی سڕینەوەی خۆکار)
R2 → `globall-cloud-backups` → **Settings** → **Object lifecycle rules**:

| Prefix | Action |
|---|---|
| `db/` | Delete objects after **180 days** |
| `storage/manifests/` | Delete objects after **180 days** |
| `status/` | Delete objects after **365 days** |

⚠️ هیچ rule ـێک بۆ `storage/blobs/` دامەنێ: هەر فایلێکی Storage تەنها یەک کۆپی تێدایە و هەموو ڕۆژەکان پێکەوە بەکاری دەهێنن.

### 4. Database connection string
Supabase dashboard → **Connect** → **Session pooler**، شێوەکەی:
`postgresql://postgres.ahslifnthiwfkmaswjno:[PASSWORD]@<pooler-host>:5432/postgres`

(`<pooler-host>` وەک `aws-0-eu-central-1.pooler.supabase.com`ـە؛ ڕێک ئەوەی dashboard نیشانی دەدات کۆپی بکە، و `[PASSWORD]` بە password ـی ڕاستەقینە بگۆڕە.) Direct connection بەکارمەهێنە، چونکە runner ـەکانی GitHub پەیوەندیی IPv6 یان نییە. ئەگەر password ـەکەت لەبیر نییە، لە **Database → Settings → Reset database password** password ـێکی نوێی تەنها پیت و ژمارە دروست بکە. پێش ئەوە دڵنیابە هیچ شتێکی تر password ـە کۆنەکە بەکارناهێنێت.

### 5. Passphrase ـی شاردنەوە
لە کۆمپیوتەری خۆت: `openssl rand -base64 32`
⚠️ **ئەمە لە شوێنێکی ئەمنی دەرەوەی GitHub ـیش هەڵبگرە** (password manager یان کاغەز لە سەندووقێکدا). ئەگەر GitHub secret ـەکە ون بێت و تۆ کۆپییەکت نەبێت، هیچ backup ـێک ناکرێتەوە.

### 6. GitHub secrets
Repository → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**:

| ناو | بەها |
|---|---|
| `R2_ACCOUNT_ID` | Account ID ی Cloudflare |
| `R2_ACCESS_KEY_ID` | Access Key ID ی token ـەکە |
| `R2_SECRET_ACCESS_KEY` | Secret Access Key ی token ـەکە |
| `SUPABASE_DB_URL` | connection string ـی هەنگاوی 4، لەگەڵ password ـی ڕاستەقینە |
| `SUPABASE_SERVICE_ROLE_KEY` | secret key ـێکی نوێی تایبەت بەم کارە (`sb_secret_…`): Supabase → **Project Settings → API Keys** → **Publishable and secret API keys** → **Secret keys** → **Add new secret key**، ناوی بنێ `github_backup`. key ـی کۆنی `service_role` (legacy JWT) تەنها تا کۆتایی 2026 کار دەکات، بۆیە بەکاری مەهێنە. |
| `BACKUP_PASSPHRASE` | passphrase ـی هەنگاوی 5 |

### 7. یەکەم run
ئەگەر `backup:setup` پێشتر هەوڵێکی دەست پێکردووە، لە [مێژووی پاشەکەوت](https://github.com/AliBlbas/Globall-Cloud/actions/workflows/backup.yml) ئەنجامەکەی بپشکنە. بۆ یەکەم هەوڵ بە دەست، **Run workflow** بکەرەوە و لقی `Product` هەڵبژێرە. هەردوو هەڵبژاردەی `restore_drill` و `verify_all_files` چالاک بکە. دەبێت هەر سێ هەنگاو سەرکەوتوو بن. هەنگاوێک کە جێبەجێ نەکرابێت بە سەرکەوتوو هەژمار ناکرێت.

## کاری ڕۆژانە

- ئەنجامی هەر شەوێک لە **Actions → Daily backup to Cloudflare R2** دەردەکەوێت، و Summary ـی هەر run ـێک ڕاپۆرتی تەواوی تێدایە.
- issue ـی کراوە بە label ـی `backup-failure` واتە باکئەپی دوایین شکستی هێناوە، و `backup-anomaly` واتە داتایەک بە شێوەیەکی چاوەڕواننەکراو کەم بووەتەوە.
- مێژوو لە R2: `node scripts/backup/cli.mjs history` (پێویستی بە env ـی R2 هەیە).
- ⚠️ GitHub ئەگەر repository ـێکی گشتی 60 ڕۆژ هیچ گۆڕانکارییەکی تێدا نەکرێت، workflow ـە خشتەکراوەکانی دەوەستێنێت. ئەگەر ئیمەیڵی ئاگادارییەکەی هات، لە Actions ـەوە **Enable workflow** بکە.

## When a backup fails · کاتێک باکئەپ شکست دەهێنێت

issue ـەکە لینکی run ـەکەی تێدایە. یەکەم هەنگاوی سوور بکەرەوە:

| هەنگاوی سوور | هۆی باو | چارەسەر |
|---|---|---|
| Check the backup settings | secret ـێک دانەنراوە یان هەڵەیە | Summary ـەکە ناوی secret ـەکە دەڵێت؛ لە Settings → Secrets چاکی بکە |
| Dump the database | password ـی database گۆڕاوە، یان host ـی pooler هەڵەیە | `SUPABASE_DB_URL` نوێ بکەرەوە (Setup، هەنگاوی 4) |
| Encrypt and upload / Back up every Storage file | token ـی R2 بەسەرچووە یان دەسەڵاتی نییە (`403`) | token ـی نوێ دروست بکە (Setup، هەنگاوی 1) و secret ـەکان نوێ بکەرەوە |
| Back up every Storage file | `SUPABASE_SERVICE_ROLE_KEY` گۆڕاوە | key ـی نوێ دابنێ |
| Read the backup back and check it | فایلێک لە R2 تێکچووە | جێی مەترسییە: run ـێکی تر بە دەست بکە (Run workflow)، ئەگەر دووبارە بووەوە بە Cloudflare ڕابگەیەنە |
| Start a throwaway Supabase | پۆرتی ناوخۆیی گیرابوو (`address already in use`) | ژینگەی تاقیکردنەوە تا سێ جووت پۆرت هەوڵ دەدات. ئەگەر هەموویان گیرابوون و پاشەکەوت سەرکەوتبوو، **Re-run failed jobs** هەڵبژێرە تا هەمان کۆپی لەسەر ئامێرێکی تازە بپشکنرێت. |
| Restore drill | `Private review permissions did not survive the restore` | گەڕاندنەوە پێش کۆپیکردنی تۆمارە تایبەتەکان وەستاوە. لە بنکەدراوەیەکی نوێ و بەتاڵ، بە نوێترین وەشانی `restore-db` دووبارە تاقی بکەرەوە. ئەم ئامرازە دەسەڵاتی زیادەی بنەڕەتی لەسەر `gc_owner_control` و، ئەگەر هەبێت، `gc_work_queue` لادەبات. پشکنینی دەسەڵات و پاراستنی ڕیزەکان تێمەپەڕێنە. |
| Restore drill | وەشانی Supabase گۆڕاوە یان خشتەیەکی نوێی managed هاتووە | log ـی `restore-db` ناوی خشتەکە دەڵێت (هیچ داتایەکی تێدا نییە)؛ ئامرازەکە نوێ بکەرەوە |

ئەگەر گۆڕانی کۆد پێویست بوو، دوای بڵاوکردنەوەی وەشانی نوێ **Run workflow** بکە. ئەگەر کێشەکە کاتی بوو، **Re-run failed jobs** لە هەمان وەشان هەوڵ دەداتەوە. دوای سەرکەوتن issue ـەکە خۆی دادەخرێت.

## Restore · گەڕاندنەوە

**یاسای سەرەکی:** هەرگیز backup مەخەرە سەر database ـی production. هەمیشە بۆ **project ـێکی نوێ و بەتاڵ**ـی Supabase بیگەڕێنەرەوە، پشکنینی بکە، دواتر سایتەکە بگوازەرەوە بۆ ئەوێ. `restore-db` خۆی production ڕەت دەکاتەوە.

ئامادەکاری لە کۆمپیوتەرێک کە Node 20+، gpg و psql ی تێدایە:
```bash
export R2_ACCOUNT_ID=… R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=… BACKUP_PASSPHRASE=…
node scripts/backup/cli.mjs history            # کام ڕۆژ؟
```

### A. هەموو database (کارەساتی گەورە)
1. Supabase project ـێکی نوێ دروست بکە (هەمان region: `eu-central-1`، Postgres 17).
2. backup دابەزێنە و بیکەرەوە (تەنها بۆ خوێندنەوە، لە دەرەوەی git):
   ```bash
   node scripts/backup/cli.mjs fetch-db --set latest --out ./restore     # یان --set 20261214T002300Z
   ```
3. بیخەرە project ـە نوێیەکە (session pooler URL ـی project ـی نوێ):
   ```bash
   node scripts/backup/cli.mjs restore-db  --dir ./restore --db-url "$NEW_DB_URL" --confirm-host <host-ی-نوێ>
   node scripts/backup/cli.mjs check-restore --dir ./restore --db-url "$NEW_DB_URL" --confirm-host <host-ی-نوێ>
   ```
   schema و داتا لە یەک transaction ـدان: ئەگەر شتێک هەڵە بێت هیچ نانووسرێت. دوای ئەوە `extras.sql` جێبەجێ دەکرێت (policy، trigger، و cron job). cron job ـەکان هەمیشە **بە کوژاوەیی** دەگەڕێنەوە، بۆ ئەوەی کۆپییەکی گەڕێندراوە خۆی پەیوەندی بە خزمەتگوزارییە زیندووەکانەوە نەکات.
   لە داتابەیسێکی نوێدا `restore-db` پێش گەڕاندنەوەی ڕیزەکان مۆڵەتی فەنکشنی پێداچوونەوە وەک سیستەمی سەرەکی دادەنێتەوە. ئەگەر بەشی پێداچوونەوە پێشتر لە داتابەیسەکە هەبێت یان مۆڵەتەکان ناگونجێن، پرۆسەکە دەوەستێت و ئەو گۆڕانکارییانەی لەو مامەڵەیەدا کراون هەڵدەوەشێنەوە. بۆ ئەم کارە تەنها داتابەیسێکی نوێ و جیاواز بەکاربهێنە.

   لە پاشەکەوتە نوێکاندا `check-restore` مۆڵەتی خشتە تایبەتەکانی پێداچوونەوە و مۆڵەتی جێبەجێکردنی فەنکشنەکانیش لە کۆپیی گەڕێندراوەکە دەپشکنێت. ئەم پشکنینە تەنها زانیاریی مۆڵەتەکان دەخوێنێتەوە. هەژمارێک چالاک ناکات و هیچ دەسەڵاتێک ناگۆڕێت.

   لە `check-report.json`، ئەگەر `private_access` بەهای `true` بێت، پشکنینەکە سەرکەوتووە. `null` بۆ کۆپییە کۆنەکانە کە هیچ یەک لەو دوو خشتەیەیان تێدا نییە. ئەگەر `false` بوو، پێش گواستنەوەی سایت، لە کۆپیی تاقیکردنەوەدا مۆڵەت و پاراستنی ڕیزەکان بەراورد بکە لەگەڵ `20261219010339_owner_access_review.sql`. پشکنینی ژمارەی ڕیزەکان بە تەنیا بەس نییە.

4. فایلەکان (پێشتر بەبێ `--apply` ببینە چی دەکات):
   ```bash
   RESTORE_SUPABASE_KEY=<service key ی project ـی نوێ> node scripts/backup/cli.mjs restore-storage --set latest --to-url https://<ref-ی-نوێ>.supabase.co --confirm-target <ref-ی-نوێ> --after-db-restore
   … هەمان فەرمان + --apply
   ```
   `--after-db-restore` تەنها لێرە بەکاربهێنە: هەنگاوی 3 ڕیزی هەموو فایلەکانی هێناوەتەوە، بەڵام خودی فایلەکان هێشتا نین. بەم flag ـە فایلێک کە Storage ناتوانێت بیدات (وەڵامی 500) وەک «ون» دادەنرێت و لە backup ـەوە پڕ دەکرێتەوە.
5. بە دەست دووبارە دایبنێرەوە: Vault secret ـەکان (ناوەکانیان لە `./restore/outbound.sql` ـدایە)، secret ـەکانی Edge Functions، deploy ـی Functions، ڕێکخستنەکانی Auth (SMTP، redirect URL)، و webhook ـەکان. دوای دڵنیابوون لەوەی URL ـەکان بۆ project ـی نوێ دەچن، cron job ـەکان یەک بە یەک چالاک بکەرەوە:
   ```sql
   select cron.alter_job(jobid, active := true) from cron.job where jobname = '<ناوی job>';
   ```
   (`update cron.job …` لەسەر Supabase ڕێگەی پێ نادرێت: `postgres` تەنها دەتوانێت `cron.job` بخوێنێتەوە.)
6. project ref ـی نوێ لە ڕێکخستنەکانی سایت و workflow ـەکان (`SUPABASE_PROJECT_REF`) دابنێ.
7. لە کۆتاییدا `./restore` بسڕەوە، چونکە داتای ناشاردراوە.

لە تاقیکردنەوەی ناوخۆییدا دوای گەڕاندنەوەی فایلەکان، ئامرازەکە هەموویان لە کۆپیی تاقیکردنەوە دووبارە دادەبەزێنێت و پەنجەمۆری SHA-256 ـیان بە پاشەکەوتەکە بەراورد دەکات. ئەگەر فایلێکی جیاواز لە پێشەوە هەبێت، دەستی لێ نادات و ئاماژە بە کێشەکە دەکات. هەڵبژاردەی `--after-db-restore` بۆ کۆپیی تازەیە. لەسەر پڕۆژەی سەرەکی قبوڵ ناکرێت.

### پشکنینی دەسەڵاتەکان لە کۆپیی نوێدا

پێش گەڕاندنەوەی یەکەم ڕیز، `restore-db` دەسەڵاتی تۆماری سکانی بارکردن، کۆدی وەرگرتن و پەسەندکردنی سندوق لە کۆپیی نوێدا دادەنێتەوە. کۆد و وردەکاریی دارایی بۆ میوان و بەکارهێنەری ئاسایی کراوە نین. ڕاپۆرتی کاری ئەمڕۆی خاوەن‌سیستەم هەمان مەرجی ناسنامە و پشتڕاستکردنەوەی دوو هەنگاوی دەپارێزێت. دامەزرێنەری `dbdev` بۆ ڕۆڵەکانی ئەپ داخراوە.

`check-restore` تەنها بە خوێندنەوە دووبارە دەسەڵاتەکان و پاراستنی ڕیزەکان دەپشکنێت. ئەگەر هەڵەی دەسەڵات هات، کۆپیی نوێ بەکارمەخە. دەسەڵاتە بنەڕەتییەکانی بنکەی ئامانج و تەواوی فایلەکانی سکیما بپشکنە و گەڕاندنەوە لەسەر بنکەی تاقیکردنەوەی بەتاڵ دووبارە بکەرەوە.

### ئاگاداریی مۆبایل دوای گەڕاندنەوە

لە کۆپیی تاقیکردنەوەدا ناردنی پەیام و کارە خۆکارەکان ناچالاک بهێڵەوە. لە گواستنەوەی ڕاستەقینە بۆ پڕۆژەی نوێ، پێش چالاککردنی `notification-dispatch` دڵنیابە کە تەنها یەک سێرڤەر پەیام دەنێرێت. پاشەکەوتەکە کلیلی تایبەتی `VAPID` و کلیلی شاردنەوەی ناونیشانی ئامێر لەخۆ ناگرێت.

ئەگەر کلیلی پێشوو بە هەمان ناسنامە لە `Vault` بەردەست نەبێت، `notification-dispatch` کلیلێکی نوێ دروست دەکات و بەشداریی ئامێرە کۆنەکان ڕادەگرێت. پێویستە کڕیار خۆی لە ڕێکخستنەکان دووبارە ڕەزامەندی بدات. بۆ پشکنین، سەرەتا تەنها بە هەژمار و ئامێرێکی تاقیکردنەوە چالاککردن و وەستاندن تاقی بکەرەوە. کلیل یان ناونیشانی ئامێر لە تۆمارەکان بڵاو مەکەرەوە.

### پاراستنی فایلە تایبەتەکان لە کاتی گەڕاندنەوە

پێش نووسینی یەکەم فایل، `restore-storage --apply` هەموو شوێنە هەڵبژێردراوەکان دەپشکنێت. ئەگەر لە پڕۆژەی مەبەست یەکێکیان گشتی بێت، گەڕاندنەوە ڕادەوەستێت. لە بەشی Storage دڵنیابە کە شوێنی مەبەست تایبەتە و پاشان دووبارە هەوڵ بدەوە. هەر شوێنێکی نوێ بە شێوەی تایبەت دروست دەکرێت، تەنانەت ئەگەر لە پاشەکەوتی کۆندا گشتی بووبێت.

تەنها لە کۆپیی تاقیکردنەوەی ناوخۆیی بە `--after-db-restore` ئامرازەکە دەتوانێت شوێنی گشتیی کۆن بکاتە تایبەت. پێش گواستنەوەی فایلەکان دووبارە دۆخی هەموویان دەپشکنێت. بۆ پشکنینی وێنەی پرۆفایل بە هەژماری خاوەنی وێنەکە بچۆ ژوورەوە و لە ڕێکخستنەکان بیکەرەوە. بەستەری گشتیی کۆن بەکار مەهێنە.

### پشکنینی شوێن و دەسەڵاتی `supabase-dbdev`

بۆ [ئاگاداریی 0014](https://supabase.com/docs/guides/database/database-linter?lint=0014_extension_in_public)، [پشکنینی تەنها خوێندنەوە](../scripts/backup/check-dbdev-access.sql) بەکاربهێنە. `registered_in` شوێنی تۆمارکردنی زیادکراوەکە پیشان دەدات. فەنکشنی دامەزراندن لە سکیمای `dbdev` ـە. ئەگەر زیادکراوەکە دانەمەزرابێت هیچ ڕیزێک ناگەڕێتەوە.

- `expected_members`، `installer_invoker` و `api_access_blocked` دەبێت هەرسێکیان `true` بن. هەر بەهایەکی تر پێویستی بە پێداچوونەوەی دەسەڵات و پێکهاتەی زیادکراوەکە هەیە.
- ئەگەر `registered_in=public` و `supports_set_schema=false`، بە فەرمانی `SET SCHEMA` ناگوازرێتەوە. ئەگەر `operator_has_owner_rights=false`، داوا لە پشتیوانیی Supabase بکە ڕێگای پشتگیریکراو بۆ گواستنەوەی هەمان وەشان بۆ `extensions` دیاری بکات. ئەنجامی پشکنین و ژمارەی ئاگادارییەکە بەسن. کلیل یان کۆپیی داتابەیس مەنێرە.
- پێش هەر گۆڕانێک پاشەکەوتێکی تازە و تاقیکراوە پێویستە. پاش گۆڕان، وەشان و دەسەڵاتەکان بەراورد بکە، ئاگادارییەکانی Supabase بپشکنەوە و گەڕاندنەوە لەسەر کۆپییەکی کاتی تاقی بکەرەوە. بۆ لابردنی ئاگادارییەکە هیچ زیادکراوەیەک مەسڕەوە.

### پاشەکەوتی کۆن و هەڵەی `supabase-dbdev`

پاشەکەوتی پێشوو `public` بەکاردەهێنێت. وەشانی نوێ `public` و `extensions` هەردووکیان دەناسێتەوە. لە کاتی گەڕاندنەوەدا شوێنی ڕەسەنی پاشەکەوتەکە، وەشانی پاکێجەکە و پشکنینی ناوەڕۆکەکەی دەبێت یەک بگرنەوە. ئەگەر شوێنەکە لە کاتی پاشەکەوتکردندا گۆڕا، پاشەکەوتەکە لە سەرەتاوە دووبارە بکەوە. دەستکاری فایلی هەڵگیراو مەکە.

تەنها کۆپییەکی بەتاڵی Supabase بۆ تاقیکردنەوە بەکاربهێنە. بۆ پاشەکەوتی کۆن، `--dbdev-from` تەنها ناوەڕۆکی هەمان وەشان دەگوازێتەوە. شوێنی دامەزراندن لە پاشەکەوتە بنەڕەتییەکە وەردەگیرێت. دوای گەڕاندنەوە دڵنیا ببەوە `anon`، `authenticated` و `service_role` ناتوانن `dbdev.install` بەکاربهێنن.

لە دۆخی `extension "supabase-dbdev" is not available`دا، یەکەم جار ببینە هەنگاوی بارکردن و پشکنینی R2 سەرکەوتوون یان نا. شکست لە گەڕاندنەوەدا لەسەر کۆپیی کاتییە. تا پشکنینی تەواوی خشتە و فایلەکان سەرنەکەوێت، گەڕاندنەوە پشتڕاست نەکراوەتەوە.

- بۆ پاشەکەوتێکی نوێ لە [Daily backup to Cloudflare R2](https://github.com/AliBlbas/Globall-Cloud/actions/workflows/backup.yml) لقی `Product` هەڵبژێرە و **Run workflow** دابگرە. هەردوو هەڵبژاردەی گەڕاندنەوە و پشکنینی هەموو فایلەکان چالاک بکە. دووبارەکردنەوەی هەوڵی کۆن بە **Re-run jobs** هەمان کۆدی پێشووتر بەکار دەهێنێت.
- ئامرازەکە وەشانی دامەزراوی `supabase-dbdev` لە کاتەلۆگی `pg_tle` دەخوێنێتەوە و لەناو `schema.sql` ـی شفرەکراودا هەڵیدەگرێت. لە کاتی گەڕاندنەوەدا پێویستە `pg_tle` لە ژینگەی مەبەست بەردەست بێت. وەشان و پەنجەمۆری SHA-256 ـی پێکهاتەکە پێش بارکردنی داتا و دوای گەڕاندنەوە پشکنراون. هیچ کۆدێک لە ئینتەرنێت دانابەزێت.
- بۆ پاشەکەوتێکی کۆن کە تەنها فەرمانی دامەزراندنی تێدایە، دوو کۆپیی پشتڕاستکراوەی هەمان پڕۆژە لە دەرەوەی Git دابەزێنە. `OLD_SET` ناسنامەی پاشەکەوتی کۆنە و `PACKAGE_SET` ناسنامەی پاشەکەوتێکی نوێیە کە هەمان وەشانی پێکهاتەی تێدایە. وەشانی پێشووتر بە دڵنیایی دیاری بکە. لەم نموونەیەدا `0.0.5` ـە. ئەگەر وەشانەکان جیاواز بوون، کارەکە ڕادەوەستێت.

```bash
umask 077
node scripts/backup/cli.mjs fetch-db --set "$OLD_SET" --out ./old-set
node scripts/backup/cli.mjs fetch-db --set "$PACKAGE_SET" --out ./package-set
node scripts/backup/cli.mjs restore-db --dir ./old-set --db-url "$LOCAL_DRILL_DB" \
  --dbdev-from ./package-set --dbdev-version 0.0.5
node scripts/backup/cli.mjs check-restore --dir ./old-set --db-url "$LOCAL_DRILL_DB"
```

ئەم فەرمانانە بۆ بنکەدراوەیەکی بەتاڵی ناوخۆیین. لە کۆپیی نوێ تەنها پێکهاتەکە دەهێنرێت. داتا و ڕێکخستنی خشتەکان هی پاشەکەوتی کۆنن. `schema.planned.sql` لە هەمان بوخچەی تایبەت دروست دەبێت و فایلە ڕەسەنەکان وەک خۆیان دەمێننەوە. بۆ گەڕاندنەوەی فایلەکان لە هەنگاوی A.4 ناسنامەی پاشەکەوتی فایلەکانی هەمان کات بەکاربهێنە. هیچ فایلی دابەزێنراو یان کرایەوە مەخەرە GitHub.

### B. چەند ڕیزێک بە هەڵە سڕاونەتەوە
بە هەنگاوی A ـی 1 تا 3، backup ـی پێش هەڵەکە بخەرە project ـێکی کاتی (یان Supabase ـی ناوخۆیی: `scripts/backup/local-supabase.sh start ./drill`)، ڕیزە پێویستەکان بدۆزەرەوە و تەنها ئەوانە بە SQL بگوازەرەوە بۆ production. پێش گواستنەوە لە production backup ـێکی تازە بکە (Run workflow).

### C. فایلێکی Storage سڕاوەتەوە
`restore-storage` تەنها فایلێک دادەنێتەوە کە Storage خۆی گوتبێتی **ون**ە، و هەرگیز فایلێکی هەبوو ناگۆڕێت، بۆیە بۆ production ـیش بەکاردێت. ئەگەر Storage نەیتوانی وەڵام بداتەوە (بۆ نموونە لە کاتی کێشەیەکی Storage ـدا)، ئەو فایلە دەست لێنەدراو دەمێنێتەوە و وەک failed ڕادەگەیەنرێت؛ دواتر دووبارەی بکەرەوە. لێرە `--after-db-restore` بەکارمەهێنە:
```bash
RESTORE_SUPABASE_KEY=<service key> node scripts/backup/cli.mjs restore-storage --set <stamp-ی-پێش-سڕینەوە> \
  --to-url https://ahslifnthiwfkmaswjno.supabase.co --confirm-target ahslifnthiwfkmaswjno \
  --bucket customer-request-photos --prefix GC-225/        # پێشتر بەبێ --apply
```

### D. کردنەوە بە دەست، بەبێ ئەم ئامرازانە
فایلە نوێکان و لیستی ناو و ڕێڕەوەکانیان بە GnuPG شفرە دەکرێن. لە کۆمپیوتەرێکی پارێزراودا تەنها فایلی پێویست دابگرە. دەرئەنجامی کردنەوە لە بوخچەیەکی تایبەت هەڵبگرە. وشەی نهێنی لە داواکاریی GnuPG بنووسە.

```bash
umask 077
gpg --output data.sql --decrypt data.sql.gpg
gpg --output storage-list.json --decrypt 20261214T002300Z.json.gpg
```

لە لیستی کراوەدا بۆ هەر فایلێک `bucket` و `path` و `blob` هەیە. `blob` شوێنی فایلی شفرەکراوە لە R2. بەرواری ناوی فایلەکە لە نموونەکەدا بە بەرواری کۆپیی پێویست بگۆڕە. ئامرازی نوێ هەردوو جۆری لیستەکەی پێشوو و نوێ دەخوێنێتەوە. ئەگەر لیستی شفرەکراو کێشەی هەبێت، پشکنین و گەڕاندنەوە دەوەستن و لیستی کۆنی هەمان کات بەکارناهێنن. کۆپییە پێشووەکان بە هەمان شێوە دەهێڵرێنەوە.

## شێوەی ڕیزکردن لە R2

```
db/YYYY/MM/DD/<stamp>/{roles,schema,data,extras,outbound}.sql.gpg, SHA256SUMS, manifest.json
storage/blobs/sha256/<ab>/<sha256>.gpg        هەر ناوەڕۆکێک تەنها یەک جار
storage/manifests/YYYY/MM/DD/<stamp>.json.gpg لیستی شفرەکراوی فایلەکان
storage/manifests/YYYY/MM/DD/<stamp>.json     لیستی کۆن، تەنها بۆ خوێندنەوە
status/runs/YYYY/MM/DD/<stamp>-ok|failed.json
```
`<stamp>` کاتی UTC ـە، بۆ نموونە `20261214T002300Z`. لیستی داتابەیس و لیستی فایلەکان لە کۆتایی هەر قۆناغێکدا دەنووسرێن. تەنها دوای پشکنینی تەواوی و تاقیکردنەوەی گەڕاندنەوە دەتوانیت پشت بە کۆپییەکە ببەستیت.

## تێچوون و ئاسایش

- قەبارەی ئێستا (نزیکەی 35 MB database و 45 MB فایل) زۆر لە خوار سنووری بێبەرامبەری R2 ـەوەیە (10 GB، و بەبێ تێچووی egress).
- token ـی R2 تەنها بۆ ئەم bucket ـەیە. بۆ گۆڕینی: token ـی نوێ دروست بکە، secret ـەکان نوێ بکەرەوە، run ـێک تاقی بکەرەوە، دواتر کۆنەکە Revoke بکە.
- `BACKUP_PASSPHRASE` هەرگیز مەگۆڕە، مەگەر کۆنەکە بپارێزیت: backup ـە کۆنەکان تەنها بە passphrase ـی کۆن دەکرێنەوە.

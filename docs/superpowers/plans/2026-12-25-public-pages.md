# Public Pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eighteen public pages (six topics, three languages) that answer how long, where and how, written by the build from one set of facts.

**Architecture:** `scripts/public-pages/` holds the facts, the words and the renderer. `scripts/cloudflare-build.mjs` writes the pages and the site map into `public/`; the six hand-written directories and `sitemap.xml` go away. The middleware serves the new addresses.

**Tech Stack:** Node (no dependencies), plain HTML and CSS, Playwright for the browser checks.

**Spec:** [docs/superpowers/specs/2026-12-25-public-pages-design.md](../specs/2026-12-25-public-pages-design.md)

## Global Constraints

- The six addresses `/services/`, `/dubai-to-iraq/`, `/china-to-erbil/`, `/usa-to-erbil/`, `/tracking/`, `/pricing/` stay Sorani; Arabic under `/ar/`, English under `/en/`.
- Days: Dubai land 6–10, Dubai air 3–5, China air 7–10, China sea 60, USA air 10–15. Always "about", counted from departure.
- No prices, no emojis, no pictures, no inline script; English digits; never "تڕێلە", "گومرگ", "سنوور" or "کارگۆ".
- Links and buttons at least 44 px high; no sideways scrolling from 320 px up; readable by day and by night.

## Review Focus

- A phone number, map or hour that differs between the front page and the public pages: a test compares both with the facts.
- Sorani words left on an Arabic page, or Arabic script on an English one.
- A visitor whose browser refuses storage: sign-in still opens.
- JavaScript switched off or not loaded yet: every fact and link is there.
- An address typed without the last slash, or only `/ar`.

---

### Task 1: Facts, words and pages

**Files:** Create `scripts/public-pages/facts.mjs`, `text.mjs`, `render.mjs`; modify `scripts/cloudflare-build.mjs`, `functions/_middleware.js`; delete the six page directories and `sitemap.xml`; test `tests/public-pages.behavior.mjs`, `tests/public-release-smoke.mjs`.

**Interfaces:** `LANGS`, `PAGES`, `pageUrl(lang, page)`, `renderPage(lang, page)`, `publicFiles()` returning a `Map` of published path to content, `sitemap.xml` included.

- [x] Tests: eighteen pages with their own title, description, canonical and language links; the days of every route in every language; no price, no unconfirmed address, no forbidden word, no other language; the middleware serves every page and sends `/ar` and `/en` to the overview; the site map lists each address once.
- [x] See them fail, write the three files, connect the build and the middleware, see them pass.
- [x] Commit.

### Task 2: The look

**Files:** Rewrite `app/public-pages.css`; create `app/public-pages.js`; test `tests/public-pages.browser.mjs`; modify `tests/public-readability.browser.mjs`, `tests/site-languages.browser.mjs`, `scripts/test-warehouse-release.sh`.

- [x] Tests, in both browser engines: every page in every language at 320, 390 and 1280 px, by day and by night; the days on a phone's first screen; the language links; sign-in in the language of the page, also without storage; everything readable without JavaScript.
- [x] See them fail, write the styles and the script, see them pass.
- [x] Commit.

### Task 3: The front page

**Files:** Modify `index.html`, `app/portal-polish-20261216.css`, `app/messages-portal.js`; test `tests/public-pages.behavior.mjs`, `tests/site-languages.browser.mjs`.

- [x] Tests: the links are visible in every language and lead to its pages; the days, phones, maps and hours equal the facts; the "not available" note is gone; the About part reads completely in three languages.
- [x] See them fail, change the page, see them pass.
- [x] Commit.

### Task 4: Checks

- [ ] `npm test`, contracts, validate-production, every browser suite of the public and sign-in pages in Chromium and WebKit; together with #288 and #290 in one tree.
- [ ] Pictures for the owner, draft pull request, the owner's yes.

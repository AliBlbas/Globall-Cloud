import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const packageRoot = process.env.PLAYWRIGHT_PACKAGE
if (!packageRoot) throw new Error('PLAYWRIGHT_PACKAGE is required')
const { chromium } = await import(pathToFileURL(path.resolve(packageRoot,'index.mjs')).href)
const [polish, deck] = await Promise.all([
  fs.readFile(new URL('../../gc-staff-console-polish-20261216.css',import.meta.url),'utf8'),
  fs.readFile(new URL('../../gc-staff-command-deck-20261023.css',import.meta.url),'utf8'),
])
const browser = await chromium.launch({
  ...(process.env.GC_CHROMIUM_EXECUTABLE ? {executablePath:process.env.GC_CHROMIUM_EXECUTABLE} : {}),
  args:['--no-sandbox','--disable-dev-shm-usage'],
})
try {
  for (const width of [320,375,390,430,680,1024]) {
    const page = await browser.newPage({viewport:{width,height:844},isMobile:width<681,hasTouch:width<681})
    // Match the production order: the enhancement loader adds command-deck after polish.
    await page.setContent(`<!doctype html><html dir="rtl" lang="ckb"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${polish}</style><style>${deck}</style></head>
      <body class="gc-staff-os-shell"><div id="app"><main class="gc-main"><header class="topbar"><div class="top-title"><strong>داشبۆرد</strong></div></header><div id="view"><div class="tower-hero"><div><h1>کۆنترۆڵی ناوەندی کارەکان</h1><p>دۆخی بارەکان و ئاگادارییە گرنگەکان.</p><div class="tower-hero-meta"><span>داتای ئەم بارکردنەوەیە</span><span>بارە چالاکەکان · 12</span></div></div></div><section class="card tower-exception-card gc-dashboard-priority"><div class="tower-exceptions">
      <button class="tower-exception red" data-jump="customers"><span class="tower-exception-mark"></span><span><b>پەیوەستکردنی هەژماری کڕیار</b><small>813 کڕیاری چالاک هەژماری چوونەژوورەوەیان پەیوەست نییە</small></span><span class="tower-arrow">←</span></button>
      </div></section></div></main></div></body></html>`)
    if (width <= 680) {
      const topbar = page.locator('.topbar')
      const before = await topbar.evaluate(el => parseFloat(getComputedStyle(el).paddingBlockStart))
      await page.evaluate(() => document.documentElement.style.setProperty('--gc-staff-top-inset','47px'))
      const after = await topbar.evaluate(el => parseFloat(getComputedStyle(el).paddingBlockStart))
      assert.equal(after - before, 47, 'mobile header must reserve the reported safe-area inset')
      assert.equal(await page.locator('.tower-hero').evaluate(el => getComputedStyle(el).paddingBlockStart), '15px')
      assert.equal(await page.locator('.tower-exception').evaluate(el => getComputedStyle(el).borderInlineStartWidth), '3px')
    }
    const row = page.locator('.tower-exception')
    const stats = await row.evaluate(el => ({
      row: el.getBoundingClientRect().width,
      height: el.getBoundingClientRect().height,
      text: el.children[1].getBoundingClientRect().width,
      arrow: el.children[2].getBoundingClientRect().width,
      mark: getComputedStyle(el.children[0]).display,
    }))
    assert(stats.text >= stats.row * 0.65, `${width}px: width of text column is ${stats.text} of ${stats.row}`)
    assert(stats.height < 160 && stats.arrow > 0, `${width}px: the row is ${stats.height}px tall or hides its arrow`)
    assert.equal(stats.mark === 'none', width <= 680)
    await page.evaluate(() => document.querySelector('.tower-exception').addEventListener('click',e=>{ document.documentElement.dataset.checked=e.currentTarget.dataset.jump }))
    await row.click()
    assert.equal(await page.locator('html').getAttribute('data-checked'),'customers')
    console.log(`PASS ${width}px: readable ${Math.round(stats.text)}px text column, ${Math.round(stats.height)}px row, clickable`)
    await page.close()
  }
} finally { await browser.close() }

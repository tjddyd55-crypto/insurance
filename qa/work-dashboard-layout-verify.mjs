/**
 * Layout smoke: 모바일 루트 클래스·그리드 열 수 (playwright-core).
 * 실행: PREVIEW_URL=http://127.0.0.1:4173 node qa/work-dashboard-layout-verify.mjs
 */
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '/workspace/t984-vehicle-attach/pw/node_modules/playwright-core/index.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const cssPath = join(repoRoot, 'src/features/dashboard/work-dashboard/work-dashboard.css')
const css = readFileSync(cssPath, 'utf8')

function parseGridColumns(rulePrefix) {
  const re = new RegExp(
    `${rulePrefix.replace(/\./g, '\\.')}[^{]*\\{[^}]*grid-template-columns:\\s*([^;]+);`,
    'm',
  )
  const m = css.match(re)
  return m ? m[1].trim() : null
}

const mobileStatusCols = parseGridColumns('.work-dashboard-page--mobile .work-dashboard__status-grid')
const pcStatusCols = parseGridColumns('.work-dashboard-page--pc .work-dashboard__status-grid')

if (!mobileStatusCols?.includes('repeat(2')) {
  throw new Error(`expected mobile 2-col status grid in CSS, got: ${mobileStatusCols}`)
}
if (!pcStatusCols?.includes('repeat(4')) {
  throw new Error(`expected PC 4-col status grid in CSS, got: ${pcStatusCols}`)
}

/** @type {import('playwright-core').Browser} */
let browser

async function assertMobileMarkup(page) {
  await page.setContent(
    `<!doctype html><html><head><link rel="stylesheet" href="work-dashboard.css"></head>
    <body class="mobile-root">
    <main class="page dashboard-page work-dashboard-page work-dashboard-page--mobile">
      <div class="work-dashboard work-dashboard--mobile">
        <section class="work-dashboard__status-grid"><div class="work-dashboard__card">a</div><div class="work-dashboard__card">b</div></section>
        <div class="work-dashboard__panels"><section class="work-dashboard__panel">p</section></div>
      </div>
      <section class="dashboard-mobile-menu">menu</section>
    </main></body></html>`,
    { waitUntil: 'domcontentloaded' },
  )
  await page.addStyleTag({ content: css })
  const statusGrid = page.locator('.work-dashboard__status-grid')
  const cols = await statusGrid.evaluate((el) => getComputedStyle(el).gridTemplateColumns)
  const columnCount = cols.split(' ').filter((p) => p && p !== '0px').length
  if (columnCount !== 2) {
    throw new Error(`mobile status grid expected 2 tracks, got ${columnCount} (${cols})`)
  }
  const menuVisible = await page.locator('.dashboard-mobile-menu').isVisible()
  if (!menuVisible) {
    throw new Error('dashboard-mobile-menu should be visible on mobile page')
  }
}

async function assertPcMarkup(page) {
  await page.setContent(
    `<!doctype html><html><head></head><body class="pc-root">
    <main class="work-dashboard-page work-dashboard-page--pc">
      <div class="work-dashboard work-dashboard--pc">
        <section class="work-dashboard__status-grid"><div class="work-dashboard__card">a</div></section>
        <section class="work-dashboard__block"><h2 class="work-dashboard__block-title">빠른 업무</h2><div class="work-dashboard__quick-grid"><a class="work-dashboard__quick-btn">x</a></div></section>
      </div>
    </main></body></html>`,
  )
  await page.addStyleTag({ content: css })
  const titleBox = await page.locator('.work-dashboard__block-title').boundingBox()
  const gridBox = await page.locator('.work-dashboard__quick-grid').boundingBox()
  if (!titleBox || !gridBox) {
    throw new Error('PC block title/quick grid not found')
  }
  const gap = gridBox.y - (titleBox.y + titleBox.height)
  if (gap < 8 || gap > 14) {
    throw new Error(`PC 빠른 업무 heading gap expected ~10px, got ${gap.toFixed(1)}px`)
  }
}

const viewports = [
  { label: '390x844', width: 390, height: 844 },
  { label: '360x800', width: 360, height: 800 },
  { label: '768x1024', width: 768, height: 1024 },
  { label: '1440x900', width: 1440, height: 900 },
]

async function main() {
  browser = await chromium.launch()
  for (const vp of viewports) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } })
    await assertMobileMarkup(page)
    await assertPcMarkup(page)
    await page.close()
    console.log(`[ok] ${vp.label}`)
  }
  await browser.close()
  console.log('[ok] work-dashboard layout verify')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
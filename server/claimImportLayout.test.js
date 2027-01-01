import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import chromium from '@sparticuz/chromium'
import { chromium as playwright } from 'playwright-core'

const source = path => readFile(new URL('../src/' + path, import.meta.url), 'utf8')

// Synthetic rows keep this CSS regression check independent of customer data.
test('customer claim picker keeps header visible and last action reachable', {
  skip: process.platform !== 'linux',
  timeout: 90000,
}, async () => {
  const markup = await source('features/insurance-claim/components/ClaimCustomerAppImportModal.tsx')
  for (const name of ['claim-import-panel', 'claim-import-heading', 'claim-app-import-modal__list']) {
    assert.ok(markup.includes(name))
  }
  const css = await Promise.all([
    'styles/tokens.css', 'features/insurance-claim/insurance-claim-form.css',
    'styles/pc-ui-overhaul.css', 'features/insurance-claim/claim-customer-import.css',
  ].map(source))
  const browser = await playwright.launch({ args: chromium.args, executablePath: await chromium.executablePath() })
  try {
    const page = await browser.newPage()
    await page.setContent(`<style>
      * {box-sizing:border-box}
      .overlay {display:flex;align-items:center;justify-content:center;position:fixed;inset:0;padding:16px}
      .panel {width:90%;max-width:448px;padding:16px}
      button {min-height:36px}
      ${css.join('\n')}
    </style><div class="overlay"><div class="panel customer-ui-modal-panel claim-import-panel">
      <div class="claim-app-import-modal">
        <div class="claim-import-heading"><h2>고객 청구 불러오기</h2><button>닫기</button></div>
        <ul class="claim-app-import-modal__list"></ul>
      </div>
    </div></div>`)
    for (const count of [1, 22, 100]) {
      await page.locator('ul').evaluate((list, size) => {
        list.innerHTML = Array.from({ length: size }, (_, i) =>
          '<li class="claim-app-import-modal__item"><div><strong>' +
          (i === 3 ? '긴제목'.repeat(48) : '청구 접수') +
          '</strong><span class="claim-app-import-modal__meta">접수일 2027-01-01 · 파일 2개</span></div>' +
          '<button>불러오기 및 보험회사 선택</button></li>').join('')
      }, count)
      for (const [width, height] of [[320,540],[390,844],[1024,600],[1280,720],[1366,768],[1427,939],[1920,1080]]) {
        await page.setViewportSize({ width, height })
        const reachable = await page.evaluate(() => {
          const rect = selector => document.querySelector(selector).getBoundingClientRect()
          const list = document.querySelector('ul')
          list.scrollTop = 0
          const top = rect('.claim-import-heading button').top
          const first = rect('li:first-child button')
          list.scrollTop = list.scrollHeight
          const last = rect('li:last-child button')
          return top > 0 && top === rect('.claim-import-heading button').top &&
            first.top >= rect('ul').top - 1 && first.bottom <= rect('ul').bottom + 1 &&
            last.bottom <= rect('ul').bottom + 1 && last.top >= rect('ul').top - 1 &&
            rect('.panel').bottom < innerHeight && list.scrollWidth <= list.clientWidth
        })
        assert.ok(reachable, count + ' claims at ' + width)
      }
    }
  } finally {
    await browser.close()
  }
})

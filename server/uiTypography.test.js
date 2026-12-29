import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import headless from '@sparticuz/chromium'

test('ONE FC shared controls use embedded Korean faces without shifting on focus', {timeout: 90000, skip: process.platform !== 'linux' && !process.env.CHROME_PATH ? 'Set CHROME_PATH to run browser QA' : false}, async () => {
  const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8')
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || (process.platform === 'linux' ? await headless.executablePath() : chromium.executablePath()),
    args: headless.args,
  })
  try {
    const page = await browser.newPage()
    const styles = await Promise.all(['styles/tokens.css','styles/typography.css','index.css','mobile-ui-foundation.css'].map(file => read('src/' + file)))
    await page.route('**/*', route => {
      const path = new URL(route.request().url()).pathname
      if (/^\/fonts\/pretendard\/Pretendard-(Regular|Medium|SemiBold|Bold)\.woff2$/.test(path))
        return route.fulfill({path: 'public' + path, contentType: 'font/woff2'})
      if (path !== '/') return route.abort()
      return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><style>*{box-sizing:border-box}'+styles.join('\\n').replace(/@import[^;]+;/g,'')+'</style><body><label class="field__label">연락처</label><input class="field__control" value="010-0000-1234"><button class="button"><span>저장</span></button></body>'})
    })
    await page.goto('https://onefc.invalid/')
    for (const width of [320,360,375,390,412,430,768,1024,1280,1366,1440,1920]) {
      await page.setViewportSize({width,height:850})
      await page.evaluate(async () => {
        for(const weight of [400,500,600,700]){
          const loaded = await document.fonts.load(weight+' 16px Pretendard','보험금 청구')
          if (!loaded.length) throw Error('Missing weight '+weight)
        }
      })
      const metrics = await page.evaluate(() => {
        const btn=document.querySelector('button'), label=btn.firstElementChild, input=document.querySelector('input')
        const rect=btn.getBoundingClientRect(), text=label.getBoundingClientRect()
        input.blur()
        const inset=()=>parseFloat(getComputedStyle(input).paddingLeft)+parseFloat(getComputedStyle(input).borderLeftWidth)
        const before=inset()
        input.focus()
        return [Math.abs(rect.left+rect.width/2-text.left-text.width/2)<1,Math.abs(rect.top+rect.height/2-text.top-text.height/2)<1,
          before>=12 && before===inset(),input.scrollWidth<=input.clientWidth,
          getComputedStyle(btn).fontFamily.includes('Pretendard'),getComputedStyle(input).fontWeight==='500']
      })
      assert.deepEqual(metrics,[true,true,true,true,true,true],String(width))
    }
  } finally { await browser.close() }
})

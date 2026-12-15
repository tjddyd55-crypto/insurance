#!/usr/bin/env node
/**
 * 로컬 HTML 썸네일·격리 스모크 (stage C).
 * 사용: MATERIAL_SHARE_CHROMIUM_PATH=/usr/bin/google-chrome node server/material-share/scripts/verifyHtmlThumbLocal.mjs
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { renderMaterialShareHtmlThumbJpeg } from '../materialShareHtmlThumbRenderer.js'

const FIXTURE_DIR = process.env.MATERIAL_SHARE_FIXTURE_DIR
  ? path.resolve(process.env.MATERIAL_SHARE_FIXTURE_DIR)
  : '/workspace/t1008-share/fixtures/responsive-ko'
const OUT_DIR = process.env.MATERIAL_SHARE_VERIFY_DIR
  ? path.resolve(process.env.MATERIAL_SHARE_VERIFY_DIR)
  : '/workspace/t1008-share/verify'

async function main() {
  const koFiles = await import('node:fs/promises').then((fs) => fs.readdir(FIXTURE_DIR))
  const htmlFile = koFiles.find((n) => n.endsWith('.html') && !n.includes('script-tracker'))
  if (!htmlFile) {
    console.error('No HTML fixture in', FIXTURE_DIR)
    process.exit(1)
  }
  const html = await readFile(path.join(FIXTURE_DIR, htmlFile), 'utf8')
  const jpeg = await renderMaterialShareHtmlThumbJpeg(html)
  await mkdir(OUT_DIR, { recursive: true })
  const outPath = path.join(OUT_DIR, 'thumb-html-local.jpg')
  await writeFile(outPath, jpeg)
  console.log('Wrote', outPath, jpeg.length, 'bytes')

  const attack = await readFile(path.join(FIXTURE_DIR, 'script-tracker.html'), 'utf8').catch(() => '')
  if (attack) {
    const { chromium } = await import('playwright-core')
    const { resolveMaterialShareChromiumPath, buildMaterialShareHtmlThumbBrowserLaunchOptions, buildMaterialShareHtmlThumbContextOptions } = await import('../materialShareHtmlThumbRenderer.js')
    const executablePath = resolveMaterialShareChromiumPath()
    let requests = 0
    const browser = await chromium.launch({
      executablePath,
      ...buildMaterialShareHtmlThumbBrowserLaunchOptions(),
    })
    const context = await browser.newContext(buildMaterialShareHtmlThumbContextOptions())
    context.on('request', (req) => {
      const url = req.url()
      if (url !== 'about:blank' && !url.startsWith('data:')) requests += 1
    })
    await context.route('**/*', async (route) => {
      const url = route.request().url()
      if (url === 'about:blank' || url.startsWith('data:')) {
        await route.continue()
        return
      }
      await route.abort()
    })
    const page = await context.newPage()
    const { sanitizeMaterialShareHtml } = await import('../materialShareHtmlSanitizer.js')
    await page.setContent(sanitizeMaterialShareHtml(attack), { waitUntil: 'load' })
    const ranScript = await page.evaluate(() => Boolean(globalThis.__trackerHit))
    await browser.close()
    console.log('Attack fixture network requests (non data/about):', requests)
    console.log('Attack fixture script executed:', ranScript)
    if (requests > 0 || ranScript) process.exit(2)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
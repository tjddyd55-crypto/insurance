#!/usr/bin/env node
/**
 * 로컬 HTML 썸네일·격리 스모크 (stage D).
 * 시스템 Chrome: thumb-html-local2.jpg
 * @sparticuz/chromium 전용: thumb-html-sparticuz.jpg (MATERIAL_SHARE_FORCE_SPARTICUZ=1)
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { assertMaterialShareThumbJpegNotBlank } from '../materialShareThumbImageAssert.js'
import { MATERIAL_SHARE_THUMB_WIDTH } from '../materialShareThumbs.js'
import {
  buildMaterialShareHtmlThumbBrowserLaunchOptions,
  buildMaterialShareHtmlThumbContextOptions,
  renderMaterialShareHtmlThumbJpeg,
  resolveMaterialShareChromiumLaunch,
  resolveMaterialShareChromiumPath,
} from '../materialShareHtmlThumbRenderer.js'
import { sanitizeMaterialShareHtml } from '../materialShareHtmlSanitizer.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const FIXTURE_DIR = process.env.MATERIAL_SHARE_FIXTURE_DIR
  ? path.resolve(process.env.MATERIAL_SHARE_FIXTURE_DIR)
  : '/workspace/t1008-share/fixtures/responsive-ko'
const OUT_DIR = process.env.MATERIAL_SHARE_VERIFY_DIR
  ? path.resolve(process.env.MATERIAL_SHARE_VERIFY_DIR)
  : '/workspace/t1008-share/verify'

async function renderWithOptionalSparticuz(html, { forceSparticuz }) {
  if (!forceSparticuz) {
    return renderMaterialShareHtmlThumbJpeg(html)
  }
  const prev = process.env.MATERIAL_SHARE_CHROMIUM_PATH
  delete process.env.MATERIAL_SHARE_CHROMIUM_PATH
  const { chromium } = await import('playwright-core')
  const sparticuz = await import('@sparticuz/chromium')
  const chromiumPkg = sparticuz.default ?? sparticuz
  const executablePath = await chromiumPkg.executablePath()
  const hardened = buildMaterialShareHtmlThumbBrowserLaunchOptions()
  const launchArgs = [...new Set([...(chromiumPkg.args ?? []), ...hardened.args])]
  const sanitized = sanitizeMaterialShareHtml(String(html ?? ''))
  const doc = /<!DOCTYPE\s+html|<html[\s>]/i.test(sanitized)
    ? sanitized
    : `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${sanitized}</body></html>`
  let browser
  try {
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: launchArgs,
      acceptDownloads: false,
    })
    const context = await browser.newContext(buildMaterialShareHtmlThumbContextOptions())
    await context.route('**/*', async (route) => {
      const url = route.request().url()
      if (url === 'about:blank' || url.startsWith('data:')) {
        await route.continue()
        return
      }
      await route.abort()
    })
    const page = await context.newPage()
    await page.setContent(doc, { waitUntil: 'load' })
    const shot = await page.screenshot({
      type: 'jpeg',
      quality: 82,
      clip: { x: 0, y: 0, width: 1280, height: 800 },
    })
    const sharp = (await import('sharp')).default
    return sharp(shot)
      .resize({ width: MATERIAL_SHARE_THUMB_WIDTH, withoutEnlargement: true, fit: 'inside' })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer()
  } finally {
    if (browser) await browser.close().catch(() => {})
    if (prev !== undefined) process.env.MATERIAL_SHARE_CHROMIUM_PATH = prev
    else delete process.env.MATERIAL_SHARE_CHROMIUM_PATH
  }
}

async function main() {
  const koFiles = await import('node:fs/promises').then((fs) => fs.readdir(FIXTURE_DIR))
  const htmlCandidates = koFiles.filter((n) => n.endsWith('.html') && !n.includes('script-tracker'))
  const htmlFile =
    htmlCandidates.find((n) => /v2\.html$/i.test(n)) ??
    htmlCandidates.sort((a, b) => b.length - a.length)[0]
  if (!htmlFile) {
    console.error('No HTML fixture in', FIXTURE_DIR)
    process.exit(1)
  }
  const html = await readFile(path.join(FIXTURE_DIR, htmlFile), 'utf8')
  await mkdir(OUT_DIR, { recursive: true })

  const launch = await resolveMaterialShareChromiumLaunch()
  if (!launch && !resolveMaterialShareChromiumPath()) {
    console.error('No Chromium — set MATERIAL_SHARE_CHROMIUM_PATH or install @sparticuz/chromium')
    process.exit(1)
  }

  const jpeg = await renderMaterialShareHtmlThumbJpeg(html)
  await assertMaterialShareThumbJpegNotBlank(jpeg)
  const outPath = path.join(OUT_DIR, 'thumb-html-local2.jpg')
  await writeFile(outPath, jpeg)
  console.log('Wrote', outPath, jpeg.length, 'bytes')

  try {
    const sparticuzJpeg = await renderWithOptionalSparticuz(html, { forceSparticuz: true })
    await assertMaterialShareThumbJpegNotBlank(sparticuzJpeg)
    const spPath = path.join(OUT_DIR, 'thumb-html-sparticuz.jpg')
    await writeFile(spPath, sparticuzJpeg)
    console.log('Wrote', spPath, sparticuzJpeg.length, 'bytes')
  } catch (err) {
    console.warn('@sparticuz/chromium render skipped:', err?.message ?? err)
  }

  const attack = await readFile(path.join(FIXTURE_DIR, 'script-tracker.html'), 'utf8').catch(() => '')
  if (attack) {
    const { chromium } = await import('playwright-core')
    const resolved = await resolveMaterialShareChromiumLaunch()
    if (!resolved) {
      console.warn('script-tracker check skipped: no chromium')
      return
    }
    let requests = 0
    const browser = await chromium.launch({
      executablePath: resolved.executablePath,
      headless: true,
      args: resolved.launchArgs,
      acceptDownloads: false,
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
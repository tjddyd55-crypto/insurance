import fs from 'node:fs'

import sharp from 'sharp'

import { sanitizeMaterialShareHtml } from './materialShareHtmlSanitizer.js'
import { MATERIAL_SHARE_THUMB_WIDTH } from './materialShareThumbs.js'

const THUMB_VIEWPORT = { width: 1280, height: 800 }
const HTML_THUMB_TIMEOUT_MS = 30_000
const JPEG_QUALITY = 82

const CHROMIUM_MISSING_MSG = '썸네일 렌더러가 설치되어 있지 않습니다.'

/**
 * @param {{ uid?: number, gid?: number }} [opts]
 */
export function buildMaterialShareHtmlThumbBrowserLaunchOptions(opts = {}) {
  const uid = opts.uid ?? (typeof process.getuid === 'function' ? process.getuid() : 1000)
  const args = ['--disable-gpu', '--disable-dev-shm-usage', '--disable-extensions', '--no-first-run']
  if (uid === 0) {
    args.unshift('--no-sandbox')
  }
  return {
    headless: true,
    args,
    acceptDownloads: false,
  }
}

/**
 * @param {import('playwright-core').BrowserContext} context
 */
export function buildMaterialShareHtmlThumbContextOptions() {
  return {
    javaScriptEnabled: false,
    acceptDownloads: false,
    serviceWorkers: 'block',
    viewport: { ...THUMB_VIEWPORT, deviceScaleFactor: 1 },
  }
}

/**
 * @returns {string | null}
 */
export function resolveMaterialShareChromiumPath() {
  const fromEnv = String(process.env.MATERIAL_SHARE_CHROMIUM_PATH ?? '').trim()
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv
  for (const candidate of [
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
  ]) {
    if (fs.existsSync(candidate)) return candidate
  }
  return null
}

/**
 * @param {string} rawHtml
 * @returns {Promise<Buffer>}
 */
export async function renderMaterialShareHtmlThumbJpeg(rawHtml) {
  const executablePath = resolveMaterialShareChromiumPath()
  if (!executablePath) {
    throw Object.assign(new Error(CHROMIUM_MISSING_MSG), { code: 'CHROMIUM_MISSING' })
  }

  const { chromium } = await import('playwright-core')
  const sanitized = sanitizeMaterialShareHtml(String(rawHtml ?? ''))
  const html = /<!DOCTYPE\s+html|<html[\s>]/i.test(sanitized)
    ? sanitized
    : `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${sanitized}</body></html>`

  let browser
  try {
    browser = await chromium.launch({
      executablePath,
      ...buildMaterialShareHtmlThumbBrowserLaunchOptions(),
      timeout: HTML_THUMB_TIMEOUT_MS,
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
  try {
      await page.setContent(html, { waitUntil: 'load', timeout: HTML_THUMB_TIMEOUT_MS })
      const shot = await page.screenshot({
        type: 'jpeg',
        quality: JPEG_QUALITY,
        clip: { x: 0, y: 0, width: THUMB_VIEWPORT.width, height: THUMB_VIEWPORT.height },
        timeout: HTML_THUMB_TIMEOUT_MS,
      })
      return sharp(shot)
        .resize({ width: MATERIAL_SHARE_THUMB_WIDTH, withoutEnlargement: true, fit: 'inside' })
        .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
        .toBuffer()
    } finally {
      await context.close().catch(() => {})
    }
  } finally {
    if (browser) await browser.close().catch(() => {})
  }
}

export { CHROMIUM_MISSING_MSG }
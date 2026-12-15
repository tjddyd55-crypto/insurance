/**
 * Playwright E2E — 통합 업무 대시보드 (/dashboard)
 * 실행: BASE_URL, INSURANCE_GA_QA_BOOTSTRAP_PASSWORD 등 env (DEV QA 계정, 하드코딩 금지)
 * 스크린샷: /workspace/t1017-dash/shots/
 */
// @ts-check
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

const BASE_URL = (process.env.BASE_URL ?? process.env.DEV_API_BASE ?? '').replace(/\/$/, '')
const SHOTS_DIR = process.env.WORK_DASHBOARD_SHOTS_DIR ?? '/workspace/t1017-dash/shots'

const CARD_NAV = [
  { label: '오늘 할 일', pathContains: '/todos' },
  { label: '신규 청구 요청', pathContains: '/claim-requests' },
  { label: '전체 고객', pathContains: '/customers' },
]

async function loadPlaywright() {
  try {
    return await import('@playwright/test')
  } catch {
    console.warn('[work-dashboard.spec] @playwright/test not installed — skip')
    return null
  }
}

async function login(page) {
  const password = process.env.INSURANCE_GA_QA_BOOTSTRAP_PASSWORD ?? process.env.QA_PASSWORD
  const username = process.env.QA_USERNAME ?? 'qa_ai_user'
  if (!password || !BASE_URL) {
    throw new Error('BASE_URL and QA password env required')
  }
  await page.goto(`${BASE_URL}/login`)
  await page.fill('input[name="username"], input[type="text"]', username)
  await page.fill('input[name="password"], input[type="password"]', password)
  await page.click('button[type="submit"]')
  await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 60_000 })
}

async function assertDashboardSections(page) {
  const titles = [
    '오늘의 보험 업무',
    '빠른 업무',
    '고객 현황',
    '오늘의 일정',
    '오늘의 할 일',
    '보험금 청구',
    '고객 관리 알림',
    '최신 원수사 소식지',
    'GA·지점 공지',
    '고객앱·문자',
    '최근 고객 상담',
  ]
  for (const title of titles) {
    await page.getByRole('heading', { name: title }).first().waitFor({ state: 'visible', timeout: 30_000 })
  }
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth)
  const clientWidth = await page.evaluate(() => document.documentElement.clientWidth)
  if (scrollWidth > clientWidth + 2) {
    throw new Error(`horizontal scroll detected: ${scrollWidth} > ${clientWidth}`)
  }
}

export default async function run() {
  const pw = await loadPlaywright()
  if (!pw) {
    return
  }
  const { chromium } = pw
  await mkdir(SHOTS_DIR, { recursive: true })

  for (const viewport of [
    { name: 'pc-1440', width: 1440, height: 900 },
    { name: 'mo-390', width: 390, height: 844 },
  ]) {
    const browser = await chromium.launch()
    const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height } })
    await login(page)
    await page.goto(`${BASE_URL}/dashboard`)
    await assertDashboardSections(page)
    await page.screenshot({ path: join(SHOTS_DIR, `dashboard-${viewport.name}.png`), fullPage: true })
    for (const card of CARD_NAV) {
      await page.goto(`${BASE_URL}/dashboard`)
      const link = page.locator(`a[aria-label*="${card.label}"], a:has-text("${card.label}")`).first()
      if (await link.count()) {
        await link.click()
        await page.waitForURL((url) => url.pathname.includes(card.pathContains), { timeout: 30_000 })
      }
    }
    await browser.close()
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
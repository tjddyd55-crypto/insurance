/**
 * DEV Playwright 초안 — 독립 월·연 요금제 UI (체크아웃 견적 표시까지, Toss 승인 없음)
 *
 * Usage:
 *   E2E_BASE_URL=https://insurance-dev.up.railway.app \
 *   E2E_SUPER_ADMIN_USER=... E2E_SUPER_ADMIN_PASSWORD=... \
 *   E2E_BILLING_USER=... E2E_BILLING_PASSWORD=... \
 *   node scripts/e2e/independent-billing-plans-dev.mjs
 */
import { chromium, devices } from 'playwright'

const BASE = process.env.E2E_BASE_URL || 'https://insurance-dev.up.railway.app'
const SUPER_USER = process.env.E2E_SUPER_ADMIN_USER
const SUPER_PASS = process.env.E2E_SUPER_ADMIN_PASSWORD
const BILL_USER = process.env.E2E_BILLING_USER
const BILL_PASS = process.env.E2E_BILLING_PASSWORD

function assertEnv() {
  const missing = []
  if (!SUPER_USER) missing.push('E2E_SUPER_ADMIN_USER')
  if (!SUPER_PASS) missing.push('E2E_SUPER_ADMIN_PASSWORD')
  if (!BILL_USER) missing.push('E2E_BILLING_USER')
  if (!BILL_PASS) missing.push('E2E_BILLING_PASSWORD')
  if (missing.length) {
    throw new Error(`Missing env: ${missing.join(', ')}`)
  }
}

async function login(page, username, password) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  await page.locator('input[autocomplete="username"], input[name="username"]').fill(username)
  await page.locator('input[type="password"]').fill(password)
  await Promise.all([
    page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 45000 }),
    page.locator('button[type="submit"]').click(),
  ])
}

async function assertNoHorizontalScroll(page) {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement
    return doc.scrollWidth > doc.clientWidth + 1
  })
  if (overflow) {
    throw new Error('Horizontal scroll detected at 390px width')
  }
}

async function runAdminPlanSmoke(page) {
  await page.goto(`${BASE}/admin/billing/manage?tab=plans`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(800)
  const body = await page.locator('main').innerText()
  if (!body.includes('등록 요금제')) {
    throw new Error('Admin billing plans tab did not render')
  }
}

async function runGaPlanSmoke(page) {
  await page.goto(`${BASE}/admin/ga`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(600)
  const firstLink = page.locator('a[href^="/admin/ga/"]').first()
  if (await firstLink.count()) {
    await firstLink.click()
    await page.waitForTimeout(800)
    await page.getByRole('button', { name: '요금제' }).click()
    await page.waitForSelector('[data-testid="ga-monthly-plan-select"]', { timeout: 15000 })
    await page.waitForSelector('[data-testid="ga-yearly-plan-select"]', { timeout: 15000 })
  }
}

async function runCheckoutSmoke(page) {
  await page.goto(`${BASE}/billing/checkout`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('[data-testid="checkout-plan-monthly"]', { timeout: 20000 })
  const text = await page.locator('main').innerText()
  if (!text.includes('14,900') || !text.includes('178,800')) {
    throw new Error('Expected monthly/yearly prices on checkout')
  }
  if (!text.includes('14개월')) {
    throw new Error('Expected 14-month yearly usage label')
  }
}

async function main() {
  assertEnv()
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({ ...devices['iPhone 12'] })
  const page = await context.newPage()
  await page.setViewportSize({ width: 390, height: 844 })

  await login(page, SUPER_USER, SUPER_PASS)
  await runAdminPlanSmoke(page)
  await runGaPlanSmoke(page)

  await login(page, BILL_USER, BILL_PASS)
  await runCheckoutSmoke(page)
  await assertNoHorizontalScroll(page)

  await browser.close()
  console.log('independent-billing-plans-dev: ok')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
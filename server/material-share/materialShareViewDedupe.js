const BOT_UA =
  /kakaotalk-scrap|facebookexternalhit|Twitterbot|Slackbot|LinkedInBot|Discordbot/i

const WINDOW_MS = 30 * 60 * 1000
const MAX_ENTRIES = 10_000

/** @type {Map<string, number>} */
const seen = new Map()

/**
 * @param {import('express').Request} req
 * @param {string} token
 */
export function shouldCountMaterialShareView(req, token) {
  const ua = String(req.headers['user-agent'] ?? '')
  if (BOT_UA.test(ua)) return false
  const ip =
    String(req.headers['x-forwarded-for'] ?? '')
      .split(',')[0]
      .trim() ||
    String(req.socket?.remoteAddress ?? 'unknown')
  const key = `${ip}:${token}`
  const now = Date.now()
  if (seen.size > MAX_ENTRIES) {
    for (const [k, t] of seen) {
      if (now - t > WINDOW_MS) seen.delete(k)
    }
  }
  const prev = seen.get(key)
  if (prev != null && now - prev < WINDOW_MS) return false
  seen.set(key, now)
  return true
}

/** 테스트용 */
export function resetMaterialShareViewDedupeForTests() {
  seen.clear()
}
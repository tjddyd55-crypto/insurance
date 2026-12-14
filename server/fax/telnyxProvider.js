import { createPublicKey, verify } from 'node:crypto'
import { number } from './faxPhone.js'

export const TELNYX_API = 'https://api.telnyx.com/v2'
export const MAX_FAX_BYTES = 20 * 1024 * 1024
const SEND_TIMEOUT_MS = 30_000
const REPLAY_WINDOW_SEC = 300

/** @param {string} domestic */
export function toE164(domestic) {
  const d = number(domestic)
  if (!d) return null
  return `+82${d.slice(1)}`
}

const FAILURE_MESSAGES = {
  destination_not_allowed: '수신 국가·번호가 허용 목록에 없습니다.',
  whitelisted_destinations: '수신 국가·번호가 허용 목록에 없습니다.',
  invalid_number: '팩스번호 형식이 올바르지 않습니다.',
  invalid_destination: '팩스번호를 확인해 주세요.',
  user_busy: '수신처가 통화 중입니다.',
  no_answer: '수신 응답이 없습니다.',
  call_rejected: '수신이 거부되었습니다.',
  media_unprocessable: 'PDF를 처리할 수 없습니다.',
  insufficient_balance: '발신 계정 잔액을 확인해 주세요.',
}

/** @param {string | null | undefined} raw */
export function mapTelnyxFailureReason(raw) {
  if (!raw) return '팩스 발송에 실패했습니다.'
  const key = String(raw).toLowerCase().replace(/\s+/g, '_')
  for (const [needle, msg] of Object.entries(FAILURE_MESSAGES)) {
    if (key.includes(needle)) return msg
  }
  return '팩스 발송에 실패했습니다.'
}

/** @param {string} telnyxStatus @param {number | null} pageCount @param {number} jobPages */
export function mapTelnyxDelivery(telnyxStatus, pageCount, jobPages) {
  const s = String(telnyxStatus ?? '').toLowerCase()
  if (s === 'delivered') {
    const sent = Number.isInteger(pageCount) && pageCount >= 0 ? pageCount : jobPages
    if (sent > 0 && sent < jobPages)
      return {
        status: 'PARTIAL_SUCCESS',
        sent,
        reason: '일부 페이지만 전송되었습니다. 확인이 필요합니다.',
      }
    return { status: 'SUCCESS', sent: jobPages }
  }
  if (s === 'failed')
    return { status: 'FAILED', sent: 0, reason: mapTelnyxFailureReason(null) }
  if (s === 'canceled') return { status: 'CANCELED', sent: 0 }
  if (['queued', 'media.processed', 'initiated'].includes(s))
    return { status: 'ACCEPTED', sent: 0 }
  if (['originated', 'sending', 'sending.started'].includes(s))
    return { status: 'SENDING', sent: 0 }
  return { status: 'UNKNOWN', sent: 0 }
}

/** @param {string} eventType @param {object} payload @param {number} jobPages */
export function mapTelnyxWebhookEvent(eventType, payload, jobPages) {
  const type = String(eventType ?? '')
  const status = payload?.status
  if (type === 'fax.delivered')
    return mapTelnyxDelivery(
      'delivered',
      payload?.page_count ?? payload?.pageCount,
      jobPages,
    )
  if (type === 'fax.failed')
    return {
      status: 'FAILED',
      sent: 0,
      reason: mapTelnyxFailureReason(payload?.failure_reason),
    }
  if (type === 'fax.sending.started')
    return { status: 'SENDING', sent: 0 }
  if (type === 'fax.queued' || type === 'fax.media.processed')
    return mapTelnyxDelivery(status ?? 'queued', null, jobPages)
  return mapTelnyxDelivery(status, payload?.page_count, jobPages)
}

function spkiFromRawEd25519(b64) {
  const raw = Buffer.from(b64, 'base64')
  if (raw.length !== 32) throw new Error('bad telnyx public key')
  const der = Buffer.concat([
    Buffer.from('302a300506032b6570032100', 'hex'),
    raw,
  ])
  return createPublicKey({ key: der, format: 'der', type: 'spki' })
}

async function telnyxFetch(path, init = {}, env = process.env) {
  const key = env.TELNYX_API_KEY
  if (!key) throw Object.assign(new Error('Telnyx not configured'), { code: 'CONFIG' })
  const res = await fetch(`${TELNYX_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${key}`,
      ...(init.headers ?? {}),
    },
  })
  return res
}

export class TelnyxFaxProvider {
  constructor(env = process.env) {
    this.env = env
  }

  getCapabilities() {
    return { cancel: false, webhook: true, balance: true, real: true }
  }

  normalizeStatus(value) {
    const allowed = [
      'QUEUED',
      'SUBMITTING',
      'ACCEPTED',
      'SENDING',
      'SUCCESS',
      'FAILED',
      'PARTIAL_SUCCESS',
      'CANCELED',
      'UNKNOWN',
    ]
    return allowed.includes(value) ? value : 'UNKNOWN'
  }

  estimateCost(pages, unit) {
    return (BigInt(pages) * BigInt(unit)).toString()
  }

  verifyWebhook(rawBytes, headers, env = this.env) {
    const pub = env.TELNYX_PUBLIC_KEY
    const sigB64 = headers?.['telnyx-signature-ed25519']
    const ts = headers?.['telnyx-timestamp']
    if (!pub || !sigB64 || !ts || !Buffer.isBuffer(rawBytes)) return false
    const tsNum = Number(ts)
    if (!Number.isFinite(tsNum)) return false
    const skew = Math.abs(Date.now() / 1000 - tsNum)
    if (skew > REPLAY_WINDOW_SEC) return false
    try {
      const key = spkiFromRawEd25519(pub)
      const msg = Buffer.from(`${ts}|`, 'utf8')
      const payload = Buffer.concat([msg, rawBytes])
      const sig = Buffer.from(sigB64, 'base64')
      return verify(null, payload, key, sig)
    } catch {
      return false
    }
  }

  async getBalance() {
    try {
      const res = await telnyxFetch('/balance', {}, this.env)
      if (!res.ok) return null
      const json = await res.json()
      const b = json?.data?.balance
      const c = json?.data?.available_credit
      const cur = json?.data?.currency
      if (b == null) return null
      return `${b} ${cur ?? ''} (가용 ${c ?? '—'})`.trim()
    } catch {
      return null
    }
  }

  async getConnectionStatus() {
    const env = this.env
    const presence = {
      apiKey: Boolean(env.TELNYX_API_KEY),
      connectionId: Boolean(env.TELNYX_CONNECTION_ID),
      fromNumber: Boolean(env.TELNYX_FROM_NUMBER),
      publicKey: Boolean(env.TELNYX_PUBLIC_KEY),
    }
    const base = {
      presence,
      fromNumberConfigured: presence.fromNumber,
      applicationActive: 'unavailable',
      krWhitelisted: 'unavailable',
      balance: 'unavailable',
      applicationName: null,
    }
    if (!presence.apiKey || !presence.connectionId) return base
    try {
      const balRes = await telnyxFetch('/balance', {}, env)
      if (balRes.ok) {
        const bal = await balRes.json()
        const b = bal?.data?.balance
        const cur = bal?.data?.currency
        base.balance =
          b != null ? `${b} ${cur ?? ''}`.trim() : 'unavailable'
      }
    } catch {
      /* keep unavailable */
    }
    try {
      const appRes = await telnyxFetch(
        `/fax_applications/${encodeURIComponent(env.TELNYX_CONNECTION_ID)}`,
        {},
        env,
      )
      if (!appRes.ok) return base
      const appJson = await appRes.json()
      const data = appJson?.data
      base.applicationActive = data?.active === true
      base.applicationName = data?.application_name ?? null
      const profileId = data?.outbound?.outbound_voice_profile_id
      if (!profileId) return base
      const profRes = await telnyxFetch(
        `/outbound_voice_profiles/${encodeURIComponent(profileId)}`,
        {},
        env,
      )
      if (!profRes.ok) return base
      const prof = await profRes.json()
      const list = prof?.data?.whitelisted_destinations
      base.krWhitelisted = Array.isArray(list) && list.includes('KR')
    } catch {
      /* unavailable */
    }
    return base
  }

  async sendFax({ id, recipient, bytes }) {
    const env = this.env
    const to = toE164(recipient)
    if (!to || !bytes?.length)
      throw Object.assign(new Error('invalid fax input'), { faxHttpStatus: 400 })
    if (bytes.length > MAX_FAX_BYTES)
      throw Object.assign(
        new Error('PDF 크기가 20MB 제한을 초과합니다.'),
        { faxHttpStatus: 400 },
      )
    const connectionId = env.TELNYX_CONNECTION_ID
    const from = env.TELNYX_FROM_NUMBER
    if (!env.TELNYX_API_KEY || !connectionId || !from)
      throw Object.assign(new Error('Telnyx not configured'), { faxHttpStatus: 503 })

    const form = new FormData()
    form.append('connection_id', connectionId)
    form.append('to', to)
    form.append('from', from)
    form.append('quality', 'high')
    form.append('store_media', 'false')
    form.append('store_preview', 'false')
    form.append(
      'client_state',
      Buffer.from(String(id), 'utf8').toString('base64'),
    )
    form.append(
      'contents',
      new Blob([bytes], { type: 'application/pdf' }),
      'claim.pdf',
    )

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS)
    let res
    try {
      res = await fetch(`${TELNYX_API}/faxes`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.TELNYX_API_KEY}` },
        body: form,
        signal: controller.signal,
      })
    } catch (err) {
      const transient =
        err?.name === 'AbortError' ||
        err?.code === 'ECONNRESET' ||
        err?.code === 'ETIMEDOUT'
      throw Object.assign(new Error(transient ? 'network timeout' : 'network error'), {
        faxTransient: true,
      })
    } finally {
      clearTimeout(timer)
    }

    if (res.status >= 500)
      throw Object.assign(new Error('Telnyx server error'), { faxTransient: true })
    if (res.status === 202) {
      const json = await res.json().catch(() => ({}))
      const faxId = json?.data?.id
      if (!faxId)
        throw Object.assign(new Error('invalid Telnyx response'), { faxTransient: true })
      return {
        providerId: String(faxId),
        status: 'ACCEPTED',
        providerStatus: json?.data?.status ?? 'queued',
      }
    }
    if (res.status >= 400 && res.status < 500) {
      const json = await res.json().catch(() => ({}))
      const detail =
        json?.errors?.[0]?.detail ?? json?.errors?.[0]?.title ?? 'validation failed'
      throw Object.assign(new Error(mapTelnyxFailureReason(detail)), {
        faxHttpStatus: res.status,
      })
    }
    throw Object.assign(new Error('unexpected Telnyx response'), { faxTransient: true })
  }

  async getFaxStatus(job) {
    if (!job?.provider_id)
      return { status: 'UNKNOWN', sent: 0, reason: '확인 필요' }
    try {
      const res = await telnyxFetch(
        `/faxes/${encodeURIComponent(job.provider_id)}`,
        {},
        this.env,
      )
      if (!res.ok) return { status: 'UNKNOWN', sent: 0 }
      const json = await res.json()
      const data = json?.data
      const pages = job.pages ?? 0
      if (data?.status === 'failed')
        return {
          status: 'FAILED',
          sent: 0,
          reason: mapTelnyxFailureReason(data?.failure_reason),
          providerStatus: data.status,
        }
      if (data?.status === 'delivered') {
        const mapped = mapTelnyxDelivery(
          'delivered',
          data?.page_count,
          pages,
        )
        return { ...mapped, providerStatus: data.status }
      }
      const mapped = mapTelnyxDelivery(data?.status, data?.page_count, pages)
      return { ...mapped, providerStatus: data?.status ?? 'UNKNOWN' }
    } catch {
      return { status: 'UNKNOWN', sent: 0 }
    }
  }
}
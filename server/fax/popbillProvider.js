import { timingSafeEqual } from 'node:crypto'
import popbill from 'popbill'
import { number } from './faxPhone.js'
import { popbillIsTest } from './popbillGates.js'
import { MAX_FAX_BYTES } from './telnyxProvider.js'

export const SEND_TIMEOUT_MS = 60_000

const CONVERSION_RESULTS = new Set([
  402, 404, 405, 407, 408, 410, 412, 413, 414, 415, 416, 417, 498,
])

const RESULT_REASON = {
  300: '발신번호 형식이 올바르지 않습니다.',
  301: '발신번호가 등록되지 않았습니다.',
  503: '수신처가 통화 중입니다.',
  504: '팩스번호를 확인해 주세요.',
  513: '팩스번호를 확인해 주세요.',
  514: '팩스번호를 확인해 주세요.',
  505: '수신 응답이 없습니다.',
  507: '수신이 거부되었습니다.',
  509: '수신이 거부되었습니다.',
  800: '수신이 거부되었습니다.',
  802: '수신이 거부되었습니다.',
  516: '팩스 기기가 아닙니다.',
  501: '팩스 전송에 실패했습니다.',
  508: '팩스 전송에 실패했습니다.',
  511: '팩스번호를 확인해 주세요.',
  512: '전송 시간이 초과되었습니다.',
  518: '발신번호 형식이 올바르지 않습니다.',
  909: '연결이 끊어졌습니다.',
  910: '연결이 끊어졌습니다.',
  911: '연결이 끊어졌습니다.',
  912: '연결이 끊어졌습니다.',
  934: '전송 데이터가 누락되었습니다.',
  998: '팩스 전송에 실패했습니다.',
  999: '팩스 전송에 실패했습니다.',
  499: '팩스 전송에 실패했습니다.',
}

function clampSent(sent, pages) {
  const n = Number(sent)
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(pages, Math.floor(n)))
}

/** Popbill resultDT/eventDT: yyyyMMddHHmmss in KST (+09:00) */
export function parsePopbillKstDateTime(value) {
  if (value == null || value === '') return null
  const s = String(value).trim()
  if (!/^\d{14}$/.test(s)) return null
  const iso = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}+09:00`
  const dt = new Date(iso)
  return Number.isNaN(dt.getTime()) ? null : dt
}

function conversionReason() {
  return 'PDF를 팩스로 변환하지 못했습니다.'
}

function mapFailedResult(result) {
  if (CONVERSION_RESULTS.has(result)) {
    return { status: 'FAILED', sent: 0, reason: conversionReason() }
  }
  const reason =
    RESULT_REASON[result] ??
    `팩스 전송에 실패했습니다. (코드 ${result})`
  return { status: 'FAILED', sent: 0, reason }
}

/** @param {{ state?: number, result?: number, successPageCnt?: number }} entry @param {number} jobPages */
export function mapPopbillFaxResult(entry, jobPages) {
  const pages = Number.isInteger(jobPages) && jobPages > 0 ? jobPages : 0
  const state = Number(entry?.state)
  const result =
    entry?.result == null || entry?.result === ''
      ? null
      : Number(entry.result)
  const successPageCnt = clampSent(entry?.successPageCnt ?? 0, pages || 999)

  if (state === 0 || state === 1)
    return { status: 'ACCEPTED', sent: 0, providerStatus: String(state) }
  if (state === 2)
    return { status: 'SENDING', sent: 0, providerStatus: String(state) }
  if (state === 4)
    return { status: 'CANCELED', sent: 0, providerStatus: String(state) }
  if (state !== 3)
    return { status: 'UNKNOWN', sent: 0, providerStatus: String(state) }

  if (result === 100) {
    if (pages > 0 && successPageCnt > 0 && successPageCnt < pages)
      return {
        status: 'PARTIAL_SUCCESS',
        sent: successPageCnt,
        reason: '일부 페이지만 전송되었습니다.',
        providerStatus: '100',
      }
    if (pages > 0)
      return {
        status: 'SUCCESS',
        sent: pages,
        providerStatus: '100',
      }
    return { status: 'SUCCESS', sent: 0, providerStatus: '100' }
  }

  if (result === 502) {
    if (successPageCnt > 0 && pages > 0 && successPageCnt < pages)
      return {
        status: 'PARTIAL_SUCCESS',
        sent: successPageCnt,
        reason: '일부 페이지만 전송되었습니다.',
        providerStatus: '502',
      }
    if (pages > 0 && successPageCnt >= pages)
      return { status: 'SUCCESS', sent: pages, providerStatus: '502' }
    return {
      status: 'FAILED',
      sent: 0,
      reason: '팩스 전송에 실패했습니다.',
      providerStatus: '502',
    }
  }

  if (result === 506 || result === 517) {
    const unconfirmed = '수신 확인 불가'
    if (successPageCnt > 0) {
      if (pages > 0 && successPageCnt >= pages)
        return {
          status: 'SUCCESS',
          sent: pages,
          reason: unconfirmed,
          providerStatus: String(result),
        }
      return {
        status: 'PARTIAL_SUCCESS',
        sent: pages > 0 ? successPageCnt : successPageCnt,
        reason: unconfirmed,
        providerStatus: String(result),
      }
    }
    return {
      status: 'FAILED',
      sent: 0,
      reason: unconfirmed,
      providerStatus: String(result),
    }
  }

  if (result != null) {
    const mapped = mapFailedResult(result)
    return { ...mapped, providerStatus: String(result) }
  }
  return { status: 'UNKNOWN', sent: 0 }
}

function pickFaxResult(rows, { receiptNum, requestNum }) {
  if (!Array.isArray(rows) || !rows.length) return null
  if (receiptNum) {
    const match = rows.find((r) => String(r.receiptNum) === String(receiptNum))
    return match ?? null
  }
  if (requestNum) {
    const match = rows.find((r) => String(r.requestNum) === String(requestNum))
    return match ?? null
  }
  return rows[0]
}

function normalizePopbillError(err) {
  const code = Number(err?.code)
  const message = String(err?.message ?? '팝빌 요청에 실패했습니다.')
  if (message.toLowerCase().includes('timeout'))
    return Object.assign(new Error('network timeout'), { faxTransient: true })
  if (!Number.isFinite(code))
    return Object.assign(new Error('network error'), { faxTransient: true })
  if (code === -99999999)
    return Object.assign(new Error(message), { faxTransient: true })
  const msg = message.replace(/SecretKey|LinkID|인증/gi, '인증')
  if (code <= -10000000 && code >= -19999999)
    return Object.assign(new Error(msg || '인증에 실패했습니다.'), {
      faxHttpStatus: 403,
    })
  if (code <= -20000000 || message.includes('포인트') || message.includes('잔액'))
    return Object.assign(new Error(msg || '포인트가 부족합니다.'), {
      faxHttpStatus: 402,
    })
  return Object.assign(new Error(msg || '요청이 거부되었습니다.'), {
    faxHttpStatus: 400,
  })
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  const ba = Buffer.from(a, 'utf8')
  const bb = Buffer.from(b, 'utf8')
  if (ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
}

/** @param {import('http').IncomingMessage | { get: (n: string) => string | undefined }} req @param {Record<string, string | undefined>} env */
export function verifyPopbillWebhookAuth(req, env = process.env) {
  const apiKey = env.POPBILL_WEBHOOK_API_KEY
  const basicUser = env.POPBILL_WEBHOOK_BASIC_USER
  const basicPass = env.POPBILL_WEBHOOK_BASIC_PASSWORD
  if (!apiKey && !(basicUser && basicPass)) return false
  if (apiKey) {
    const header = req.get('x-api-key') ?? req.get('X-Api-Key')
    return safeEqual(String(header ?? ''), apiKey)
  }
  const auth = req.get('authorization') ?? req.get('Authorization') ?? ''
  const expected = `Basic ${Buffer.from(`${basicUser}:${basicPass}`, 'utf8').toString('base64')}`
  return safeEqual(auth, expected)
}

export class PopbillFaxProvider {
  /** @param {Record<string, string | undefined>} [env] @param {{ faxService?: object }} [options] */
  constructor(env = process.env, options = {}) {
    this.env = env
    this.faxService = options.faxService ?? null
    this._configured = false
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

  verifyWebhook() {
    return false
  }

  ensureSdkConfig() {
    if (this._configured) return
    const env = this.env
    if (!env.POPBILL_LINK_ID || !env.POPBILL_SECRET_KEY) return
    popbill.config({
      LinkID: env.POPBILL_LINK_ID,
      SecretKey: env.POPBILL_SECRET_KEY,
      IsTest: popbillIsTest(env),
      IPRestrictOnOff: false,
    })
    this._configured = true
  }

  _service() {
    this.ensureSdkConfig()
    return this.faxService ?? popbill.FaxService()
  }

  _corpNum() {
    return this.env.POPBILL_CORP_NUM ?? ''
  }

  _userId() {
    return this.env.POPBILL_USER_ID || undefined
  }

  _call(method, ...args) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(
          Object.assign(new Error('network timeout'), { faxTransient: true }),
        )
      }, SEND_TIMEOUT_MS)
      const success = (value) => {
        clearTimeout(timer)
        resolve(value)
      }
      const error = (err) => {
        clearTimeout(timer)
        reject(normalizePopbillError(err))
      }
      method(...args, success, error)
    })
  }

  async getBalance() {
    try {
      if (!/^\d{10}$/.test(this._corpNum())) return null
      this.ensureSdkConfig()
      const balance = await this._call(
        this._service().getBalance.bind(this._service()),
        this._corpNum(),
      )
      return balance != null ? String(balance) : null
    } catch {
      return null
    }
  }

  async getConnectionStatus() {
    const env = this.env
    const presence = {
      linkId: Boolean(env.POPBILL_LINK_ID),
      secretKey: Boolean(env.POPBILL_SECRET_KEY),
      corpNum: /^\d{10}$/.test(env.POPBILL_CORP_NUM ?? ''),
      senderNumber: Boolean(env.POPBILL_SENDER_NUMBER),
      webhookApiKey: Boolean(env.POPBILL_WEBHOOK_API_KEY),
      webhookBasic:
        Boolean(env.POPBILL_WEBHOOK_BASIC_USER) &&
        Boolean(env.POPBILL_WEBHOOK_BASIC_PASSWORD),
    }
    const base = {
      presence,
      isTest: popbillIsTest(env),
      balance: 'unavailable',
    }
    if (!presence.linkId || !presence.secretKey || !presence.corpNum) return base
    const balance = await this.getBalance()
    base.balance = balance ?? 'unavailable'
    return base
  }

  async sendFax({ id, recipient, bytes }) {
    const domestic = number(recipient)
    if (!domestic || !bytes?.length)
      throw Object.assign(new Error('invalid fax input'), { faxHttpStatus: 400 })
    // Popbill send API: max 30 files per fax (we send one PDF). No documented page or file-size cap.
    // https://developers.popbill.com/reference/fax/node/api/send
    if (bytes.length > MAX_FAX_BYTES)
      throw Object.assign(
        new Error('PDF 크기가 20MB 제한을 초과합니다.'),
        { faxHttpStatus: 400 },
      )
    const corpNum = this._corpNum()
    if (
      !this.env.POPBILL_LINK_ID ||
      !this.env.POPBILL_SECRET_KEY ||
      !/^\d{10}$/.test(corpNum)
    )
      throw Object.assign(new Error('Popbill not configured'), {
        faxHttpStatus: 503,
      })

    const sender = this.env.POPBILL_SENDER_NUMBER
      ? number(this.env.POPBILL_SENDER_NUMBER) ?? ''
      : ''

    const options = {
      SenderNum: sender,
      Receiver: domestic,
      ReceiverName: '',
      BinaryFiles: [{ fileName: 'claim.pdf', fileData: bytes }],
      FilePaths: ['claim.pdf'],
      ReserveDT: '',
      SenderName: '',
      AdsYN: false,
      Title: 'ONE FC',
      RequestNum: String(id),
      UserID: this._userId(),
    }

    const receiptNum = await this._call(
      this._service().sendFaxBinary.bind(this._service()),
      corpNum,
      options,
    )
    const receipt = receiptNum == null ? '' : String(receiptNum).trim()
    if (!receipt || receipt === 'undefined')
      throw Object.assign(new Error('Popbill 접수번호를 받지 못했습니다.'), {
        faxTransient: true,
      })
    return {
      providerId: receipt,
      status: 'ACCEPTED',
      providerStatus: '0',
    }
  }

  async fetchFaxResultByReceipt(receiptNum) {
    const corpNum = this._corpNum()
    const rows = await this._call(
      this._service().getFaxResult.bind(this._service()),
      corpNum,
      receiptNum,
      this._userId(),
    )
    return pickFaxResult(rows, { receiptNum })
  }

  async fetchFaxResultByRequest(requestNum) {
    const corpNum = this._corpNum()
    const rows = await this._call(
      this._service().getFaxResultRN.bind(this._service()),
      corpNum,
      requestNum,
      this._userId(),
    )
    return pickFaxResult(rows, { requestNum })
  }

  async _mapEntryToStatus(job, entry) {
    const pages = job?.pages ?? 0
    const mapped = mapPopbillFaxResult(entry, pages)
    const receiptNum = entry.receiptNum
      ? String(entry.receiptNum)
      : job.provider_id
    return {
      ...mapped,
      receiptNum: receiptNum ?? undefined,
      providerStatus:
        mapped.providerStatus ??
        (entry.state != null ? String(entry.state) : undefined),
    }
  }

  /** Webhook/polling: throws on Popbill API failure; null entry → faxWebhookRetry */
  async requeryFaxJob(job) {
    let entry = null
    if (job?.provider_id) {
      entry = await this.fetchFaxResultByReceipt(job.provider_id)
    } else if (job?.id) {
      entry = await this.fetchFaxResultByRequest(job.id)
    }
    if (!entry) {
      throw Object.assign(new Error('Popbill 전송 결과를 찾지 못했습니다.'), {
        faxWebhookRetry: true,
      })
    }
    return this._mapEntryToStatus(job, entry)
  }

  async getFaxStatus(job) {
    try {
      let entry = null
      if (job?.provider_id) {
        entry = await this.fetchFaxResultByReceipt(job.provider_id)
      } else if (job?.id) {
        entry = await this.fetchFaxResultByRequest(job.id)
      }
      if (!entry) return { status: 'UNKNOWN', sent: 0 }
      return this._mapEntryToStatus(job, entry)
    } catch {
      return { status: 'UNKNOWN', sent: 0 }
    }
  }
}
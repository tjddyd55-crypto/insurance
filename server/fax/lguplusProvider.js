import fs from 'node:fs/promises'
import path from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { number } from './faxPhone.js'
import { resolveLgfaxSchemaName } from './lguplusSchema.js'

export const LGFAX_MAX_BYTES = 7 * 1024 * 1024

const FINAL_STATES = ['SUCCESS', 'FAILED', 'PARTIAL_SUCCESS', 'CANCELED']

export const LGUPLUS_TRANSIENT_RESULT_CODES = new Set([101, 103, 105])

/** @param {string | number | null | undefined} code */
export function isLguplusTransientResultCode(code) {
  const n = Number(code)
  return Number.isFinite(n) && LGUPLUS_TRANSIENT_RESULT_CODES.has(n)
}

const RESULT_REASON = {
  101: '전송 중 연결이 끊어졌습니다.',
  103: '수신처가 통화 중입니다.',
  104: '수신이 거부되었습니다.',
  105: '수신 응답이 없습니다.',
  106: '팩스 기기가 아닙니다.',
  107: '팩스번호를 확인해 주세요.',
  133: '음성 응답이 감지되었습니다.',
  134: '음성 응답이 감지되었습니다.',
  135: '수신이 거부되었습니다.',
  11: '첨부 파일을 확인해 주세요.',
  905: '첨부 파일 용량 또는 형식을 확인해 주세요.',
  906: '첨부 파일 확장자를 확인해 주세요.',
  911: 'PDF를 팩스로 변환하지 못했습니다.',
}

function attachmentReason() {
  return '첨부 파일을 확인해 주세요.'
}

function defaultFailReason(code) {
  if (code === 999) return '팩스 전송에 실패했습니다. (기타 오류)'
  return RESULT_REASON[code] ?? '팩스 전송에 실패했습니다.'
}

function clampSent(sent, pages) {
  const n = Number(sent)
  if (!Number.isFinite(n)) return 0
  const cap = pages > 0 ? pages : 999
  return Math.max(0, Math.min(cap, Math.floor(n)))
}

/**
 * @param {{ tr_sendstat?: string, tr_rsltstat?: string, tr_pagecnt?: number | string | null }} msg
 * @param {number} jobPages
 */
export function mapLguplusFaxResult(msg, jobPages) {
  const pages = Number.isInteger(jobPages) && jobPages > 0 ? jobPages : 0
  const sendStat = String(msg?.tr_sendstat ?? '').trim()
  const rslt = String(msg?.tr_rsltstat ?? '').trim()
  const pageCnt = clampSent(msg?.tr_pagecnt ?? 0, pages || 999)

  if (sendStat === '0')
    return { status: 'ACCEPTED', sent: 0, providerStatus: '0' }
  if (sendStat === '1')
    return { status: 'SENDING', sent: 0, providerStatus: '1' }

  if (sendStat !== '2') return { status: 'UNKNOWN', sent: 0 }

  const code = rslt === '+' ? null : Number(rslt)
  if (rslt === '0' || code === 0) {
    if (pages > 0 && pageCnt > 0 && pageCnt < pages) {
      return {
        status: 'PARTIAL_SUCCESS',
        sent: pageCnt,
        reason: '일부 페이지만 전송되었습니다.',
        providerStatus: '0',
      }
    }
    if (pages > 0) {
      return { status: 'SUCCESS', sent: pages, providerStatus: '0' }
    }
    const sent = pageCnt > 0 ? pageCnt : 0
    return { status: 'SUCCESS', sent, providerStatus: '0' }
  }

  if (rslt === '136' || code === 136) {
    return { status: 'CANCELED', sent: 0, providerStatus: '136' }
  }

  if (rslt && rslt !== '-' && rslt !== '+') {
    const n = Number.isFinite(code) ? code : null
    let reason = defaultFailReason(n ?? rslt)
    if (n === 911) reason = 'PDF를 팩스로 변환하지 못했습니다.'
    else if (n === 11 || n === 905 || n === 906) reason = attachmentReason()
    return {
      status: 'FAILED',
      sent: 0,
      reason,
      providerStatus: String(rslt),
    }
  }

  return { status: 'UNKNOWN', sent: 0, providerStatus: sendStat || undefined }
}

async function atomicWriteFile(targetPath, bytes) {
  const dir = path.dirname(targetPath)
  const tmp = path.join(dir, `.${path.basename(targetPath)}.${process.pid}.tmp`)
  await fs.writeFile(tmp, bytes)
  await fs.rename(tmp, targetPath)
}

async function removeFileQuietly(filePath) {
  try {
    await fs.unlink(filePath)
  } catch {
    /* ignore */
  }
}

/** @param {Uint8Array | Buffer} bytes */
async function countPdfPages(bytes) {
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true })
    return doc.getPageCount()
  } catch {
    return null
  }
}

export class LguplusFaxProvider {
  /**
   * @param {Record<string, string | undefined>} [env]
   * @param {{ query?: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>, pool?: import('pg').Pool, docDir?: string }} [options]
   */
  constructor(env = process.env, options = {}) {
    this.env = env
    this._pool = options.pool ?? null
    this._query = options.query ?? null
    this._docDirOverride = options.docDir
  }

  schemaName() {
    return resolveLgfaxSchemaName(this.env)
  }

  docDir() {
    const dir = this._docDirOverride ?? this.env.LGFAX_DOC_DIR
    return dir ? String(dir) : ''
  }

  async _runQuery(sql, params) {
    if (this._query) return this._query(sql, params)
    if (!this._pool) {
      const { default: pool } = await import('../db.js')
      this._pool = pool
    }
    return this._pool.query(sql, params)
  }

  async _withTransaction(fn) {
    const client = await this._pool.connect()
    const query = (sql, params) => client.query(sql, params)
    try {
      await query('BEGIN')
      const result = await fn(query)
      await query('COMMIT')
      return result
    } catch (err) {
      await query('ROLLBACK')
      throw err
    } finally {
      client.release()
    }
  }

  /** 테스트용 주입 query 도 pool 과 동일하게 트랜잭션으로 감싼다. */
  async _withInjectedQueryTransaction(fn) {
    const query = this._query
    if (!query) {
      throw new Error('injected query required')
    }
    try {
      await query('BEGIN')
      const result = await fn(query)
      await query('COMMIT')
      return result
    } catch (err) {
      try {
        await query('ROLLBACK')
      } catch {
        /* ignore rollback errors in tests */
      }
      throw err
    }
  }

  getCapabilities() {
    return {
      real: true,
      cancel: false,
      webhook: false,
      balance: false,
    }
  }

  normalizeStatus(value) {
    return [
      ...FINAL_STATES,
      'ACCEPTED',
      'SENDING',
      'SUBMITTING',
      'QUEUED',
      'UNKNOWN',
    ].includes(value)
      ? value
      : 'UNKNOWN'
  }

  estimateCost(pages, unit) {
    return (BigInt(pages) * BigInt(unit)).toString()
  }

  getBalance() {
    return null
  }

  async _resolveBatchId(job) {
    if (job?.provider_id != null && String(job.provider_id).trim() !== '') {
      return String(job.provider_id).trim()
    }
    if (!job?.id) return null
    const schema = this.schemaName()
    const {
      rows: [row],
    } = await this._runQuery(
      `SELECT batch_id FROM ${schema}.onefc_fax_map WHERE job_id = $1`,
      [job.id],
    )
    return row?.batch_id != null ? String(row.batch_id) : null
  }

  async sendFax({ id, recipient, bytes }) {
    const domestic = number(recipient)
    if (!domestic || !bytes?.length) {
      throw Object.assign(new Error('invalid fax input'), { faxHttpStatus: 400 })
    }
    if (bytes.length > LGFAX_MAX_BYTES) {
      throw Object.assign(
        new Error('첨부 파일 크기가 7MB 제한을 초과합니다.'),
        { faxHttpStatus: 400 },
      )
    }

    const pdfPages = await countPdfPages(bytes)
    if (pdfPages == null) {
      throw Object.assign(new Error('통합 PDF를 다시 생성해 주세요.'), {
        faxHttpStatus: 400,
      })
    }

    const docDir = this.docDir()
    if (!docDir) {
      throw Object.assign(new Error('LG U+ 팩스가 설정되지 않았습니다.'), {
        faxHttpStatus: 503,
      })
    }

    const jobId = String(id)
    const docName = `${jobId}.pdf`
    const filePath = path.join(docDir, docName)
    const senderName = this.env.LGFAX_SENDER_NAME?.trim() || 'ONE FC'
    const senderFax = this.env.LGFAX_SENDER_NUMBER
      ? number(this.env.LGFAX_SENDER_NUMBER) ?? ''
      : ''
    const schema = this.schemaName()

    await atomicWriteFile(filePath, bytes)

    const runTx = async (query) => {
      const {
        rows: [seqRow],
      } = await query(`SELECT nextval('${schema}.fc_batchid') AS batch_id`)
      const batchId = seqRow.batch_id

      await query(
        `INSERT INTO ${schema}.fc_meta_tran (
          tr_batchid, tr_type, tr_senddate, tr_title, tr_sendname, tr_sendfaxnum,
          tr_msgcount, tr_docname, tr_sendstat
        ) VALUES ($1, '1', now(), $2, $3, $4, 1, $5, '-')`,
        [batchId, 'ONE FC', senderName, senderFax, docName],
      )

      await query(
        `INSERT INTO ${schema}.fc_msg_tran (
          tr_batchid, tr_serialno, tr_senddate, tr_phone, tr_sendstat
        ) VALUES ($1, 1, now(), $2, '0')`,
        [batchId, domestic],
      )

      await query(
        `INSERT INTO ${schema}.onefc_fax_map (job_id, batch_id, doc_name)
         VALUES ($1, $2, $3)`,
        [jobId, batchId, docName],
      )

      await query(
        `UPDATE ${schema}.fc_meta_tran SET tr_sendstat = '0' WHERE tr_batchid = $1`,
        [batchId],
      )

      return batchId
    }

    try {
      let batchId
      if (this._query) {
        batchId = await this._withInjectedQueryTransaction(runTx)
      } else {
        if (!this._pool) {
          const { default: pool } = await import('../db.js')
          this._pool = pool
        }
        batchId = await this._withTransaction(runTx)
      }

      return {
        providerId: String(batchId),
        status: 'ACCEPTED',
        providerStatus: '0',
      }
    } catch (err) {
      await removeFileQuietly(filePath)
      throw err
    }
  }

  async getFaxStatus(job) {
    try {
      const batchId = await this._resolveBatchId(job)
      if (!batchId) return { status: 'UNKNOWN', sent: 0 }

      const schema = this.schemaName()
      const {
        rows: [msg],
      } = await this._runQuery(
        `SELECT tr_sendstat, tr_rsltstat, tr_pagecnt
         FROM ${schema}.fc_msg_tran
         WHERE tr_batchid = $1 AND tr_serialno = 1`,
        [batchId],
      )
      if (!msg) return { status: 'UNKNOWN', sent: 0 }

      const mapped = mapLguplusFaxResult(msg, job?.pages ?? 0)
      const receiptNum =
        job?.provider_id != null && String(job.provider_id).trim() !== ''
          ? undefined
          : batchId
      return {
        ...mapped,
        receiptNum: receiptNum ?? undefined,
        providerStatus:
          mapped.providerStatus ?? String(msg.tr_sendstat ?? ''),
      }
    } catch {
      return { status: 'UNKNOWN', sent: 0 }
    }
  }
}
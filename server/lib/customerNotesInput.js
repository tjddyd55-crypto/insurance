/**
 * customers.notes(jsonb) 입력·병합 — bankName, autoDebitDay(1~31|null) 포함.
 */

const BANK_NAME_MAX_LEN = 50

function normalizeCustomerNoteItemsArray(itemsRaw) {
  const out = []
  if (!Array.isArray(itemsRaw)) {
    return out
  }
  for (const item of itemsRaw) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const id = String(item.id ?? '').trim()
    const content = String(item.content ?? '').trim()
    const createdAt = String(item.createdAt ?? new Date().toISOString()).trim()
    if (!id || !content) {
      continue
    }
    out.push({ id, content, createdAt })
  }
  return out
}

/**
 * @param {unknown} rawObject notes 요청 객체
 * @returns {{ ok: true, mode: 'absent' } | { ok: true, mode: 'unset' } | { ok: true, mode: 'set', value: number } | { ok: false, message: string }}
 */
export function parseAutoDebitDayInput(rawObject) {
  if (rawObject == null || typeof rawObject !== 'object' || Array.isArray(rawObject)) {
    return { ok: true, mode: 'absent' }
  }
  if (!Object.prototype.hasOwnProperty.call(rawObject, 'autoDebitDay')) {
    return { ok: true, mode: 'absent' }
  }
  const v = rawObject.autoDebitDay
  if (v === null || v === undefined || v === '') {
    return { ok: true, mode: 'unset' }
  }
  if (typeof v !== 'number' && typeof v !== 'string') {
    return {
      ok: false,
      message: '자동이체일은 1~31 사이의 정수이거나 미설정(null)이어야 합니다.',
    }
  }
  const n = typeof v === 'number' ? v : Number(String(v).trim())
  if (!Number.isInteger(n) || n < 1 || n > 31) {
    return {
      ok: false,
      message: '자동이체일은 1~31 사이의 정수이거나 미설정(null)이어야 합니다.',
    }
  }
  return { ok: true, mode: 'set', value: n }
}

/** @param {number | null | undefined} stored */
/**
 * @param {unknown} rawObject notes 요청 객체
 * @returns {{ ok: true, mode: 'absent' } | { ok: true, mode: 'unset' } | { ok: true, mode: 'set', value: string }}
 */
export function parseBankNameInput(rawObject) {
  if (rawObject == null || typeof rawObject !== 'object' || Array.isArray(rawObject)) {
    return { ok: true, mode: 'absent' }
  }
  if (!Object.prototype.hasOwnProperty.call(rawObject, 'bankName')) {
    return { ok: true, mode: 'absent' }
  }
  const v = rawObject.bankName
  if (v === null || v === undefined) {
    return { ok: true, mode: 'unset' }
  }
  if (typeof v !== 'string' && typeof v !== 'number') {
    return { ok: true, mode: 'unset' }
  }
  const trimmed = String(v).trim().slice(0, BANK_NAME_MAX_LEN)
  if (!trimmed) {
    return { ok: true, mode: 'unset' }
  }
  return { ok: true, mode: 'set', value: trimmed }
}

/** @param {unknown} stored */
export function mapBankNameFromStored(stored) {
  if (stored === null || stored === undefined) {
    return ''
  }
  if (typeof stored !== 'string' && typeof stored !== 'number') {
    return ''
  }
  return String(stored).trim().slice(0, BANK_NAME_MAX_LEN)
}

export function mapAutoDebitDayFromStored(stored) {
  if (stored === null || stored === undefined) {
    return null
  }
  const n = typeof stored === 'number' ? stored : Number(stored)
  if (Number.isInteger(n) && n >= 1 && n <= 31) {
    return n
  }
  return null
}

/**
 * DB jsonb 저장 형식(신규 INSERT·전체 치환용).
 * autoDebitDay 키가 요청에 없거나 미설정이면 결과 객체에 키를 넣지 않는다.
 *
 * @param {unknown} raw
 * @returns {{ ok: true, notes: Record<string, unknown> } | { ok: false, message: string }}
 */
export function normalizeCustomerNotesInputOrError(raw) {
  const insuranceHistoryMax = 60000
  const medicalHistoryMax = 60000
  const accountNumberMax = 200
  let insuranceHistory = ''
  let accountNumber = ''
  let treatmentHistoryNote = ''
  let medicationHistoryNote = ''
  let itemsRaw = raw
  let notesFieldSource = null

  if (raw != null && typeof raw === 'object' && !Array.isArray(raw)) {
    insuranceHistory = String(raw.insuranceHistory ?? '').trim().slice(0, insuranceHistoryMax)
    accountNumber = String(raw.accountNumber ?? '').trim().slice(0, accountNumberMax)
    treatmentHistoryNote = String(raw.treatmentHistoryNote ?? '').trim().slice(0, medicalHistoryMax)
    medicationHistoryNote = String(raw.medicationHistoryNote ?? '').trim().slice(0, medicalHistoryMax)
    itemsRaw = raw.items
    notesFieldSource = raw
  }

  const autoParsed = parseAutoDebitDayInput(notesFieldSource)
  if (!autoParsed.ok) {
    return autoParsed
  }
  const bankParsed = parseBankNameInput(notesFieldSource)

  const items = normalizeCustomerNoteItemsArray(itemsRaw)
  const notes = {
    items,
    insuranceHistory,
    accountNumber,
    treatmentHistoryNote,
    medicationHistoryNote,
  }
  if (autoParsed.mode === 'set') {
    notes.autoDebitDay = autoParsed.value
  }
  if (bankParsed.mode === 'set') {
    notes.bankName = bankParsed.value
  }
  return { ok: true, notes }
}

/**
 * @param {unknown} raw
 * @returns {Record<string, unknown>}
 */
export function normalizeCustomerNotesInput(raw) {
  const result = normalizeCustomerNotesInputOrError(raw)
  if (!result.ok) {
    const err = new Error(result.message)
    // @ts-expect-error custom
    err.httpStatus = 400
    throw err
  }
  return result.notes
}

/**
 * PUT /customers/:id notes 패치 — 기존 bankName·autoDebitDay 병합 SQL.
 * @returns {{ sql: string, jsonParamIndex: number, wrapUnset: Function, wrapPatchUnset: Function }}
 */
export function buildCustomerNotesMergeSql(jsonParamIndex) {
  const base = `
    (
      CASE
        WHEN jsonb_typeof(notes) = 'object' THEN notes
        WHEN jsonb_typeof(notes) = 'array' THEN jsonb_build_object('items', notes)
        ELSE '{}'::jsonb
      END
    ) || CAST($${jsonParamIndex} AS jsonb)
  `
  const wrapPatchUnset = ({ autoDebitUnset, bankNameUnset }) => {
    let sql = base
    if (autoDebitUnset) {
      sql = `(${sql}) - 'autoDebitDay'`
    }
    if (bankNameUnset) {
      sql = `(${sql}) - 'bankName'`
    }
    return sql
  }
  return {
    sql: base,
    jsonParamIndex,
    wrapPatchUnset,
    wrapUnset(autoDebitUnset) {
      return wrapPatchUnset({ autoDebitUnset: Boolean(autoDebitUnset), bankNameUnset: false })
    },
  }
}

/**
 * @param {unknown} raw notes 요청
 * @returns {{ ok: true, notes: Record<string, unknown>, autoDebitMode: 'absent'|'unset'|'set', bankNameMode: 'absent'|'unset'|'set' } | { ok: false, message: string }}
 */
export function prepareCustomerNotesPatchPayload(raw) {
  const insuranceHistoryMax = 60000
  const medicalHistoryMax = 60000
  const accountNumberMax = 200
  let insuranceHistory = ''
  let accountNumber = ''
  let treatmentHistoryNote = ''
  let medicationHistoryNote = ''
  let itemsRaw = raw
  let notesFieldSource = null

  if (raw != null && typeof raw === 'object' && !Array.isArray(raw)) {
    insuranceHistory = String(raw.insuranceHistory ?? '').trim().slice(0, insuranceHistoryMax)
    accountNumber = String(raw.accountNumber ?? '').trim().slice(0, accountNumberMax)
    treatmentHistoryNote = String(raw.treatmentHistoryNote ?? '').trim().slice(0, medicalHistoryMax)
    medicationHistoryNote = String(raw.medicationHistoryNote ?? '').trim().slice(0, medicalHistoryMax)
    itemsRaw = raw.items
    notesFieldSource = raw
  }

  const autoParsed = parseAutoDebitDayInput(notesFieldSource)
  if (!autoParsed.ok) {
    return autoParsed
  }
  const bankParsed = parseBankNameInput(notesFieldSource)

  const items = normalizeCustomerNoteItemsArray(itemsRaw)
  const notes = {
    items,
    insuranceHistory,
    accountNumber,
    treatmentHistoryNote,
    medicationHistoryNote,
  }
  if (autoParsed.mode === 'set') {
    notes.autoDebitDay = autoParsed.value
  }
  if (bankParsed.mode === 'set') {
    notes.bankName = bankParsed.value
  }
  return {
    ok: true,
    notes,
    autoDebitMode: autoParsed.mode,
    bankNameMode: bankParsed.mode,
  }
}
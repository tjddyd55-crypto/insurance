import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildCustomerNotesMergeSql,
  mapAutoDebitDayFromStored,
  mapBankNameFromStored,
  normalizeCustomerNotesInput,
  normalizeCustomerNotesInputOrError,
  parseAutoDebitDayInput,
  parseBankNameInput,
  prepareCustomerNotesPatchPayload,
} from './customerNotesInput.js'

describe('parseAutoDebitDayInput', () => {
  it('rejects arrays, objects and booleans', () => {
    for (const bad of [[1], { a: 1 }, true]) {
      assert.equal(parseAutoDebitDayInput({ autoDebitDay: bad }).ok, false)
    }
  })

  it('treats missing key as absent', () => {
    assert.deepEqual(parseAutoDebitDayInput({ accountNumber: 'x' }), { ok: true, mode: 'absent' })
  })

  it('treats null and empty string as unset', () => {
    assert.deepEqual(parseAutoDebitDayInput({ autoDebitDay: null }), { ok: true, mode: 'unset' })
    assert.deepEqual(parseAutoDebitDayInput({ autoDebitDay: '' }), { ok: true, mode: 'unset' })
  })

  it('accepts integers 1~31', () => {
    assert.deepEqual(parseAutoDebitDayInput({ autoDebitDay: 15 }), {
      ok: true,
      mode: 'set',
      value: 15,
    })
    assert.deepEqual(parseAutoDebitDayInput({ autoDebitDay: '31' }), {
      ok: true,
      mode: 'set',
      value: 31,
    })
  })

  it('rejects invalid values', () => {
    const r = parseAutoDebitDayInput({ autoDebitDay: 32 })
    assert.equal(r.ok, false)
    assert.match(r.message, /1~31/)
  })
})

describe('normalizeCustomerNotesInputOrError', () => {
  it('omits autoDebitDay when absent', () => {
    const r = normalizeCustomerNotesInputOrError({
      items: [],
      insuranceHistory: '',
      accountNumber: '국민 123',
    })
    assert.equal(r.ok, true)
    assert.equal('autoDebitDay' in r.notes, false)
    assert.equal(r.notes.accountNumber, '국민 123')
  })

  it('stores valid autoDebitDay', () => {
    const r = normalizeCustomerNotesInputOrError({
      items: [],
      autoDebitDay: 7,
    })
    assert.equal(r.ok, true)
    assert.equal(r.notes.autoDebitDay, 7)
  })
})

describe('prepareCustomerNotesPatchPayload', () => {
  it('does not include autoDebitDay in json when absent (SQL merge preserves existing)', () => {
    const r = prepareCustomerNotesPatchPayload({
      items: [{ id: '1', content: 'm', createdAt: '2020-01-01T00:00:00.000Z' }],
      insuranceHistory: 'h',
    })
    assert.equal(r.ok, true)
    assert.equal(r.autoDebitMode, 'absent')
    assert.equal('autoDebitDay' in r.notes, false)
  })

  it('flags unset for SQL key removal', () => {
    const r = prepareCustomerNotesPatchPayload({ items: [], autoDebitDay: null })
    assert.equal(r.ok, true)
    assert.equal(r.autoDebitMode, 'unset')
    assert.equal('autoDebitDay' in r.notes, false)
  })

  it('omits bankName when absent and stores when set', () => {
    const absent = prepareCustomerNotesPatchPayload({ items: [], insuranceHistory: 'h' })
    assert.equal(absent.ok, true)
    assert.equal(absent.bankNameMode, 'absent')
    assert.equal('bankName' in absent.notes, false)

    const set = prepareCustomerNotesPatchPayload({ items: [], bankName: '국민은행' })
    assert.equal(set.ok, true)
    assert.equal(set.bankNameMode, 'set')
    assert.equal(set.notes.bankName, '국민은행')

    const unset = prepareCustomerNotesPatchPayload({ items: [], bankName: '' })
    assert.equal(unset.ok, true)
    assert.equal(unset.bankNameMode, 'unset')
    assert.equal('bankName' in unset.notes, false)
  })
})

describe('parseBankNameInput', () => {
  it('treats missing key as absent', () => {
    assert.deepEqual(parseBankNameInput({ accountNumber: 'x' }), { ok: true, mode: 'absent' })
  })

  it('treats empty string as unset', () => {
    assert.deepEqual(parseBankNameInput({ bankName: '' }), { ok: true, mode: 'unset' })
    assert.deepEqual(parseBankNameInput({ bankName: '   ' }), { ok: true, mode: 'unset' })
  })

  it('trims and caps length', () => {
    assert.deepEqual(parseBankNameInput({ bankName: '  우리은행  ' }), {
      ok: true,
      mode: 'set',
      value: '우리은행',
    })
    const long = '가'.repeat(60)
    const r = parseBankNameInput({ bankName: long })
    assert.equal(r.ok, true)
    assert.equal(r.mode, 'set')
    assert.equal(r.value.length, 50)
  })
})

describe('buildCustomerNotesMergeSql', () => {
  it('protects non-object notes and supports unset subtraction', () => {
    const { wrapUnset } = buildCustomerNotesMergeSql(3)
    const sql = wrapUnset(true)
    assert.match(sql, /jsonb_typeof\(notes\)/)
    assert.match(sql, /CAST\(\$3 AS jsonb\)/)
    assert.match(sql, /- 'autoDebitDay'/)
  })

  it('supports bankName unset subtraction', () => {
    const { wrapPatchUnset } = buildCustomerNotesMergeSql(2)
    const sql = wrapPatchUnset({ autoDebitUnset: false, bankNameUnset: true })
    assert.match(sql, /- 'bankName'/)
    assert.doesNotMatch(sql, /- 'autoDebitDay'/)
  })
})

describe('normalizeCustomerNotesInput throw', () => {
  it('throws on invalid autoDebitDay', () => {
    assert.throws(
      () => normalizeCustomerNotesInput({ items: [], autoDebitDay: 0 }),
      /1~31/,
    )
  })
})

describe('mapBankNameFromStored', () => {
  it('normalizes stored bank name', () => {
    assert.equal(mapBankNameFromStored(' 우리 '), '우리')
    assert.equal(mapBankNameFromStored(null), '')
  })
})

describe('mapAutoDebitDayFromStored', () => {
  it('returns null for invalid stored values', () => {
    assert.equal(mapAutoDebitDayFromStored(15), 15)
    assert.equal(mapAutoDebitDayFromStored(99), null)
    assert.equal(mapAutoDebitDayFromStored(null), null)
  })
})
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildCustomerNotesMergeSql,
  mapAutoDebitDayFromStored,
  normalizeCustomerNotesInput,
  normalizeCustomerNotesInputOrError,
  parseAutoDebitDayInput,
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
})

describe('buildCustomerNotesMergeSql', () => {
  it('protects non-object notes and supports unset subtraction', () => {
    const { wrapUnset } = buildCustomerNotesMergeSql(3)
    const sql = wrapUnset(true)
    assert.match(sql, /jsonb_typeof\(notes\)/)
    assert.match(sql, /CAST\(\$3 AS jsonb\)/)
    assert.match(sql, /- 'autoDebitDay'/)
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

describe('mapAutoDebitDayFromStored', () => {
  it('returns null for invalid stored values', () => {
    assert.equal(mapAutoDebitDayFromStored(15), 15)
    assert.equal(mapAutoDebitDayFromStored(99), null)
    assert.equal(mapAutoDebitDayFromStored(null), null)
  })
})
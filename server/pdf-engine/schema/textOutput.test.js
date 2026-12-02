import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeFieldSpec, normalizeFieldSpecList } from './fieldSpec.js'
import {
  normalizeTextOutput,
  validateTextOutputRuntimeValue,
} from './textOutput.js'
import { parsePlacementsColumn, serializePlacementsColumn } from './placementsColumn.js'
import { resolvePlacementStampText } from '../renderer/resolvePlacementStampText.js'

test('placementsColumn: 배열 레거시 round-trip', () => {
  const raw = [{ page: 0, x: 10, y: 20, align: 'left' }]
  const parsed = parsePlacementsColumn(raw)
  assert.equal(parsed.textOutput, null)
  assert.equal(parsed.placements.length, 1)
  assert.deepEqual(serializePlacementsColumn(parsed.placements, null), raw)
})

test('placementsColumn: textOutput 래퍼 round-trip', () => {
  const placements = [{ page: 0, x: 1, y: 2, charIndex: 0, align: 'left' }]
  const textOutput = { mode: 'digits', digitCount: 1, digitAlign: 'left' }
  const blob = serializePlacementsColumn(placements, textOutput)
  assert.equal(typeof blob, 'object')
  const parsed = parsePlacementsColumn(blob)
  assert.equal(parsed.textOutput?.mode, 'digits')
  assert.equal(parsed.placements.length, 1)
})

test('digits: 개별 칸 출력', () => {
  const field = normalizeFieldSpec({
    fieldKey: 'test_ssn',
    label: '합성번호',
    fieldType: 'text',
    required: false,
    orderIndex: 0,
    textOutput: { mode: 'digits', digitCount: 4, digitAlign: 'left' },
    placements: [
      { page: 0, x: 10, y: 10, charIndex: 0, align: 'left' },
      { page: 0, x: 20, y: 10, charIndex: 1, align: 'left' },
      { page: 0, x: 30, y: 10, charIndex: 2, align: 'left' },
      { page: 0, x: 40, y: 10, charIndex: 3, align: 'left' },
    ],
  })
  const value = '0012'
  assert.equal(resolvePlacementStampText(value, field, field.placements[0]), '0')
  assert.equal(resolvePlacementStampText(value, field, field.placements[3]), '2')
  const short = '12'
  assert.equal(resolvePlacementStampText(short, field, field.placements[0]), '1')
  assert.equal(resolvePlacementStampText(short, field, field.placements[1]), '2')
  assert.equal(resolvePlacementStampText(short, field, field.placements[2]), '')
})

test('digits: 오른쪽 정렬·선행 0', () => {
  const field = normalizeFieldSpec({
    fieldKey: 'acct',
    label: '계좌',
    fieldType: 'text',
    required: false,
    orderIndex: 0,
    textOutput: { mode: 'digits', digitCount: 5, digitAlign: 'right' },
    placements: [0, 1, 2, 3, 4].map((i) => ({
      page: 0,
      x: 10 + i * 10,
      y: 10,
      charIndex: i,
      align: 'left',
    })),
  })
  assert.equal(resolvePlacementStampText('123', field, field.placements[0]), '')
  assert.equal(resolvePlacementStampText('123', field, field.placements[2]), '1')
  assert.equal(resolvePlacementStampText('00123', field, field.placements[4]), '3')
})

test('segments: 주민 앞6·뒤7 (숫자만)', () => {
  const field = normalizeFieldSpec({
    fieldKey: 'rrn',
    label: '주민',
    fieldType: 'text',
    required: false,
    orderIndex: 0,
    textOutput: { mode: 'segments', segmentPreset: 'ssn' },
    placements: [
      { page: 0, x: 1, y: 1, sliceStart: 0, sliceEnd: 6, align: 'left' },
      { page: 0, x: 2, y: 1, sliceStart: 6, sliceEnd: 13, align: 'left' },
    ],
  })
  const digits = '1111112222222'
  assert.equal(resolvePlacementStampText(digits, field, field.placements[0]), '111111')
  assert.equal(resolvePlacementStampText(digits, field, field.placements[1]), '2222222')
})

test('segments: datePart + charIndex 한 글자', () => {
  const field = normalizeFieldSpec({
    fieldKey: 'acc_dt',
    label: '사고일시',
    fieldType: 'text',
    required: false,
    orderIndex: 0,
    textOutput: { mode: 'segments', valueKind: 'datetime' },
    placements: [
      { page: 0, x: 1, y: 1, datePart: 'year', charIndex: 0, align: 'center' },
      { page: 0, x: 2, y: 1, datePart: 'year', charIndex: 3, align: 'center' },
    ],
  })
  assert.equal(resolvePlacementStampText('2025-12-02T14:35', field, field.placements[0]), '2')
  assert.equal(resolvePlacementStampText('2025-12-02T14:35', field, field.placements[1]), '5')
})

test('segments: yearDigits 2 연도만 2자리', () => {
  const field = normalizeFieldSpec({
    fieldKey: 'written',
    label: '작성일',
    fieldType: 'text',
    required: false,
    orderIndex: 0,
    textOutput: { mode: 'segments', yearDigits: 2 },
    placements: [{ page: 0, x: 1, y: 1, datePart: 'year', align: 'left' }],
  })
  assert.equal(resolvePlacementStampText('2025-12-02', field, field.placements[0]), '25')
})

test('segments: 날짜 연월일', () => {
  const field = normalizeFieldSpec({
    fieldKey: 'acc_date',
    label: '사고일',
    fieldType: 'text',
    required: false,
    orderIndex: 0,
    textOutput: { mode: 'segments' },
    placements: [
      { page: 0, x: 1, y: 1, datePart: 'year', align: 'left' },
      { page: 0, x: 2, y: 1, datePart: 'month', align: 'left' },
      { page: 0, x: 3, y: 1, datePart: 'day', align: 'left' },
    ],
  })
  assert.equal(resolvePlacementStampText('2025-03-09', field, field.placements[0]), '2025')
  assert.equal(resolvePlacementStampText('2025-03-09', field, field.placements[1]), '03')
  assert.equal(resolvePlacementStampText('2025-03-09', field, field.placements[2]), '09')
})

test('validateTextOutputRuntimeValue: 초과 길이 거부', () => {
  const cfg = normalizeTextOutput({ mode: 'digits', digitCount: 4, digitAlign: 'left' })
  const r = validateTextOutputRuntimeValue('12345', cfg)
  assert.equal(r.ok, false)
})

test('validateTextOutputRuntimeValue: 앞자리 0 보존', () => {
  const cfg = normalizeTextOutput({ mode: 'digits', digitCount: 10, digitAlign: 'left' })
  const r = validateTextOutputRuntimeValue('0012345678', cfg)
  assert.equal(r.ok, true)
  assert.equal(r.normalized, '0012345678')
})

test('normalizeFieldSpecList: digits 칸 수 불일치 거부', () => {
  assert.throws(
    () =>
      normalizeFieldSpec({
        fieldKey: 'bad_digits',
        label: '오류',
        fieldType: 'text',
        required: false,
        orderIndex: 0,
        textOutput: { mode: 'digits', digitCount: 3, digitAlign: 'left' },
        placements: [
          { page: 0, x: 1, y: 1, charIndex: 0, align: 'left' },
          { page: 0, x: 2, y: 1, charIndex: 1, align: 'left' },
        ],
      }),
    /placement 3개가 필요/,
  )
})

test('segments: 시간 시·분', () => {
  const field = normalizeFieldSpec({
    fieldKey: 'acc_time',
    label: '시간',
    fieldType: 'text',
    required: false,
    orderIndex: 0,
    textOutput: { mode: 'segments' },
    placements: [
      { page: 0, x: 1, y: 1, datePart: 'hour', align: 'left' },
      { page: 0, x: 2, y: 1, datePart: 'minute', align: 'left' },
    ],
  })
  assert.equal(resolvePlacementStampText('2025-12-02 14:35:00', field, field.placements[0]), '14')
  assert.equal(resolvePlacementStampText('20251202143500', field, field.placements[1]), '35')
})

test('segments: 파트 파싱 실패 시 빈 문자열', () => {
  const field = normalizeFieldSpec({
    fieldKey: 'd',
    label: 'd',
    fieldType: 'text',
    required: false,
    orderIndex: 0,
    textOutput: { mode: 'segments' },
    placements: [{ page: 0, x: 1, y: 1, datePart: 'year', align: 'left' }],
  })
  assert.equal(resolvePlacementStampText('invalid', field, field.placements[0]), '')
})

test('PUT 검증: segments placement 메타 누락 거부', () => {
  assert.throws(
    () =>
      normalizeFieldSpec({
        fieldKey: 'seg_bad',
        label: '구간',
        fieldType: 'text',
        required: false,
        orderIndex: 0,
        textOutput: { mode: 'segments' },
        placements: [{ page: 0, x: 1, y: 1, align: 'left' }],
      }),
    /sliceStart\/sliceEnd, datePart, charIndex/,
  )
})

test('계좌 10칸 우측·좌측 정렬', () => {
  const mk = (align) =>
    normalizeFieldSpec({
      fieldKey: 'acct',
      label: '계좌',
      fieldType: 'text',
      required: false,
      orderIndex: 0,
      textOutput: { mode: 'digits', digitCount: 10, digitAlign: align },
      placements: Array.from({ length: 10 }, (_, i) => ({
        page: 0,
        x: 10 + i * 10,
        y: 10,
        charIndex: i,
        align: 'center',
      })),
    })
  const val = '0012345678'
  const right = mk('right')
  assert.equal(resolvePlacementStampText(val, right, right.placements[0]), '0')
  assert.equal(resolvePlacementStampText(val, right, right.placements[9]), '8')
  const shortRight = mk('right')
  assert.equal(resolvePlacementStampText('123', shortRight, shortRight.placements[0]), '')
  assert.equal(resolvePlacementStampText('123', shortRight, shortRight.placements[7]), '1')
  assert.equal(resolvePlacementStampText('123', shortRight, shortRight.placements[9]), '3')
  const left = mk('left')
  assert.equal(resolvePlacementStampText(val, left, left.placements[0]), '0')
  assert.equal(resolvePlacementStampText(val, left, left.placements[9]), '8')
})
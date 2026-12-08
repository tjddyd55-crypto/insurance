import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  createAiSmsGroupPreviewToken,
  verifyAiSmsGroupPreviewToken,
} from './aiSmsGroupPreviewToken.js'
import {
  collectDescendingIdPages,
  partitionSmsCustomersBySendability,
  resolveAiSmsGroupSaveCustomerIds,
  sendableIdsForPreviewToken,
} from './aiSmsGroupSendableSelection.js'

const ENV = { SMS_AI_GROUP_PREVIEW_SECRET: 'test-secret' }

function customer(id, canSend, blockedReason = null) {
  return { customerId: id, canSend, blockedReason }
}

function mixedHundred() {
  const rows = []
  for (let id = 1; id <= 38; id += 1) {
    rows.push(customer(id, true))
  }
  for (let id = 39; id <= 70; id += 1) {
    rows.push(customer(id, false, 'no_phone'))
  }
  for (let id = 71; id <= 90; id += 1) {
    rows.push(customer(id, false, 'opt_out'))
  }
  for (let id = 91; id <= 100; id += 1) {
    rows.push(customer(id, false, 'invalid_phone'))
  }
  return rows
}

test('customer sms opt-out flag is restricted for AI paths without changing phone eligibility bits', () => {
  const split = partitionSmsCustomersBySendability([
    { customerId: 1, canSend: true, smsOptOut: true },
    { customerId: 2, canSend: true, smsOptOut: false },
  ])
  assert.equal(split.sendableCount, 1)
  assert.equal(split.restrictedCount, 1)
  assert.equal(split.restricted[0].blockedReason, 'customer_sms_opt_out')
})

test('혼합 100명 중 38명 가능, 62명 제한이고 중복 id 는 한 번만 센다', () => {
  const rows = mixedHundred()
  rows.push(customer(1, true))
  rows.push(customer(39, false, 'no_phone'))
  const split = partitionSmsCustomersBySendability(rows)
  assert.equal(split.sendableCount, 38)
  assert.equal(split.restrictedCount, 62)
  assert.equal(split.sendable.length + split.restricted.length, 100)
  assert.ok(split.restricted.every((row) => row.canSend !== true))
  assert.equal(split.restricted.filter((row) => row.blockedReason === 'no_phone').length, 32)
  assert.equal(split.restricted.filter((row) => row.blockedReason === 'opt_out').length, 20)
})

test('미리보기 페이지를 이어 붙여도 전체 id 를 모은다', async () => {
  const all = Array.from({ length: 100 }, (_, index) => 100 - index)
  const pageSize = 20
  const ids = await collectDescendingIdPages(async (cursor, size) => {
    const start = cursor == null ? 0 : all.findIndex((id) => id < cursor)
    if (start < 0) {
      return []
    }
    return all.slice(start, start + size)
  }, pageSize)
  assert.equal(ids.length, 100)
  assert.notEqual(ids.length, pageSize)
  assert.deepEqual(ids.slice(0, 3), [100, 99, 98])
})

test('발송 가능 0명이면 저장 대상이 없다', () => {
  const rows = [customer(1, false, 'no_phone'), customer(2, false, 'opt_out')]
  const split = partitionSmsCustomersBySendability(rows)
  assert.equal(split.sendableCount, 0)
  assert.equal(split.restrictedCount, 2)
  const saved = resolveAiSmsGroupSaveCustomerIds({
    requestedIds: [],
    eligibleById: new Map(),
  })
  assert.equal(saved.ok, false)
  assert.equal(saved.code, 'SMS_AI_GROUP_EMPTY')
  assert.deepEqual(saved.customerIds, [])
})

test('미리보기 토큰은 발송 가능 id 만 담고 조작된 제한 id 를 거부한다', () => {
  const rows = mixedHundred()
  const allowed = sendableIdsForPreviewToken(rows)
  assert.equal(allowed.length, 38)
  assert.equal(allowed.includes(39), false)
  const scope = { userId: 'u1', tenantId: 9 }
  const { token } = createAiSmsGroupPreviewToken({ ...scope, customerIds: allowed }, ENV)
  const tampered = verifyAiSmsGroupPreviewToken(
    token,
    { ...scope, customerIds: [1, 39] },
    ENV,
  )
  assert.equal(tampered.ok, false)
  assert.equal(tampered.code, 'PREVIEW_INJECTED_ID')
  const subset = verifyAiSmsGroupPreviewToken(token, { ...scope, customerIds: [1, 2] }, ENV)
  assert.equal(subset.ok, true)
})

test('상태 변화로 제한된 고객과 중복 id 는 저장 목록에 남지 않는다', () => {
  const requested = [1, 1, 2, 3]
  const eligibleById = new Map([
    [1, customer(1, true)],
    [2, customer(2, false, 'opt_out')],
    [3, customer(3, true)],
  ])
  const changed = resolveAiSmsGroupSaveCustomerIds({ requestedIds: requested, eligibleById })
  assert.equal(changed.ok, false)
  assert.equal(changed.code, 'SMS_AI_GROUP_RESTRICTED')
  assert.deepEqual(changed.customerIds, [])
  assert.deepEqual(changed.blockedIds, [2])

  const stillSendable = resolveAiSmsGroupSaveCustomerIds({
    requestedIds: [1, 1, 3, 3],
    eligibleById,
  })
  assert.equal(stillSendable.ok, true)
  assert.deepEqual(stillSendable.customerIds, [1, 3])
})

test('조회되지 않은 고객 id 는 저장하지 않는다', () => {
  const saved = resolveAiSmsGroupSaveCustomerIds({
    requestedIds: [7],
    eligibleById: new Map(),
  })
  assert.equal(saved.ok, false)
  assert.equal(saved.code, 'SMS_AI_GROUP_NOT_ACCESSIBLE')
  assert.deepEqual(saved.customerIds, [])
})

test('수동 그룹 저장은 AI 발송 가능 필터를 쓰지 않는다', () => {
  const manual = readFileSync(new URL('./smsRecipientGroupService.js', import.meta.url), 'utf8')
  assert.equal(manual.includes('aiSmsGroupSendableSelection'), false)
  assert.equal(manual.includes('resolveAiSmsGroupSaveCustomerIds'), false)
  assert.equal(manual.includes('canSend'), false)

  const ai = readFileSync(new URL('./aiSmsRecipientGroupService.js', import.meta.url), 'utf8')
  const createBody = ai.slice(ai.indexOf('export async function createSmsAiRecipientGroup'))
  const recheck = createBody.indexOf('resolveAiSmsGroupSaveCustomerIds')
  const write = createBody.indexOf('createSmsRecipientGroup(')
  assert.ok(recheck > 0)
  assert.ok(write > recheck)
})

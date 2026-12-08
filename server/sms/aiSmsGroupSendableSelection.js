/**
 * AI 문자 그룹의 발송 가능/제한 분리와 저장 ID 결정.
 * 수동 그룹(`smsRecipientGroupService`)은 이 모듈을 쓰지 않는다.
 */

/**
 * id 내림차순 페이지를 이어 붙여 미리보기 한도와 무관하게 전체 id 를 모은다.
 * @param {(cursor: number | null, pageSize: number) => Promise<number[]>} fetchPage
 * @param {number} pageSize
 * @returns {Promise<number[]>}
 */
export async function collectDescendingIdPages(fetchPage, pageSize) {
  const size = Number(pageSize)
  if (!Number.isInteger(size) || size <= 0) {
    throw new Error('invalid_page_size')
  }

  /** @type {number[]} */
  const ids = []
  const seen = new Set()
  /** @type {number | null} */
  let cursor = null

  for (let guard = 0; guard < 100000; guard += 1) {
    const page = await fetchPage(cursor, size)
    if (!Array.isArray(page) || page.length === 0) {
      break
    }

    let added = 0
    for (const raw of page) {
      const id = Number(raw)
      if (!Number.isInteger(id) || id <= 0 || seen.has(id)) {
        continue
      }
      seen.add(id)
      ids.push(id)
      added += 1
    }
    if (added === 0) {
      break
    }

    const nextCursor = Number(page[page.length - 1])
    if (!Number.isInteger(nextCursor) || nextCursor <= 0 || nextCursor === cursor) {
      break
    }
    cursor = nextCursor
    if (page.length < size) {
      break
    }
  }

  return ids
}

/**
 * 기존 `canSend` 판정 결과를 발송 가능/제한으로 나눈다. 같은 customerId 는 한 번만 센다.
 * @param {Array<{ customerId: number; canSend?: boolean }> | null | undefined} customers
 */
function isCustomerSmsOptOut(customer) {
  return customer?.smsOptOut === true || customer?.sms_opt_out === true
}

/**
 * @param {{ customerId: number; canSend?: boolean; blockedReason?: string | null; smsOptOut?: boolean; sms_opt_out?: boolean }} customer
 */
function asRestrictedForAiPath(customer, blockedReason) {
  return {
    ...customer,
    canSend: false,
    blockedReason,
  }
}

export function partitionSmsCustomersBySendability(customers) {
  const seen = new Set()
  /** @type {Array<{ customerId: number; canSend?: boolean }>} */
  const sendable = []
  /** @type {Array<{ customerId: number; canSend?: boolean }>} */
  const restricted = []

  for (const customer of customers ?? []) {
    const id = Number(customer?.customerId)
    if (!Number.isInteger(id) || id <= 0 || seen.has(id)) {
      continue
    }
    seen.add(id)
    if (isCustomerSmsOptOut(customer)) {
      restricted.push(asRestrictedForAiPath(customer, 'customer_sms_opt_out'))
      continue
    }
    if (customer.canSend === true) {
      sendable.push(customer)
    } else {
      restricted.push(customer)
    }
  }

  return {
    sendable,
    restricted,
    sendableCount: sendable.length,
    restrictedCount: restricted.length,
  }
}

/**
 * 미리보기 토큰에 넣을 id. 발송 가능 고객만 허용한다.
 * @param {Array<{ customerId: number; canSend?: boolean }> | null | undefined} customers
 * @returns {number[]}
 */
export function sendableIdsForPreviewToken(customers) {
  return partitionSmsCustomersBySendability(customers).sendable.map((customer) => customer.customerId)
}

/**
 * 저장 직전 재검사. 제한·누락·빈 목록이면 저장 id 를 비운다.
 * @param {{
 *   requestedIds: number[];
 *   eligibleById: Map<number, { customerId: number; canSend?: boolean }>;
 * }} input
 */
export function resolveAiSmsGroupSaveCustomerIds(input) {
  /** @type {number[]} */
  const requested = []
  const seen = new Set()
  for (const raw of input.requestedIds ?? []) {
    const id = Number(raw)
    if (!Number.isInteger(id) || id <= 0 || seen.has(id)) {
      continue
    }
    seen.add(id)
    requested.push(id)
  }

  if (requested.length === 0) {
    return {
      ok: false,
      code: 'SMS_AI_GROUP_EMPTY',
      customerIds: [],
      blockedIds: [],
      missingIds: [],
    }
  }

  /** @type {number[]} */
  const customerIds = []
  /** @type {number[]} */
  const blockedIds = []
  /** @type {number[]} */
  const missingIds = []

  for (const id of requested) {
    const row = input.eligibleById.get(id)
    if (!row) {
      missingIds.push(id)
      continue
    }
    if (row.canSend !== true) {
      blockedIds.push(id)
      continue
    }
    customerIds.push(id)
  }

  if (missingIds.length > 0) {
    return {
      ok: false,
      code: 'SMS_AI_GROUP_NOT_ACCESSIBLE',
      customerIds: [],
      blockedIds,
      missingIds,
    }
  }
  if (blockedIds.length > 0) {
    return {
      ok: false,
      code: 'SMS_AI_GROUP_RESTRICTED',
      customerIds: [],
      blockedIds,
      missingIds,
    }
  }

  return {
    ok: true,
    code: 'OK',
    customerIds,
    blockedIds: [],
    missingIds: [],
  }
}

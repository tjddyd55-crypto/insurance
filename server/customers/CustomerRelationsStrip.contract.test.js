/**
 * Contract guards for CustomerRelationsStrip — avoids ReferenceError regressions
 * and keeps legacy 1:1 relations separate from family groups.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const dir = dirname(fileURLToPath(import.meta.url))
const stripPath = join(dir, '../../src/features/customers/components/CustomerRelationsStrip.tsx')
const legacyPath = join(
  dir,
  '../../src/features/customers/components/LegacyCustomerRelationsSection.tsx',
)
const groupsPath = join(
  dir,
  '../../src/features/customers/components/CustomerRelationGroupsSection.tsx',
)
const apiPath = join(dir, '../../src/features/customers/api/customerExtraApi.ts')

const strip = readFileSync(stripPath, 'utf8')
const legacy = readFileSync(legacyPath, 'utf8')
const groups = readFileSync(groupsPath, 'utf8')
const api = readFileSync(apiPath, 'utf8')

test('strip composes Legacy and Groups sections without mixing APIs', () => {
  assert.match(strip, /LegacyCustomerRelationsSection/)
  assert.match(strip, /CustomerRelationGroupsSection/)
  assert.equal(strip.includes('createCustomerRelation('), false)
  assert.equal(strip.includes('createCustomerRelationGroup('), false)
})

test('onOpenCustomer is a required Props field on strip', () => {
  assert.match(strip, /onOpenCustomer:\s*\(id:\s*number,\s*name\?:\s*string\)\s*=>\s*void/)
})

test('legacy link uses createCustomerRelation(token, customerId, relatedCustomerId:number)', () => {
  assert.match(
    legacy,
    /await createCustomerRelation\(\s*token,\s*customerId,\s*relatedCustomerId\s*\)/,
  )
  assert.equal(legacy.includes('{ relatedCustomerId:'), false)
  assert.equal(legacy.includes('createCustomerRelationGroup'), false)
  assert.equal(legacy.includes('가족 그룹을 권장'), false)
})

test('strip header labels use 개별 연결 (not 기존 연결)', () => {
  assert.match(strip, /개별 연결/)
  assert.match(strip, /<CustomerRelationGroupsSection/)
  assert.match(groups, /가족 그룹 만들기/)
  assert.equal(strip.includes('기존 연결'), false)
  assert.match(groups, /<FormButton\s+htmlType="button"\s+variant="secondary"\s+size="sm"\s+onClick=\{\(\) => setCreateOpen\(true\)\}\s*>\s*\+ 가족 그룹 만들기/)
})

test('legacy section title is 개별 연결', () => {
  assert.match(legacy, /customer-relations-legacy__title/)
  assert.match(legacy, />개별 연결</)
  assert.equal(legacy.includes('>기존 연결<'), false)
})

test('groups create success reloads groups only before closing modal', () => {
  assert.match(groups, /await loadGroups\(\)/)
  assert.match(groups, /await loadGroups\(\)\s+setNotice\([^\n]+\)\s+setCreateOpen\(false\)/)
  assert.equal(groups.includes('loadCustomers'), false)
  assert.equal(groups.includes('window.location'), false)
  assert.equal(groups.includes('CUSTOMERS_LIST_REFRESH'), false)
})

test('legacy modal title remains 고객 검색 후 연결', () => {
  assert.match(legacy, /고객 검색 후 연결/)
  assert.match(legacy, /CustomerRelationSearchResultList/)
  assert.match(legacy, /CustomerRelationSearchField/)
})

test('legacy and groups reuse shared search result list', () => {
  assert.match(groups, /CustomerRelationSearchResultList/)
  assert.match(groups, /CustomerRelationSearchField/)
  assert.equal(groups.includes('customer-relation-group-picker__selected-name'), false)
})

test('shared search list exposes PC table columns', () => {
  const sharedPath = join(
    dir,
    '../../src/features/customers/components/CustomerRelationSearchResultList.tsx',
  )
  const shared = readFileSync(sharedPath, 'utf8')
  assert.match(shared, /related-list--pc/)
  assert.match(shared, /이름/)
  assert.match(shared, /생년월일/)
  assert.match(shared, /연락처/)
})

test('legacy chip click uses onOpenCustomer prop', () => {
  assert.match(legacy, /onOpenCustomer\(r\.relatedCustomerId,\s*r\.relatedName\)/)
})

test('groups section does not call legacy relations POST', () => {
  assert.equal(groups.includes('createCustomerRelation('), false)
  assert.match(groups, /createCustomerRelationGroup/)
  assert.match(groups, /CustomerRelationLabelField/)
})

test('group member click uses onOpenCustomer prop', () => {
  assert.match(groups, /onOpenCustomer\(m\.customerId,\s*m\.name\)/)
})

test('groups create omits memo UI and payload memo field', () => {
  assert.equal(groups.includes('createMemo'), false)
  assert.equal(groups.includes('setCreateMemo'), false)
  assert.equal(groups.includes('>메모<'), false)
  assert.equal(groups.includes('memo: createMemo'), false)
  assert.match(groups, /groupType:\s*'FAMILY'/)
  assert.match(groups, /members:\s*pendingMembers\.map/)
  assert.match(groups, /canCreateGroup/)
  assert.match(groups, /customer-relation-group-compose/)
  assert.equal(groups.includes('customer-relation-group-create__scroll'), false)
  assert.match(groups, /customer-relation-group-modal--create/)
})

test('relation modal search results do not flex-shrink away', () => {
  const cssPath = join(dir, '../../src/features/customers/customer-relations-mobile-ui.css')
  const css = readFileSync(cssPath, 'utf8')
  assert.match(
    css,
    /\.customer-relations-modal__results\s*\{[^}]*flex:\s*0\s+0\s+auto/s,
  )
  assert.match(
    css,
    /\.customer-relations-modal__results\s*\{[^}]*max-height:\s*240px/s,
  )
  // #86~#89 SSOT: __scroll 래퍼 없음, --create 는 결과 목록만 내부 스크롤
  assert.equal(css.includes('customer-relation-group-create__scroll'), false)
  assert.match(
    css,
    /customer-relation-group-modal--create\s+\.customer-relations-modal__results\s*\{[^}]*flex:\s*1 1 auto[^}]*min-height:\s*0[^}]*overflow-y:\s*auto/s,
  )
})

test('customerExtraApi createCustomerRelation body is { relatedCustomerId }', () => {
  assert.match(api, /JSON\.stringify\(\{\s*relatedCustomerId\s*\}\)/)
  assert.match(
    api,
    /export async function createCustomerRelation\(\s*token:\s*string,\s*customerId:\s*number,\s*relatedCustomerId:\s*number,/,
  )
})

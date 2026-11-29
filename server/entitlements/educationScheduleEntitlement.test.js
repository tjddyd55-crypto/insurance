import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { evaluateApiFeatureAccess, isEducationScheduleReadApiPath } from './featureApiPolicy.js'
import { evaluateFeatureAccess, FEATURE_KEYS } from './featureEntitlementPolicy.js'

const FREE_GENERAL = { hasActivePaidAccess: false, isGaMember: false }
const ACTIVE_GENERAL = { hasActivePaidAccess: true, isGaMember: false }
const FREE_GA = { hasActivePaidAccess: false, isGaMember: true }
const ACTIVE_GA = { hasActivePaidAccess: true, isGaMember: true }
const ID = '9c0516e0-7627-4916-bb2d-8fce867b75b2'

describe('education schedule billing entitlement', () => {
  it('classifies only monthly and item GET paths as read APIs', () => {
    assert.equal(isEducationScheduleReadApiPath('/api/education-schedules'), true)
    assert.equal(isEducationScheduleReadApiPath('/api/education-schedules/'), true)
    assert.equal(isEducationScheduleReadApiPath(`/api/education-schedules/${ID}`), true)
    assert.equal(isEducationScheduleReadApiPath('/api/education-schedules/ai/analyze'), false)
    assert.equal(isEducationScheduleReadApiPath('/api/education-schedules/ai/parse-text'), false)
    assert.equal(isEducationScheduleReadApiPath('/api/education-schedules/bulk'), false)
    assert.equal(isEducationScheduleReadApiPath('/api/education-schedules/ai'), false)
    assert.equal(isEducationScheduleReadApiPath('/api/customers'), false)
  })

  it('GET monthly/item is allowed for unpaid GA members and blocked for public accounts', () => {
    for (const path of ['/api/education-schedules', `/api/education-schedules/${ID}`]) {
      assert.equal(evaluateApiFeatureAccess(path, FREE_GA, 'GET').allowed, true)
      assert.equal(evaluateApiFeatureAccess(path, ACTIVE_GA, 'GET').allowed, true)
      assert.equal(evaluateApiFeatureAccess(path, FREE_GENERAL, 'GET').allowed, false)
      assert.equal(evaluateApiFeatureAccess(path, FREE_GENERAL, 'GET').reason, 'ga_required')
      assert.equal(evaluateApiFeatureAccess(path, ACTIVE_GENERAL, 'GET').allowed, false)
      assert.equal(evaluateApiFeatureAccess(path, ACTIVE_GENERAL, 'GET').reason, 'ga_required')
    }
  })

  it('write and analyze paths stay paid for unpaid GA members', () => {
    const writes = [
      ['POST', '/api/education-schedules'],
      ['PATCH', `/api/education-schedules/${ID}`],
      ['DELETE', `/api/education-schedules/${ID}`],
      ['POST', '/api/education-schedules/ai/analyze'],
      ['POST', '/api/education-schedules/ai/parse-text'],
      ['POST', '/api/education-schedules/bulk'],
    ]
    for (const [method, path] of writes) {
      const verdict = evaluateApiFeatureAccess(path, FREE_GA, method)
      assert.equal(verdict.allowed, false, `${method} ${path}`)
      assert.equal(verdict.reason, 'paid_required', `${method} ${path}`)
    }
  })

  it('omitting method keeps the previous paid default (no accidental write exemption)', () => {
    const verdict = evaluateApiFeatureAccess('/api/education-schedules', FREE_GA)
    assert.equal(verdict.allowed, false)
    assert.equal(verdict.reason, 'paid_required')
  })

  it('feature policy: unpaid GA can view, unpaid public cannot, paid is not required', () => {
    assert.equal(evaluateFeatureAccess(FEATURE_KEYS.EDUCATION_SCHEDULE, FREE_GA).allowed, true)
    assert.equal(evaluateFeatureAccess(FEATURE_KEYS.EDUCATION_SCHEDULE, FREE_GENERAL).allowed, false)
    assert.equal(evaluateFeatureAccess(FEATURE_KEYS.EDUCATION_SCHEDULE, FREE_GENERAL).reason, 'ga_required')
    assert.deepEqual(evaluateFeatureAccess(FEATURE_KEYS.EDUCATION_SCHEDULE, FREE_GENERAL).badges, ['GA 전용'])
  })
})

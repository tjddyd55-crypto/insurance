import assert from 'node:assert/strict'
import test from 'node:test'

import { applyAiSmsGroupMedicalFilter } from './applyAiSmsGroupMedicalFilter.js'

const scope = { userId: 'agent-1', tenantId: 7 }

test('applyAiSmsGroupMedicalFilter는 scope로 로드된 고객만 병력 분류한다', async () => {
  const executor = {
    query: async (sql, params) => {
      assert.match(String(sql), /c\.user_id = \$1/)
      assert.equal(params[0], scope.userId)
      assert.equal(params[1], scope.tenantId)
      const ids = params[2]
      assert.deepEqual(ids.sort((a, b) => a - b), [1, 2, 99])
      return {
        rows: [
          { id: 1, notes: {}, medical: '' },
          { id: 2, notes: { treatmentHistoryNote: '고혈압' }, medical: '' },
        ],
      }
    },
  }

  const partitioned = await applyAiSmsGroupMedicalFilter(executor, scope, [1, 2, 99])

  assert.deepEqual(partitioned.notRecordedIds, [1])
  assert.deepEqual(partitioned.needsReviewIds, [])
  assert.equal(partitioned.recordedCount, 1)
  assert.equal(partitioned.medicalClassificationCounts.notRecorded, 1)
  assert.equal(partitioned.medicalClassificationCounts.recordedExcluded, 1)
})
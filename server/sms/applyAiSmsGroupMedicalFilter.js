import {
  classifyCustomerMedicalHistoryRecord,
  MEDICAL_HISTORY_RECORD,
} from './classifyCustomerMedicalHistoryRecord.js'
import { loadCustomerMedicalHistoryRows } from './loadCustomerMedicalHistoryRows.js'

/**
 * @param {import('pg').Pool | import('pg').PoolClient} pool
 * @param {number[]} candidateIds
 */
export async function applyAiSmsGroupMedicalFilter(pool, candidateIds) {
  const rows = await loadCustomerMedicalHistoryRows(pool, candidateIds)
  const notRecorded = []
  const needsReview = []
  const recordedExcluded = []

  for (const row of rows) {
    const { kind } = classifyCustomerMedicalHistoryRecord(row)
    if (kind === MEDICAL_HISTORY_RECORD.NOT_RECORDED) {
      notRecorded.push(row.id)
    } else if (kind === MEDICAL_HISTORY_RECORD.NEEDS_REVIEW) {
      needsReview.push(row.id)
    } else {
      recordedExcluded.push(row.id)
    }
  }

  return {
    notRecordedIds: notRecorded,
    needsReviewIds: needsReview,
    recordedCount: recordedExcluded.length,
    medicalClassificationCounts: {
      notRecorded: notRecorded.length,
      needsReview: needsReview.length,
      recordedExcluded: recordedExcluded.length,
    },
  }
}
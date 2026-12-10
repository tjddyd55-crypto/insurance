export type AiRecurringScheduleType =
  | 'daily'
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'every_n_days'
  | 'every_n_weeks'

export type AiRecurringSendMode = 'auto' | 'confirm'
export type AiRecurringGenerationMode = 'keyword' | 'reference' | 'mixed'
export type AiRecurringKeywordMode = 'rotate' | 'combine'
import type { SmsCustomerContractScope } from './smsBulkRecipient.types'

export type AiRecurringTargetType = 'manual_group' | 'ai_group' | 'all_sendable'

export type AiRecurringConfig = {
  keywords: string[]
  keywordMode: AiRecurringKeywordMode
  style: string
  length: string
  extraInstructions?: string | null
  scheduleType: AiRecurringScheduleType
  sendTime: string
  weekdays: number[]
  monthDay: number
  intervalN: number
  anchorStartDate: string
  startDate: string
  endDate: string | null
  sendMode: AiRecurringSendMode
  generationMode: AiRecurringGenerationMode
  referencePeriodDays: number | null
  targetType: AiRecurringTargetType
  contractStatus?: SmsCustomerContractScope
  groupId: number | null
  senderNumberId: number
  occurrenceIndex: number
}

export type AiRecurringPinnedNextOccurrence = {
  pinnedAt: string | null
  bodyPreview: string
}

export type AiRecurringRule = {
  id: number
  ruleName: string
  triggerType: 'AI_RECURRING'
  isActive: boolean
  sendTime: string
  messageBody: string
  createdAt: string
  updatedAt: string
  aiRecurring: AiRecurringConfig
  pinnedNextOccurrence: AiRecurringPinnedNextOccurrence | null
  nextScheduledAt: string | null
  lastRunAt: string | null
  lastRunStatus: string | null
}

export type AiReferenceMaterial = {
  id: number
  insurer: string
  product: string
  topic: string
  category: string | null
  keywords: string[]
  summary: string
  customerUsableInfo: string
  status: string
  effectiveFrom: string | null
  effectiveTo: string | null
  normalizedText: string
  needsReviewReason: string | null
  createdAt: string
  updatedAt: string
}

export type AiRecurringPreview = {
  ok: boolean
  previewOnly: boolean
  messageBody: string
  keywords: string[]
  messageType: 'SMS' | 'LMS'
  byteLength: number
  charCount?: number
  estimatedCostUnits?: number
  estimatedSendUnits?: Array<{ type: 'SMS' | 'LMS'; count: number }>
  estimatedPrice?: number | null
  costNote?: string
  targetCounts?: { matched: number; sendable: number; excluded: number }
  targetError?: { code: string; message: string } | null
  cached?: boolean
  validationOnly?: boolean
  disclaimer?: string
  referenceSources: Array<{ id: number; insurer: string; product: string; topic: string; category?: string | null }>
  generationError: string | null
}

export type AiRecurringOccurrenceHistory = {
  id: number
  ruleName?: string | null
  scheduledAt: string
  executedAt?: string | null
  targetType?: string | null
  targetGroup?: { id: number; name: string; type: string | null } | null
  matchedCount?: number | null
  sendableCount?: number | null
  excludedCount?: number | null
  excludedReasons?: Record<string, number> | null
  keywordsUsed: string[]
  messageBody: string
  aiStatus: string
  failureReason: string | null
  reviewReason?: string | null
  approvalStatus: string
  runId: number | null
  runStatus: string | null
  runMode: string | null
  runOutcomeLabel?: string | null
  runCounts: {
    total: number
    sendable: number
    excluded: number
    success: number
    failed: number
    simulated?: number
    skippedDuplicate?: number
  } | null
  messageType: 'SMS' | 'LMS' | null
  byteLength: number
  estimatedCostUnits: number | null
  referenceSourceIds?: number[]
  referenceSources?: Array<{ id: number; insurer: string; product: string; topic: string; category?: string | null }>
  occurrenceMeta?: Record<string, unknown>
}
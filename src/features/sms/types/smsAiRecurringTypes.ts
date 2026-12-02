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
  groupId: number | null
  senderNumberId: number
  occurrenceIndex: number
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
  nextScheduledAt: string | null
  lastRunAt: string | null
  lastRunStatus: string | null
}

export type AiReferenceMaterial = {
  id: number
  insurer: string
  product: string
  topic: string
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
  disclaimer?: string
  referenceSources: Array<{ id: number; insurer: string; product: string; topic: string }>
  generationError: string | null
}

export type AiRecurringOccurrenceHistory = {
  id: number
  scheduledAt: string
  keywordsUsed: string[]
  messageBody: string
  aiStatus: string
  failureReason: string | null
  approvalStatus: string
  runId: number | null
  runStatus: string | null
  runMode: string | null
  runCounts: {
    total: number
    sendable: number
    excluded: number
    success: number
    failed: number
  } | null
  messageType: 'SMS' | 'LMS' | null
  byteLength: number
  estimatedCostUnits: number | null
}
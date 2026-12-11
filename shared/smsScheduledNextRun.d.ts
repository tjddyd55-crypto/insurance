export function computeScheduledNextRunAt(input: {
  scheduleType: string
  sendDate?: string | null
  startDate?: string | null
  endDate?: string | null
  sendTime: string
  weekdays?: number[]
  monthDay?: number | null
  enabled?: boolean
}, now?: Date): string | null

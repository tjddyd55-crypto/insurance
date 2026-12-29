import type { ChangeEvent } from 'react'
import type { FaxAdminConfig, FaxAdminResponseData, FaxAdminRow } from './faxAdmin.types'

export type FaxAdminViewProps = {
  ready: boolean
  message: string
  data: FaxAdminResponseData | undefined
  cfg: FaxAdminConfig | undefined
  start: string
  end: string
  gaId: string
  term: string
  rows: FaxAdminRow[]
  totalsParts: string[]
  onStartChange: (value: string) => void
  onEndChange: (value: string) => void
  onGaIdChange: (e: ChangeEvent<HTMLInputElement>) => void
  onTermChange: (e: ChangeEvent<HTMLInputElement>) => void
  onRefresh: () => void
  onSelectToday: () => void
  onSelectThisMonth: () => void
  onSelectLastMonth: () => void
  onConfigChange: (patch: Partial<FaxAdminConfig>) => void
  onSave: () => void
}
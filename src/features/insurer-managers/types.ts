export type InsurerManagerType = 'LIFE' | 'NON_LIFE'

export type InsurerManagerStatus = 'ACTIVE' | 'BLOCKED'

export interface InsurerManager {
  id: string
  /** insurance_company_master.id */
  companyId: number
  gaCode: string
  insurerType: InsurerManagerType
  insurerName: string
  managerName?: string
  username: string
  status: InsurerManagerStatus
  createdAt: string
}

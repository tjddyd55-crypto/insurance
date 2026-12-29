export type FaxAdminConfig = {
  plan: string
  price: number
  freePages: number
  grants: { actor: string; free: number; prepaid: number; limit: number }[]
  enabled: boolean
  unit: number
  monthly: number
  limit: number
  userLimit: number
  rate: number
  blocked: string[]
  sender: string
  scenario: string
  provider: string
  realSend?: boolean
}

export type FaxAdminRow = {
  id: string
  company: string
  case_id: number
  ga_id: number
  actor: string
  pages: number
  sent: number
  status: string
  created_at: string
  reason: string
  estimated: string | null
  confirmed: string | null
  provider: string
}

export type FaxAdminGaTotal = {
  gaId: number
  jobs: number
  success: number
  failed: number
  pages: number
  sent: number
  estimated: string
}

export type FaxAdminResponseData = {
  gaTotals?: FaxAdminGaTotal[]
  gaFilter?: number | null
  balance: string | null
  simulations: {
    month: string
    actor: string
    sent: number
    estimated: string
    free: number
    shortfall: string | null
  }[]
  config: FaxAdminConfig
  rows: FaxAdminRow[]
  available: boolean
  scenarios: string[]
  providers: string[]
  real?: boolean
  gates?: {
    envProvider: string
    envRealSend: boolean
    configRealSend: boolean
    allRealSend: boolean
  }
  connectionStatus?: {
    presence: Record<string, boolean>
    fromNumberConfigured: boolean
    fromMasked?: string | null
    applicationActive: boolean | 'unavailable'
    krWhitelisted: boolean | 'unavailable'
    balance: string
    applicationName: string | null
  } | null
}
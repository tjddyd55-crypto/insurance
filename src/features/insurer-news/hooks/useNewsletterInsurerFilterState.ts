import { useCallback, useEffect, useMemo, useState } from 'react'
import { listCompanyDirectory } from '../../company-registry/api/companyRegistryApi'
import {
  buildCompanyCodeNameMap,
  clearSelectedCompanyCodes,
  partitionDirectoryByLifeNonLife,
  removeSelectedCompanyCode,
  toggleSelectedCompanyCode,
  type NewsletterInsurerFilterCompany,
} from '../utils/newsletterInsurerFilter'

export type NewsletterInsurerFilterDirectoryState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; life: NewsletterInsurerFilterCompany[]; nonLife: NewsletterInsurerFilterCompany[] }
  | { status: 'error' }

export function useNewsletterInsurerFilterState(token: string | null | undefined, enabled: boolean) {
  const [selectedCodes, setSelectedCodes] = useState<Set<string>>(() => new Set())
  const [directoryState, setDirectoryState] = useState<NewsletterInsurerFilterDirectoryState>({ status: 'idle' })

  useEffect(() => {
    if (!enabled || !token?.trim()) {
      setDirectoryState({ status: 'idle' })
      return
    }
    let cancelled = false
    setDirectoryState({ status: 'loading' })
    void (async () => {
      try {
        const rows = await listCompanyDirectory(token)
        if (cancelled) {
          return
        }
        const partitioned = partitionDirectoryByLifeNonLife(rows)
        setDirectoryState({ status: 'ready', ...partitioned })
      } catch {
        if (!cancelled) {
          setDirectoryState({ status: 'error' })
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [enabled, token])

  const codeToName = useMemo(() => {
    if (directoryState.status !== 'ready') {
      return new Map<string, string>()
    }
    return buildCompanyCodeNameMap([...directoryState.life, ...directoryState.nonLife])
  }, [directoryState])

  const toggleCode = useCallback((companyCode: string) => {
    setSelectedCodes((prev) => toggleSelectedCompanyCode(prev, companyCode))
  }, [])

  const removeCode = useCallback((companyCode: string) => {
    setSelectedCodes((prev) => removeSelectedCompanyCode(prev, companyCode))
  }, [])

  const resetSelection = useCallback(() => {
    setSelectedCodes(clearSelectedCompanyCodes())
  }, [])

  return {
    selectedCodes,
    directoryState,
    codeToName,
    toggleCode,
    removeCode,
    resetSelection,
  }
}
import { createContext, useContext, useLayoutEffect, type RefObject } from 'react'

export type DraftDepartureGuard = {
  shouldBlock: () => boolean
  hasPendingSignature: boolean
  save: () => Promise<boolean>
  discard: () => void
}

export const DraftDepartureGuardContext = createContext<RefObject<DraftDepartureGuard | null> | null>(null)

export function useDraftDepartureGuard(guard: DraftDepartureGuard) {
  const registration = useContext(DraftDepartureGuardContext)
  useLayoutEffect(() => {
    if (!registration) return
    registration.current = guard
    return () => {
      if (registration.current === guard) registration.current = null
    }
  }, [registration, guard])
}

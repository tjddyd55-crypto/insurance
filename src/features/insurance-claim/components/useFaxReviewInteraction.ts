import { createContext, useContext } from 'react'
import type { FaxPanelInteraction } from './useFaxPanelInteraction'

export const FaxReviewInteractionContext = createContext<FaxPanelInteraction | null>(null)

export function useFaxReviewInteraction(): FaxPanelInteraction | null {
  return useContext(FaxReviewInteractionContext)
}
import type { ReactNode } from 'react'

import type { MaterialShareClientSettings, MaterialShareListItem } from '../../api'
import type { MaterialSharesPageState } from '../../hooks/useMaterialSharesPageState'

export type MaterialSharesViewProps = {
  state: MaterialSharesPageState
  token: string | null
  settings: MaterialShareClientSettings | null
  onCopyUrl: (item: MaterialShareListItem) => void
  onPreview: (item: MaterialShareListItem) => void
  onDelete: (item: MaterialShareListItem) => Promise<void>
  confirmDialog: ReactNode
}
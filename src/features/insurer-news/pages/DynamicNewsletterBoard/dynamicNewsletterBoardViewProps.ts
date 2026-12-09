import type { ReactNode } from 'react'
import type { NewsletterBoard, NewsletterItem } from '../../types'

export type DynamicNewsletterBoardViewProps = {
  boardSlug: string
  board: NewsletterBoard | null
  items: NewsletterItem[]
  error: string
  loading: boolean
  searchQuery: string
  onSearchQueryChange: (value: string) => void
  openPathPrefix: string
  noSearchResults: boolean
  adminPanel?: ReactNode
  onEditPost?: (id: string) => void
}

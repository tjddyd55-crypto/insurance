import { useRef, useState } from 'react'
import NewsDetailViewerModal from '../../../../components/news-detail-viewer/NewsDetailViewerModal'
import {
  NEWS_DETAIL_VIEWER_ZOOM_STEP,
  clampNewsDetailViewerZoom,
} from '../../../../components/news-detail-viewer/newsDetailViewerZoom'
import { FormInput } from '../../../../components/form'
import { useAuth } from '../../../auth/AuthProvider'
import {
  buildInsurerNewsDetailHeroDownloadUrl,
  InsurerNewsDetailViewerContent,
} from '../../components/InsurerNewsDetailViewerContent'
import { NewsletterList } from '../../components/NewsletterList'
import { NewsletterViewerHeaderActions } from '../../components/NewsletterViewerHeaderActions'
import {
  getNewsletterDetail,
  getNewsletterDetailForInsurerManager,
} from '../../services/insurerNews.service'
import { loadNewsletterSourceDetail } from '../../services/newsletterCollections.service'
import type { NewsletterDetail, NewsletterItem } from '../../types'
import type { InsurerManagerNewsListViewProps } from './insurerManagerNewsListViewProps'

const ZOOM_STEP = NEWS_DETAIL_VIEWER_ZOOM_STEP

/**
 * [PC 전용 View] 원수사 소식지 목록 — 데스크톱.
 *
 * 책임: 목록 마크업 + 아이템 클릭 시 "같은 페이지 인라인 모달" 로 상세 표시.
 *   - PC 는 화면 폭이 충분하므로 라우트 이동 대신 인라인 모달이 UX 에 유리.
 *   - 상세 조회 state (selectedItem, selectedDetail, loading, error, zoom) 는
 *     여기서만 쓰이므로 container 가 아닌 View 내부에 둔다.
 *   - 상세 API 호출에 필요한 `gaCode` / `companyId` / `token` 는 `useAuth` 로 직접
 *     조달 (props drilling 으로 내려받지 않음).
 *   - `channel` / `fetchScope` 만 container 가 View props 로 주입한다
 *     (여러 호출처마다 다른 값).
 *
 * 요청 경쟁 대응:
 *   사용자가 아이템을 연속 클릭해 여러 번 상세를 여는 경우, 늦게 도착한 응답이
 *   이미 선택이 바뀐 상태를 덮어쓰지 않도록 `openRequestIdRef` 로 응답 유효성을
 *   판별한다 (기존 container 로직을 그대로 이전).
 */
export default function InsurerManagerNewsListPCView({
  items,
  error,
  title,
  emptyMessage,
  channel,
  fetchScope,
  searchQuery,
  onSearchQueryChange,
  noSearchResults,
  noFilterResults,
  onDeleteItem,
  canDeleteItem,
  deleteBusyId,
  deleteNotice,
  collectionsNav,
  renderPcCollectionsToolbar,
  renderDetailCollectionActions,
  collectionEmptyMessage,
}: InsurerManagerNewsListViewProps) {
  const { user, token } = useAuth()
  const gaCode = user?.gaCode ?? ''
  const companyId = user?.companyId

  const [selectedItem, setSelectedItem] = useState<NewsletterItem | null>(null)
  const [selectedDetail, setSelectedDetail] = useState<NewsletterDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [zoom, setZoom] = useState(1)
  const openRequestIdRef = useRef(0)

  const closeDetailModal = () => {
    openRequestIdRef.current += 1
    setSelectedItem(null)
    setSelectedDetail(null)
    setDetailLoading(false)
    setDetailError('')
  }

  const openDetailModal = (id: string) => {
    const picked = items.find((item) => item.id === id) ?? null
    if (!picked) {
      return
    }
    setSelectedItem(picked)
    setSelectedDetail(null)
    setDetailLoading(true)
    setDetailError('')
    setZoom(1)
    const requestId = openRequestIdRef.current + 1
    openRequestIdRef.current = requestId

    void (async () => {
      try {
        const detail =
          fetchScope === 'ga' && picked.boardSlug && (picked.sourceKind === 'GA' || picked.sourceKind === 'PUBLIC')
            ? await loadNewsletterSourceDetail(picked, gaCode, token)
            : fetchScope === 'ga'
            ? await getNewsletterDetail(gaCode, id, token, { channel })
            : await getNewsletterDetailForInsurerManager(token ?? '', gaCode, companyId ?? 0, id, { channel })
        if (openRequestIdRef.current !== requestId) {
          return
        }
        setSelectedDetail(detail)
        if (!detail) {
          setDetailError('소식지 상세를 불러오지 못했습니다.')
        }
      } catch (e) {
        if (openRequestIdRef.current !== requestId) {
          return
        }
        setDetailError(e instanceof Error ? e.message : '소식지 상세를 불러오지 못했습니다.')
      } finally {
        if (openRequestIdRef.current === requestId) {
          setDetailLoading(false)
        }
      }
    })()
  }

  const heroDownloadUrl = buildInsurerNewsDetailHeroDownloadUrl(selectedDetail, selectedItem)
  const canDeleteSelected =
    selectedItem != null && canDeleteItem?.(selectedItem) === true && onDeleteItem != null
  const deleteBusy = Boolean(deleteBusyId && selectedItem && deleteBusyId === selectedItem.id)

  const handleModalDelete = () => {
    if (!selectedItem || !onDeleteItem) {
      return
    }
    void (async () => {
      const deleted = await onDeleteItem(selectedItem)
      if (deleted) {
        closeDetailModal()
      }
    })()
  }

  return (
    <main className="page page--with-back insurer-news-page insurer-news-page--pc user-page">
      <header className="page-header page-header--has-inline-back">
        <div className="page-header__title-row">
          <h1>{title}</h1>
        </div>
      </header>
      {renderPcCollectionsToolbar ? (
        renderPcCollectionsToolbar(
          <FormInput
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder="제목, 내용, 회사명, 날짜 검색"
            aria-label="소식지 검색"
          />,
        )
      ) : (
        <>
          <div className="insurer-news-filters insurer-news-list-searchbar">
            <label className="insurer-news-search insurer-news-searchbar">
              <span className="sr-only">소식지 검색</span>
              <FormInput
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchQueryChange(e.target.value)}
                placeholder="제목, 내용, 회사명, 날짜 검색"
                aria-label="소식지 검색"
              />
            </label>
          </div>
          {collectionsNav}
        </>
      )}
      {error ? <div className="insurer-news-empty">{error}</div> : null}
      {deleteNotice ? (
        <div className="insurer-news-inline-notice" role="status">
          {deleteNotice}
        </div>
      ) : null}
      <NewsletterList
        items={items}
        emptyMessage={collectionEmptyMessage ?? emptyMessage}
        variant="pc"
        showInsurerLogos={channel === 'INSURER'}
        onOpenItem={openDetailModal}
        noSearchResults={noSearchResults}
        noFilterResults={noFilterResults}
      />
      <NewsDetailViewerModal
        open={selectedItem != null}
        onClose={closeDetailModal}
        zoom={zoom}
        onZoomChange={(next) => setZoom(clampNewsDetailViewerZoom(next))}
        onZoomIn={() => setZoom((v) => clampNewsDetailViewerZoom(v + ZOOM_STEP))}
        onZoomOut={() => setZoom((v) => clampNewsDetailViewerZoom(v - ZOOM_STEP))}
        zoomControlVariant="symbols"
        closeLabel="✕"
        loading={detailLoading}
        error={detailError || null}
        ariaLabel={selectedItem?.title ? `소식지 · ${selectedItem.title}` : '소식지 상세'}
        headerActions={
          <NewsletterViewerHeaderActions
            heroDownloadUrl={heroDownloadUrl}
            canDelete={canDeleteSelected}
            onDelete={handleModalDelete}
            deleteBusy={deleteBusy}
            leadingActions={
              selectedItem && renderDetailCollectionActions
                ? renderDetailCollectionActions(selectedItem, closeDetailModal)
                : null
            }
          />
        }
      >
        <InsurerNewsDetailViewerContent zoom={zoom} detail={selectedDetail} item={selectedItem} />
      </NewsDetailViewerModal>
    </main>
  )
}

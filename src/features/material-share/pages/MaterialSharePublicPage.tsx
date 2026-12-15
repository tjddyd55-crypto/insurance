import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'

import { ApiError, resolveApiUrl } from '../../../lib/apiClient'
import { fetchPublicMaterialShare, type PublicMaterialShareItem, type PublicMaterialSharePayload } from '../api'
import { MaterialSharePublicPdfStack } from '../components/MaterialSharePublicPdfStack'
import { isKakaoInAppBrowser } from '../materialShare.utils'
import '../material-share.css'

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ok'; payload: PublicMaterialSharePayload }

function absolutePublicUrl(viewUrl: string): string {
  return viewUrl.startsWith('http') ? viewUrl : resolveApiUrl(viewUrl)
}

function downloadHref(viewUrl: string): string {
  const abs = absolutePublicUrl(viewUrl)
  const join = abs.includes('?') ? '&' : '?'
  return `${abs}${join}download=1`
}

function PublicItemBlock({
  item,
  allowDownload,
}: {
  item: PublicMaterialShareItem
  allowDownload: boolean
}) {
  const showKakaoHint = allowDownload && isKakaoInAppBrowser()

  if (item.kind === 'image') {
    return (
      <figure className="material-share-public-item" data-testid="material-share-public-image">
        <figcaption className="material-share-public-item__name">{item.name}</figcaption>
        <img src={absolutePublicUrl(item.viewUrl)} alt={item.name} loading="lazy" style={{ width: '100%' }} />
        {allowDownload ? (
          <p className="mt-1">
            <a href={downloadHref(item.viewUrl)} data-testid="material-share-download-link">
              다운로드
            </a>
            {showKakaoHint ? (
              <span className="material-share-public-download-hint">
                다운로드가 안 되면 우측 상단 메뉴에서 &apos;다른 브라우저로 열기&apos;를 선택하세요
              </span>
            ) : null}
          </p>
        ) : null}
      </figure>
    )
  }

  if (item.kind === 'html') {
    return (
      <figure className="material-share-public-item" data-testid="material-share-public-html">
        <figcaption className="material-share-public-item__name">{item.name}</figcaption>
        <iframe
          src={absolutePublicUrl(item.viewUrl)}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          loading="lazy"
          title={item.name}
          className="material-share-public-html-frame"
        />
        {allowDownload ? (
          <p className="mt-1">
            <a href={downloadHref(item.viewUrl)} data-testid="material-share-download-link">
              다운로드
            </a>
            {showKakaoHint ? (
              <span className="material-share-public-download-hint">
                다운로드가 안 되면 우측 상단 메뉴에서 &apos;다른 브라우저로 열기&apos;를 선택하세요
              </span>
            ) : null}
          </p>
        ) : null}
      </figure>
    )
  }

  if (item.kind === 'office' && item.status === 'pending') {
    return (
      <p className="material-share-public-status" data-testid="material-share-office-pending">
        문서를 변환하고 있습니다. 잠시 후 다시 열어주세요.
      </p>
    )
  }

  if (item.status === 'failed') {
    return (
      <p className="material-share-public-status" data-testid="material-share-office-failed">
        이 파일은 표시할 수 없습니다. ({item.name})
      </p>
    )
  }

  const pdfUrl = item.pdfUrl ?? item.viewUrl
  return (
    <figure className="material-share-public-item">
      <figcaption className="material-share-public-item__name">{item.name}</figcaption>
      <MaterialSharePublicPdfStack pdfUrl={pdfUrl} title={item.name} />
      {allowDownload ? (
        <p className="mt-1">
          <a href={downloadHref(pdfUrl)} data-testid="material-share-download-link">
            다운로드
          </a>
          {showKakaoHint ? (
            <span className="material-share-public-download-hint">
              다운로드가 안 되면 우측 상단 메뉴에서 &apos;다른 브라우저로 열기&apos;를 선택하세요
            </span>
          ) : null}
        </p>
      ) : null}
    </figure>
  )
}

export default function MaterialSharePublicPage() {
  const { token = '' } = useParams()
  const [state, setState] = useState<LoadState>({ status: 'loading' })

  useEffect(() => {
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex, nofollow'
    document.head.appendChild(meta)
    return () => {
      meta.remove()
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const payload = await fetchPublicMaterialShare(token)
        if (cancelled) return
        setState({ status: 'ok', payload })
        document.title = payload.title?.trim() || '공유 자료'
      } catch (error) {
        if (cancelled) return
        const message =
          error instanceof ApiError && error.status === 404
            ? '자료를 찾을 수 없거나 비공개된 자료입니다.'
            : error instanceof Error
              ? error.message
              : '자료를 불러오지 못했습니다.'
        setState({ status: 'error', message })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [token])

  if (state.status === 'loading') {
    return (
      <div className="material-share-public-page">
        <p className="material-share-public-status">불러오는 중…</p>
      </div>
    )
  }

  if (state.status === 'error') {
    return (
      <div className="material-share-public-page">
        <p className="material-share-public-status">{state.message}</p>
      </div>
    )
  }

  const { payload } = state
  const soloHtml =
    payload.items.length === 1 && payload.items[0]?.kind === 'html' ? payload.items[0] : null

  if (soloHtml) {
    return (
      <div
        className="material-share-public-page material-share-public-page--solo-html"
        data-testid="material-share-public-page"
      >
        <iframe
          src={absolutePublicUrl(soloHtml.viewUrl)}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          title={soloHtml.name}
          className="material-share-public-solo-html-frame"
          data-testid="material-share-public-solo-html"
        />
      </div>
    )
  }

  return (
    <div className="material-share-public-page" data-testid="material-share-public-page">
      <h1 className="material-share-public-page__title">{payload.title}</h1>
      {payload.description ? (
        <p className="material-share-public-page__desc">{payload.description}</p>
      ) : null}
      {payload.items.map((item) => (
        <PublicItemBlock key={item.id} item={item} allowDownload={payload.allowDownload} />
      ))}
      <footer className="material-share-public-footer">ONE FC로 공유된 자료</footer>
    </div>
  )
}
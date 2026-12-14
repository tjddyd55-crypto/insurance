import { useEffect, useMemo, useState, type ReactNode } from 'react'

type Props = {
  token: string
  fetchBlob: () => Promise<Blob>
  alt?: string
  fallback?: ReactNode
  className?: string
}

export default function ClaimAuthBlobImage({ token, fetchBlob, alt = '', className, fallback }: Props) {
  const source = useMemo(() => token ? { fetchBlob } : null, [token, fetchBlob])
  const [preview, setPreview] = useState<{ source: typeof source; url: string } | null>(null)
  const url = preview?.source === source ? preview.url : null

  useEffect(() => {
    if (!source) return
    let cancelled = false
    let objectUrl: string | null = null
    void source.fetchBlob()
      .then((blob) => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(blob)
        setPreview({ source, url: objectUrl })
      })
      .catch(() => {
        if (!cancelled) setPreview(null)
      })
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [source])

  if (!url) {
    return <span className={className} aria-hidden>{fallback}</span>
  }
  return <img src={url} alt={alt} className={className} loading="lazy" onError={() => setPreview(null)} />
}
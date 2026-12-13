import { useEffect, useState, type ReactNode } from 'react'

type Props = {
  token: string
  fetchBlob: () => Promise<Blob>
  alt?: string
  fallback?: ReactNode
  className?: string
}

export default function ClaimAuthBlobImage({ token, fetchBlob, alt = '', className, fallback }: Props) {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    setUrl(null)
    if (!token) return
    let cancelled = false
    let objectUrl: string | null = null
    void fetchBlob()
      .then((blob) => {
        if (cancelled) return
        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      })
      .catch(() => {
        if (!cancelled) setUrl(null)
      })
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [token, fetchBlob])

  if (!url) {
    return <span className={className} aria-hidden>{fallback}</span>
  }
  return <img src={url} alt={alt} className={className} loading="lazy" onError={() => setUrl(null)} />
}
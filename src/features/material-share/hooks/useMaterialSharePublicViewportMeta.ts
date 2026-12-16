import { useEffect } from 'react'

/** Public share viewer allows native pinch-zoom; CRM index.html keeps maximum-scale=1. */
const PUBLIC_VIEWPORT_CONTENT = 'width=device-width, initial-scale=1'

export function useMaterialSharePublicViewportMeta(): void {
  useEffect(() => {
    let meta = document.querySelector('meta[name="viewport"]') as HTMLMetaElement | null
    let created = false
    const previous = meta?.getAttribute('content') ?? null

    if (!meta) {
      meta = document.createElement('meta')
      meta.name = 'viewport'
      document.head.appendChild(meta)
      created = true
    }

    meta.setAttribute('content', PUBLIC_VIEWPORT_CONTENT)

    return () => {
      if (!meta) return
      if (created) {
        meta.remove()
      } else if (previous != null) {
        meta.setAttribute('content', previous)
      }
    }
  }, [])
}
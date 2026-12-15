/** @typedef {'/introduction' | '/introduction/facebook' | '/introduction/install' | '/intodution' | '/intodution/install'} IntroductionPublicPath */

export const INTRODUCTION_PUBLIC_PATHS = /** @type {const} */ ([
  '/introduction',
  '/introduction/facebook',
  '/introduction/install',
  '/intodution',
  '/intodution/install',
])

/**
 * @param {string} pathname
 */
export function normalizeIntroductionPublicPath(pathname) {
  const withoutQuery = String(pathname ?? '').split('?')[0] ?? ''
  const withoutHash = withoutQuery.split('#')[0] ?? withoutQuery
  if (!withoutHash) return '/'
  return withoutHash.length > 1 && withoutHash.endsWith('/')
    ? withoutHash.slice(0, -1)
    : withoutHash
}

/**
 * @param {string | null | undefined} pathname
 */
export function isIntroductionPublicPath(pathname) {
  if (!pathname) return false
  const normalized = normalizeIntroductionPublicPath(pathname)
  return INTRODUCTION_PUBLIC_PATHS.includes(/** @type {IntroductionPublicPath} */ (normalized))
}
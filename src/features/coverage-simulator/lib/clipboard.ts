export { copyTextToClipboard } from '../../../lib/clipboard'

export function canUseWebShare(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function'
}

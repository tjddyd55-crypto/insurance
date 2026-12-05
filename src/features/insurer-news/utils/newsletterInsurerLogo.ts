import type { InsurerSite } from '../../insurer-sites/api/insurerSitesApi'
import type { NewsletterItem } from '../types'

// Only known equivalent insurer names. Never match by a shared group name.
const aliases: Record<string, string> = {
  aia: 'aia생명', aia생명보험: 'aia생명', 에이아이에이생명: 'aia생명', 에이아이에이생명보험: 'aia생명',
  kb손해보험: 'kb손보', db손해보험: 'db손보', 농협손해보험: '농협손보',
  nh농협손해보험: '농협손보', nh농협손보: '농협손보', 롯데손해보험: '롯데손보',
  한화손해보험: '한화손보', 하나손해보험: '하나손보', 라이나손해보험: '라이나손보',
  삼성화재해상보험: '삼성화재', 현대해상화재보험: '현대해상',
  메리츠화재해상보험: '메리츠화재', 흥국화재해상보험: '흥국화재',
  미래에셋생명: '미래에셋', 미래에셋생명보험: '미래에셋',
  nh농협생명: '농협생명', db생명보험: 'db생명', kb라이프생명: 'kb라이프',
  kb라이프생명보험: 'kb라이프', 카디프생명보험: '카디프생명', bnp파리바카디프생명: '카디프생명',
  에이비엘생명: 'abl생명', 아이엠라이프: 'im라이프', 처브라이프생명: '처브생명',
}

function key(name: string): string {
  const normalized = name.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
  return aliases[normalized] ?? normalized
}

export function findNewsletterInsurerLogo(
  item: Pick<NewsletterItem, 'insurerName' | 'newsChannel' | 'sourceKind' | 'boardSlug'>,
  sites: readonly InsurerSite[],
): string | undefined {
  if (item.newsChannel && item.newsChannel !== 'INSURER') return undefined
  if (item.sourceKind && item.sourceKind !== 'INSURER') return undefined
  if (item.boardSlug) return undefined
  const name = key(item.insurerName ?? '')
  if (!name) return undefined
  const matches = sites.filter((site) => site.isActive && key(site.name) === name)
  if (matches.length !== 1) return undefined
  const path = matches[0].logoPath?.trim()
  return path?.startsWith('/') && !path.startsWith('//') ? path : undefined
}

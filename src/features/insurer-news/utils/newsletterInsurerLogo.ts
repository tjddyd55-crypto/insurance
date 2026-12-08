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
  메트라이프생명: '메트라이프',
  신한라이프생명: '신한라이프',
  ibk연금보험: 'ibk연금',
  mg손해보험: 'mg손보',
  예별손해보험: 'mg손보',
  예별손보: 'mg손보',
  '에별솔해(mg)': 'mg손보',
}

/** 설계사이트에 없을 때만 (카테고리, 정규화 key)로 번들 로고를 찾는다. */
const bundleLogoSupplements: Record<'life' | 'non_life', Record<string, string>> = {
  life: {
    // iM supplement has no verified official source; keep the text fallback.
  },
  non_life: {
    라이나손보: '/assets/insurers/lina_insurance.png',
  },
}

/** 원수사 연락처·계정관리 전용 — 사이트 로고(mg_insurance 등)보다 현재 브랜드 로고를 우선한다. */
const currentBrandLogoOverrides: Record<string, string> = {
  mg손보: '/assets/insurers/yebyeol_insurance.png',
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

export type InsurerLogoSiteCategory = 'life' | 'non_life'

/**
 * 연락처·계정관리용 로고 해석. 사이트 매칭을 우선하되, 브랜드 대체·번들 보충을 적용한다.
 * 뉴스레터는 {@link findNewsletterInsurerLogo}만 사용해 동작을 유지한다.
 */
export function resolveInsurerLogoWithSupplements(
  insurerName: string,
  sites: readonly InsurerSite[],
  category: InsurerLogoSiteCategory,
): string | undefined {
  const trimmed = insurerName.trim()
  if (!trimmed) return undefined

  const normalizedKey = key(trimmed)

  const brandOverride = currentBrandLogoOverrides[normalizedKey]
  if (brandOverride) return brandOverride

  const fromSite = findNewsletterInsurerLogo({ insurerName: trimmed }, sites)
  if (fromSite) return fromSite

  return bundleLogoSupplements[category][normalizedKey]
}

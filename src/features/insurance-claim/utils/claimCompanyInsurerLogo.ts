import type { InsurerSite } from '../../insurer-sites/api/insurerSitesApi'

/** 괄호 안 구 브랜드 표기 등을 로고 매칭에서 제외한다. */
export function stripClaimCompanyParenthetical(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim()
}

/** 청구 화면 전용 명칭 정규화(별칭). 연락처·소식지 로직과 분리한다. */
const CLAIM_NAME_ALIASES: Record<string, string> = {
  aia: 'aia생명',
  aia생명보험: 'aia생명',
  에이아이에이생명: 'aia생명',
  에이아이에이생명보험: 'aia생명',
  kb생명: 'kb라이프',
  kb라이프생명: 'kb라이프',
  kb라이프생명보험: 'kb라이프',
  kb손해보험: 'kb손보',
  db손해보험: 'db손보',
  농협손해보험: '농협손보',
  nh농협손해보험: '농협손보',
  nh농협손보: '농협손보',
  nh농협생명: '농협생명',
  롯데손해보험: '롯데손보',
  한화손해보험: '한화손보',
  하나손해보험: '하나손보',
  라이나손해보험: '라이나손보',
  삼성화재해상보험: '삼성화재',
  현대해상화재보험: '현대해상',
  메리츠화재해상보험: '메리츠화재',
  흥국화재해상보험: '흥국화재',
  미래에셋생명: '미래에셋',
  미래에셋생명보험: '미래에셋',
  db생명보험: 'db생명',
  카디프생명보험: '카디프생명',
  bnp파리바카디프생명: '카디프생명',
  에이비엘생명: 'abl생명',
  아이엠라이프: 'im라이프',
  im라이프: 'im라이프',
  dgb생명: 'im라이프',
  처브라이프: '처브생명',
  처브라이프생명: '처브생명',
  메트라이프생명: '메트라이프',
  신한라이프생명: '신한라이프',
  aig손해보험: 'aig손해보험',
  aig손보: 'aig손해보험',
  mg손해보험: 'mg손보',
  예별손해보험: 'mg손보',
  예별손보: 'mg손보',
  '에별솔해(mg)': 'mg손보',
}

function claimLookupKey(name: string): string {
  const stripped = stripClaimCompanyParenthetical(name)
  const normalized = stripped.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
  return CLAIM_NAME_ALIASES[normalized] ?? normalized
}

/**
 * 청구 위저드 34개 보험사 SSOT — 설계사이트 API와 무관하게 번들 로고를 보장한다.
 * AXA손보는 공식 번들이 없어 매핑하지 않는다.
 */
/** 청구 화면 전용 — 구 MG 브랜드명은 예별 로고를 쓴다(사이트 시드의 mg_insurance 보다 우선). */
const CLAIM_BRAND_LOGO_OVERRIDES: Record<string, string> = {
  mg손보: '/assets/insurers/yebyeol_insurance.png',
}

const CLAIM_WIZARD_BUNDLE_BY_KEY: Record<string, string> = {
  abl생명: '/assets/insurers/abl_life.png',
  aia생명: '/assets/insurers/aia_life.png',
  db생명: '/assets/insurers/db_life.png',
  kb라이프: '/assets/insurers/kb_life.png',
  kdb생명: '/assets/insurers/kdb_life.png',
  im라이프: '/assets/insurers/im_life.png',
  교보생명: '/assets/insurers/kyobo_life.png',
  농협생명: '/assets/insurers/nh_life.png',
  동양생명: '/assets/insurers/tongyang_life.png',
  라이나생명: '/assets/insurers/lina_life.png',
  메트라이프: '/assets/insurers/metlife.png',
  미래에셋: '/assets/insurers/mirae_asset_life.png',
  삼성생명: '/assets/insurers/samsung_life.png',
  신한라이프: '/assets/insurers/shinhan_life.png',
  처브생명: '/assets/insurers/chubb_life.png',
  카디프생명: '/assets/insurers/bnp_cardif_life.png',
  푸본현대생명: '/assets/insurers/fubon_hyundai_life.png',
  하나생명: '/assets/insurers/hana_life.png',
  한화생명: '/assets/insurers/hanwha_life.png',
  흥국생명: '/assets/insurers/heungkuk_life.png',
  aig손해보험: '/assets/insurers/aig_insurance.png',
  db손보: '/assets/insurers/db_insurance.png',
  kb손보: '/assets/insurers/kb_insurance.png',
  농협손보: '/assets/insurers/nh_property.png',
  라이나손보: '/assets/insurers/lina_insurance.png',
  롯데손보: '/assets/insurers/lotte_insurance.png',
  메리츠화재: '/assets/insurers/meritz_fire.png',
  삼성화재: '/assets/insurers/samsung_fire.png',
  mg손보: '/assets/insurers/yebyeol_insurance.png',
  하나손보: '/assets/insurers/hana_insurance.png',
  한화손보: '/assets/insurers/hanwha_general.png',
  현대해상: '/assets/insurers/hyundai_marine.png',
  흥국화재: '/assets/insurers/heungkuk_fire.png',
}

const CLAIM_LOGO_EXCLUDED_KEYS = new Set(['axa손보', 'axa손해보험', 'axa손해'])

function findClaimInsurerSiteLogo(
  lookupName: string,
  sites: readonly InsurerSite[],
  category: 'life' | 'non_life',
): string | undefined {
  const normalizedKey = claimLookupKey(lookupName)
  const scopedSites =
    category === 'life'
      ? sites.filter((site) => site.category === 'life' && site.isActive)
      : sites.filter((site) => site.category === 'non_life' && site.isActive)
  const matches = scopedSites.filter((site) => claimLookupKey(site.name) === normalizedKey)
  if (matches.length !== 1) return undefined
  const path = matches[0].logoPath?.trim()
  return path?.startsWith('/') && !path.startsWith('//') ? path : undefined
}

export function resolveClaimCompanyLogoPath(
  companyName: string,
  companyType: string,
  sites: readonly InsurerSite[],
): string | undefined {
  const trimmed = companyName.trim()
  if (!trimmed) return undefined

  const lookupName = stripClaimCompanyParenthetical(trimmed)
  const normalizedKey = claimLookupKey(trimmed)

  if (CLAIM_LOGO_EXCLUDED_KEYS.has(normalizedKey)) {
    return undefined
  }

  const brandOverride = CLAIM_BRAND_LOGO_OVERRIDES[normalizedKey]
  if (brandOverride) return brandOverride

  const category = companyType === 'life' ? 'life' : 'non_life'
  const fromSite = findClaimInsurerSiteLogo(lookupName, sites, category)
  if (fromSite) return fromSite

  return CLAIM_WIZARD_BUNDLE_BY_KEY[normalizedKey]
}

/** 운영 청구 화면 34개 보험사 명칭(검증·테스트용 SSOT). */
export const CLAIM_WIZARD_INSURER_DISPLAY_NAMES = {
  life: [
    'ABL생명',
    'AIA생명',
    'DB생명',
    'KB생명',
    'KDB생명',
    'iM라이프',
    '교보생명',
    '농협생명',
    '동양생명',
    '라이나생명',
    '메트라이프',
    '미래에셋',
    '삼성생명',
    '신한라이프',
    '처브라이프',
    '카디프생명',
    '푸본현대생명',
    '하나생명',
    '한화생명',
    '흥국생명',
  ],
  nonLife: [
    'AIG손보',
    'AXA손보',
    'DB손보',
    'KB손보',
    '농협손보',
    '라이나손보',
    '롯데손보',
    '메리츠화재',
    '삼성화재',
    '예별손해보험(구 MG손해보험)',
    '하나손보',
    '한화손보',
    '현대해상',
    '흥국화재',
  ],
} as const
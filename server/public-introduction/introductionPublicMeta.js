import { escapeHtmlAttr } from '../lib/customerInviteRegistrationPublic.js'
import { buildAbsolutePublicUrl } from '../lib/publicAdvisorPublicMeta.js'

export const INTRODUCTION_PUBLIC_TITLE = 'ONE FC | 보험설계사를 위한 통합 업무 플랫폼'

export const INTRODUCTION_PUBLIC_DESCRIPTION =
  '고객·상담·청구·문자·메모를 한곳에서 관리하는 보험설계사 전용 업무 플랫폼 ONE FC를 소개합니다.'

export const INTRODUCTION_OG_IMAGE_PATH = '/introduction/og/onefc-og.png'

export const INTRODUCTION_OG_IMAGE_ALT =
  'ONE FC 보험설계사 통합 업무 플랫폼 소개 이미지'

const JSON_LD_DESCRIPTION =
  '보험설계사를 위한 고객관리·상담·청구·문자·메모 통합 업무 플랫폼'

/**
 * @param {import('express').Request} req
 */
export function buildIntroductionCanonicalUrl(req) {
  return buildAbsolutePublicUrl(req, '/introduction')
}

/**
 * @param {import('express').Request} req
 */
export function buildIntroductionOgImageUrl(req) {
  return buildAbsolutePublicUrl(req, INTRODUCTION_OG_IMAGE_PATH)
}

/**
 * @param {string} html
 * @param {import('express').Request} req
 */
export function injectIntroductionPublicMeta(html, req) {
  const title = INTRODUCTION_PUBLIC_TITLE
  const description = INTRODUCTION_PUBLIC_DESCRIPTION
  const canonicalUrl = buildIntroductionCanonicalUrl(req)
  const imageUrl = buildIntroductionOgImageUrl(req)

  const t = escapeHtmlAttr(title)
  const d = escapeHtmlAttr(description)
  const url = escapeHtmlAttr(canonicalUrl)
  const img = escapeHtmlAttr(imageUrl)
  const imgAlt = escapeHtmlAttr(INTRODUCTION_OG_IMAGE_ALT)

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'ONE FC',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Android, iOS, Windows',
    description: JSON_LD_DESCRIPTION,
  }
  const jsonLdSafe = JSON.stringify(jsonLd).replace(/</g, '\\u003c')

  const metaBlock = `
    <meta name="description" content="${d}" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" href="${url}" />
    <meta property="og:site_name" content="ONE FC" />
    <meta property="og:title" content="${t}" />
    <meta property="og:description" content="${d}" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${url}" />
    <meta property="og:image" content="${img}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${imgAlt}" />
    <meta property="og:locale" content="ko_KR" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${t}" />
    <meta name="twitter:description" content="${d}" />
    <meta name="twitter:image" content="${img}" />
    <script type="application/ld+json">${jsonLdSafe}</script>
`

  let out = String(html)
    .replace(/<title>[^<]*<\/title>/i, `<title>${t}</title>`)
    .replace(/<meta\s+name=["']description["'][^>]*>/gi, '')
    .replace(/<meta\s+name=["']robots["'][^>]*>/gi, '')
    .replace(/<link\s+rel=["']canonical["'][^>]*>/gi, '')
    .replace(/<meta\s+property=["']og:site_name["'][^>]*>/gi, '')
    .replace(/<meta\s+property=["']og:title["'][^>]*>/gi, '')
    .replace(/<meta\s+property=["']og:description["'][^>]*>/gi, '')
    .replace(/<meta\s+property=["']og:type["'][^>]*>/gi, '')
    .replace(/<meta\s+property=["']og:url["'][^>]*>/gi, '')
    .replace(/<meta\s+property=["']og:image(?::\w+)?["'][^>]*>/gi, '')
    .replace(/<meta\s+property=["']og:locale["'][^>]*>/gi, '')
    .replace(/<meta\s+name=["']twitter:card["'][^>]*>/gi, '')
    .replace(/<meta\s+name=["']twitter:title["'][^>]*>/gi, '')
    .replace(/<meta\s+name=["']twitter:description["'][^>]*>/gi, '')
    .replace(/<meta\s+name=["']twitter:image["'][^>]*>/gi, '')
    .replace(/<script\s+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi, '')

  out = out.replace(/<head>/i, `<head>${metaBlock}`)
  return out
}
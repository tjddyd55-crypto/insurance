import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildIntroductionCanonicalUrl,
  buildIntroductionOgImageUrl,
  injectIntroductionPublicMeta,
  INTRODUCTION_PUBLIC_TITLE,
} from './introductionPublicMeta.js'
import { isIntroductionPublicPath } from './introductionPublicPaths.js'

function makeReq(path = '/introduction') {
  return {
    protocol: 'http',
    path,
    get(name) {
      if (name === 'host') return 'example.com'
      return undefined
    },
    headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'example.com' },
  }
}

test('isIntroductionPublicPath matches introduction and legacy typo paths', () => {
  assert.equal(isIntroductionPublicPath('/introduction'), true)
  assert.equal(isIntroductionPublicPath('/introduction/facebook'), true)
  assert.equal(isIntroductionPublicPath('/introduction/install'), true)
  assert.equal(isIntroductionPublicPath('/intodution'), true)
  assert.equal(isIntroductionPublicPath('/intodution/install'), true)
  assert.equal(isIntroductionPublicPath('/introduction/extra'), false)
  assert.equal(isIntroductionPublicPath('/customers'), false)
})

test('injectIntroductionPublicMeta includes seo, og, twitter, and json-ld without price', () => {
  const html =
    '<html><head><title>App</title><meta name="description" content="old" /></head><body></body></html>'
  const out = injectIntroductionPublicMeta(html, makeReq('/introduction'))
  assert.match(out, new RegExp(`<title>${INTRODUCTION_PUBLIC_TITLE.replace(/[|.]/g, '\\$&')}</title>`))
  assert.match(out, /name="robots" content="index, follow"/)
  assert.match(out, /property="og:site_name" content="ONE FC"/)
  assert.match(out, /property="og:type" content="website"/)
  assert.match(out, /property="og:locale" content="ko_KR"/)
  assert.match(out, /property="og:image:width" content="1200"/)
  assert.match(out, /property="og:image:height" content="630"/)
  assert.match(out, /name="twitter:card" content="summary_large_image"/)
  assert.match(out, /type="application\/ld\+json"/)
  assert.match(out, /"applicationCategory":"BusinessApplication"/)
  assert.doesNotMatch(out, /"price"/)
  assert.equal((out.match(/name="description"/g) ?? []).length, 1)
  assert.equal((out.match(/property="og:title"/g) ?? []).length, 1)
})

test('injectIntroductionPublicMeta escapes unsafe attribute values', () => {
  const html = '<html><head><title>x</title><meta property="og:title" content="old" /></head><body></body></html>'
  const hacked = injectIntroductionPublicMeta(html, makeReq('/introduction'))
  assert.doesNotMatch(hacked, /content="[^"]*<script/)
  assert.match(hacked, /https:\/\/example\.com\/introduction\/og\/onefc-og\.png/)
})

test('canonical url is always /introduction for facebook and typo paths', () => {
  const reqFacebook = makeReq('/introduction/facebook')
  const reqTypo = makeReq('/intodution/install')
  assert.equal(buildIntroductionCanonicalUrl(reqFacebook), 'https://example.com/introduction')
  assert.equal(buildIntroductionCanonicalUrl(reqTypo), 'https://example.com/introduction')
  const out = injectIntroductionPublicMeta(
    '<html><head><title>x</title><link rel="canonical" href="https://example.com/old" /></head><body></body></html>',
    reqFacebook,
  )
  assert.equal((out.match(/rel="canonical"/g) ?? []).length, 1)
  assert.match(out, /rel="canonical" href="https:\/\/example\.com\/introduction"/)
  assert.match(out, /property="og:url" content="https:\/\/example\.com\/introduction"/)
})

test('buildIntroductionOgImageUrl uses absolute introduction og asset path', () => {
  assert.equal(
    buildIntroductionOgImageUrl(makeReq()),
    'https://example.com/introduction/og/onefc-og.png',
  )
})
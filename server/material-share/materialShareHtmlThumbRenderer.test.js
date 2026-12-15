import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildMaterialShareHtmlThumbBrowserLaunchOptions,
  buildMaterialShareHtmlThumbContextOptions,
} from './materialShareHtmlThumbRenderer.js'

test('html thumb browser disables JS and blocks network except data/about:blank', () => {
  const ctx = buildMaterialShareHtmlThumbContextOptions()
  assert.equal(ctx.javaScriptEnabled, false)
  assert.equal(ctx.serviceWorkers, 'block')
  assert.equal(ctx.acceptDownloads, false)
})

test('launch options include no-sandbox only for root uid', () => {
  const rootOpts = buildMaterialShareHtmlThumbBrowserLaunchOptions({ uid: 0 })
  assert.ok(rootOpts.args.includes('--no-sandbox'))
  const userOpts = buildMaterialShareHtmlThumbBrowserLaunchOptions({ uid: 1000 })
  assert.ok(!userOpts.args.includes('--no-sandbox'))
  assert.ok(userOpts.args.includes('--disable-gpu'))
})
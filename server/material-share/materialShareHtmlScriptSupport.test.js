import assert from 'node:assert/strict'
import test from 'node:test'

import {
  analyzeMaterialShareHtmlScriptSupport,
  isViewportFitOnlyScript,
} from './materialShareHtmlScriptSupport.js'

const CANONICAL_ZOOM_720 =
  '(function(){function f(){var w=document.documentElement.clientWidth||window.innerWidth;document.body.style.zoom=(w/720).toFixed(4)}f();window.addEventListener("resize",f)})()'

const CANONICAL_ZOOM_800 =
  '(function(){function f(){var w=document.documentElement.clientWidth||window.innerWidth;document.body.style.zoom=(w/800).toFixed(4)}f();window.addEventListener("resize",f)})()'

const CANONICAL_TRANSFORM_SCALE =
  "(function(){function f(){var w=document.documentElement.clientWidth||window.innerWidth;var s=(w/800).toFixed(4);document.body.style.transform='scale('+s+')';document.body.style.transformOrigin='top left'}f();window.addEventListener(\"resize\",f)})()"

const LIMITED_TIMER_TEXT =
  "(function(){setTimeout(function(){document.body.innerText='x';},0);document.body.style.zoom=(window.innerWidth/720).toFixed(4);})()"

test('canonical viewport-fit scripts classify as viewport-fit', () => {
  for (const script of [CANONICAL_ZOOM_720, CANONICAL_ZOOM_800, CANONICAL_TRANSFORM_SCALE]) {
    assert.equal(isViewportFitOnlyScript(script), true, script.slice(0, 40))
    const html = `<!DOCTYPE html><html><body><script>${script}</script><p>x</p></body></html>`
    assert.equal(analyzeMaterialShareHtmlScriptSupport(html), 'viewport-fit')
  }
})

test('scripts with timers or innerText classify as limited', () => {
  assert.equal(isViewportFitOnlyScript(LIMITED_TIMER_TEXT), false)
  const html = `<!DOCTYPE html><html><body><script>${LIMITED_TIMER_TEXT}</script></body></html>`
  assert.equal(analyzeMaterialShareHtmlScriptSupport(html), 'limited')
})
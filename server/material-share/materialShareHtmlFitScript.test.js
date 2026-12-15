import assert from 'node:assert/strict'
import test from 'node:test'

import { MATERIAL_SHARE_HTML_FIT_DETECTION_CORE } from './materialShareHtmlFitScript.js'

function fixedBody(opts) {
  const {
    width,
    marginLeft = 0,
    marginRight = 0,
    marginAuto = false,
    paddingLeft = 0,
    paddingRight = 0,
    height = 400,
    scrollHeight = 400,
  } = opts
  return {
    nodeType: 1,
    tagName: 'BODY',
    id: '',
    children: [],
    parentNode: null,
    scrollHeight,
    computedStyle(probe) {
      const rectW = width
      let ml = marginLeft
      let mr = marginRight
      if (marginAuto && rectW < probe) {
        const side = (probe - rectW) / 2
        ml = side
        mr = side
      }
      return {
        display: 'block',
        visibility: 'visible',
        position: 'static',
        marginLeft: `${ml}px`,
        marginRight: `${mr}px`,
        paddingLeft: `${paddingLeft}px`,
        paddingRight: `${paddingRight}px`,
      }
    },
    getBoundingClientRect(probe = 800) {
      const rectW = width
      let left = marginLeft
      if (marginAuto && rectW < probe) {
        left = (probe - rectW) / 2
      }
      return {
        width: rectW,
        height,
        left,
        right: left + rectW,
        top: 0,
        bottom: height,
      }
    },
    contains() {
      return false
    },
  }
}

function fixedBlock(width, opts = {}) {
  const {
    marginAuto = false,
    marginLeft = 0,
    marginRight = 0,
    height = 300,
    depth = 0,
    position = 'static',
    display = 'block',
    id = '',
  } = opts
  return {
    nodeType: 1,
    tagName: 'DIV',
    id,
    depth,
    children: [],
    parentNode: null,
    computedStyle(probe) {
      let ml = marginLeft
      let mr = marginRight
      if (marginAuto && width < probe) {
        const side = (probe - width) / 2
        ml = side
        mr = side
      }
      return {
        display,
        visibility: 'visible',
        position,
        marginLeft: `${ml}px`,
        marginRight: `${mr}px`,
        paddingLeft: '0px',
        paddingRight: '0px',
      }
    },
    getBoundingClientRect(probe = 800) {
      if (position === 'fixed' || display === 'none') {
        return { width: probe, height: 40, left: 0, right: probe, top: 0, bottom: 40 }
      }
      let left = marginLeft
      if (marginAuto && width < probe) {
        left = (probe - width) / 2
      }
      return {
        width,
        height,
        left,
        right: left + width,
        top: 0,
        bottom: height,
      }
    },
    contains() {
      return false
    },
  }
}

function fluidBodyWithPadding(padding = 16) {
  return {
    nodeType: 1,
    tagName: 'BODY',
    id: '',
    children: [],
    parentNode: null,
    scrollHeight: 600,
    computedStyle(probe) {
      return {
        display: 'block',
        visibility: 'visible',
        position: 'static',
        marginLeft: '0px',
        marginRight: '0px',
        paddingLeft: `${padding}px`,
        paddingRight: `${padding}px`,
      }
    },
    getBoundingClientRect(probe) {
      return {
        width: probe,
        height: 600,
        left: 0,
        right: probe,
        top: 0,
        bottom: 600,
      }
    },
    contains(el) {
      return Boolean(el && el.__underBody)
    },
  }
}

function fluidMainChild(body) {
  return {
    nodeType: 1,
    tagName: 'DIV',
    id: '',
    children: [],
    parentNode: body,
    __underBody: true,
    computedStyle() {
      return {
        display: 'block',
        visibility: 'visible',
        position: 'static',
        marginLeft: '0px',
        marginRight: '0px',
        paddingLeft: '0px',
        paddingRight: '0px',
      }
    },
    getBoundingClientRect(probe) {
      const pad = 16
      const w = probe - pad * 2
      return {
        width: w,
        height: 500,
        left: pad,
        right: pad + w,
        top: 0,
        bottom: 500,
      }
    },
    contains() {
      return false
    },
  }
}

function supportNoticeFixed(probeRef) {
  const p = {
    nodeType: 1,
    tagName: 'P',
    id: '',
    children: [],
    parentNode: null,
    computedStyle() {
      return {
        display: 'block',
        visibility: 'visible',
        position: 'static',
        marginLeft: '0px',
        marginRight: '0px',
        paddingLeft: '0px',
        paddingRight: '0px',
      }
    },
    getBoundingClientRect() {
      const probe = probeRef()
      return {
        width: probe,
        height: 40,
        left: 0,
        right: probe,
        top: 0,
        bottom: 40,
      }
    },
    contains() {
      return false
    },
  }
  return {
    nodeType: 1,
    tagName: 'DIV',
    id: 'onefc-ms-support-notice',
    children: [p],
    parentNode: null,
    computedStyle() {
      return {
        display: 'flex',
        visibility: 'visible',
        position: 'fixed',
        marginLeft: '0px',
        marginRight: '0px',
        paddingLeft: '0px',
        paddingRight: '0px',
      }
    },
    getBoundingClientRect() {
      const probe = probeRef()
      return { width: probe, height: 48, left: 0, right: probe, top: probe - 48, bottom: probe }
    },
    contains(el) {
      return el === p
    },
  }
}

function bindProbeAwareDeep(root, getProbe) {
  const walk = (node) => {
    if (!node?.getBoundingClientRect) return
    const orig = node.getBoundingClientRect.bind(node)
    node.getBoundingClientRect = () => orig(getProbe())
    for (const child of node.children ?? []) {
      walk(child)
    }
  }
  walk(root)
}

function detectWithProbe(build) {
  let probe = 800
  const built = build({ get probe() { return probe }, setProbe(p) { probe = p } })

  const detectBaseWidth = new Function(
    `${MATERIAL_SHARE_HTML_FIT_DETECTION_CORE}\nreturn detectBaseWidth;`,
  )()

  const children = built.children ?? []
  built.body.children = children
  if (built.notice) built.body.children = [...children, built.notice]

  const htmlStyle = {}
  const htmlEl = {
    nodeType: 1,
    tagName: 'HTML',
    get style() {
      return htmlStyle
    },
    get clientWidth() {
      return probe
    },
  }
  Object.defineProperties(htmlStyle, {
    width: {
      get() {
        return `${probe}px`
      },
      set(v) {
        const n = parseInt(String(v), 10)
        if (!Number.isNaN(n)) probe = n
      },
    },
    minWidth: {
      set(v) {
        const n = parseInt(String(v), 10)
        if (!Number.isNaN(n)) probe = n
      },
    },
    maxWidth: {
      set(v) {
        const n = parseInt(String(v), 10)
        if (!Number.isNaN(n)) probe = n
      },
    },
  })
  built.body.parentNode = htmlEl
  bindProbeAwareDeep(built.body, () => probe)

  const document = {
    documentElement: htmlEl,
    body: built.body,
    getElementById(id) {
      if (built.notice && id === 'onefc-ms-support-notice') return built.notice
      return null
    },
  }

  const window = {
    get innerWidth() {
      return probe
    },
    getComputedStyle(el) {
      return el.computedStyle(probe)
    },
    document,
  }

  const prevDocument = globalThis.document
  const prevWindow = globalThis.window
  globalThis.document = document
  globalThis.window = window
  try {
    return detectBaseWidth()
  } finally {
    globalThis.document = prevDocument
    globalThis.window = prevWindow
  }
}

test('detectBaseWidth: fixed body widths and auto margins at PROBE_B', () => {
  assert.equal(detectWithProbe(() => ({ body: fixedBody({ width: 720, marginLeft: 0, marginRight: 0 }) })), 720)
  assert.equal(detectWithProbe(() => ({ body: fixedBody({ width: 600, marginLeft: 0, marginRight: 0 }) })), 600)
  assert.equal(
    detectWithProbe(() => ({ body: fixedBody({ width: 600, marginAuto: true }) })),
    600,
  )
})

test('detectBaseWidth: union and nested fixed columns', () => {
  const wrap = fixedBlock(960, { marginAuto: true, height: 400 })
  const body = fixedBody({ width: 2400, marginLeft: 0, marginRight: 0 })
  body.getBoundingClientRect = (probe) => ({
    width: probe,
    height: 400,
    left: 0,
    right: probe,
    top: 0,
    bottom: 400,
  })
  assert.equal(detectWithProbe(() => ({ body, children: [wrap] })), 960)

  const outer = fixedBlock(2400, { height: 500 })
  outer.getBoundingClientRect = (probe) => ({
    width: probe,
    height: 500,
    left: 0,
    right: probe,
    top: 0,
    bottom: 500,
  })
  const inner = fixedBlock(840, { marginAuto: true, height: 450 })
  outer.children = [inner]
  inner.parentNode = outer
  const fluidBody = fixedBody({ width: 0, scrollHeight: 500, height: 500 })
  fluidBody.getBoundingClientRect = (probe) => ({
    width: probe,
    height: 500,
    left: 0,
    right: probe,
    top: 0,
    bottom: 500,
  })
  assert.equal(detectWithProbe(() => ({ body: fluidBody, children: [outer] })), 840)
})

test('detectBaseWidth: skips support notice; fluid layout returns null', () => {
  let probe = 800
  const body = fluidBodyWithPadding(16)
  const main = fluidMainChild(body)
  const notice = supportNoticeFixed(() => probe)
  notice.children[0].parentNode = notice
  assert.equal(
    detectWithProbe(() => {
      probe = 800
      return { body, children: [main], notice }
    }),
    null,
  )
})

test('detectBaseWidth: nested candidate ignored when height < 50% body scrollHeight', () => {
  const body = fixedBody({ width: 0, scrollHeight: 800, height: 800 })
  body.getBoundingClientRect = (probe) => ({
    width: probe,
    height: 800,
    left: 0,
    right: probe,
    top: 0,
    bottom: 800,
  })
  const outer = fixedBlock(2400, { height: 800 })
  outer.getBoundingClientRect = (probe) => ({
    width: probe,
    height: 800,
    left: 0,
    right: probe,
    top: 0,
    bottom: 800,
  })
  const inner = fixedBlock(840, { marginAuto: true, height: 100 })
  outer.children = [inner]
  inner.parentNode = outer
  assert.equal(detectWithProbe(() => ({ body, children: [outer] })), null)
})
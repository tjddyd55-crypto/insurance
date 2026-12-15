import test from 'node:test'
import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import path from 'node:path'
import { PDFDocument, rgb } from 'pdf-lib'
import { stampPdf, stampSignatureField } from './stampPdf.js'
import { normalizeFieldSpecList } from '../schema/fieldSpec.js'

async function hasFont() {
  try {
    await access(path.join(process.cwd(), 'server/fonts/NotoSansKR-Regular.otf'))
    return true
  } catch {
    try {
      await access(path.join(process.cwd(), 'server/fonts/NotoSansKR-Regular.ttf'))
      return true
    } catch {
      return false
    }
  }
}

test('stampPdf: maskBackground false 는 레거시와 동일하게 스탬프', async (t) => {
  if (!(await hasFont())) {
    t.skip('font missing')
    return
  }
  const doc = await PDFDocument.create()
  const page = doc.addPage([200, 100])
  page.drawRectangle({ x: 40, y: 30, width: 80, height: 40, color: rgb(0.85, 0.85, 0.85) })
  const template = Buffer.from(await doc.save())
  const fields = normalizeFieldSpecList([
    {
      fieldKey: 'a',
      label: 'A',
      fieldType: 'text',
      orderIndex: 0,
      placements: [{ page: 0, x: 60, y: 55, width: 40, height: 20, fontSize: 10, maskBackground: false }],
    },
  ])
  const out = await stampPdf(template, fields, { a: '테스트' })
  assert.ok(out.length > template.length)
})

test('stampPdf: maskBackground true 는 흰 사각 후 텍스트', async (t) => {
  if (!(await hasFont())) {
    t.skip('font missing')
    return
  }
  const doc = await PDFDocument.create()
  const page = doc.addPage([200, 100])
  page.drawRectangle({ x: 40, y: 30, width: 80, height: 40, color: rgb(0.85, 0.85, 0.85) })
  const template = Buffer.from(await doc.save())
  const fields = normalizeFieldSpecList([
    {
      fieldKey: 'b',
      label: 'B',
      fieldType: 'text',
      orderIndex: 0,
      placements: [
        {
          page: 0,
          x: 80,
          y: 50,
          width: 40,
          height: 20,
          fontSize: 10,
          positionAnchor: 'center',
          maskBackground: true,
        },
      ],
    },
  ])
  const out = await stampPdf(template, fields, { b: '가나' })
  assert.ok(out.length > template.length)
})

/** @type {string} 10×8 RGB PNG (signatureLayout.test.js 와 동일) */
const SIGNATURE_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAICAIAAABPmPnhAAAADElEQVR4nGNgGJkAAAD4AAHEmkfOAAAAAElFTkSuQmCC'

function createSpyPage() {
  /** @type {{ kind: 'rectangle' | 'image'; opts: Record<string, unknown> }[]} */
  const ops = []
  return {
    page: {
      drawRectangle: (opts) => ops.push({ kind: 'rectangle', opts }),
      drawImage: (_image, opts) => ops.push({ kind: 'image', opts }),
    },
    ops,
  }
}

test('stampSignatureField: maskBackground true 면 이미지 전 흰 사각', async () => {
  const { page, ops } = createSpyPage()
  const doc = await PDFDocument.create()
  const png = Buffer.from(SIGNATURE_PNG_B64, 'base64')
  const field = {
    placements: [
      { page: 0, x: 60, y: 55, width: 40, height: 20, maskBackground: true },
    ],
  }
  await stampSignatureField(doc, [page], field, png)
  const rectIdx = ops.findIndex((o) => o.kind === 'rectangle')
  const imageIdx = ops.findIndex((o) => o.kind === 'image')
  assert.ok(rectIdx >= 0, 'maskBackground true 이면 drawRectangle 호출')
  assert.ok(imageIdx >= 0, '서명 PNG 가 embed 되면 drawImage 호출')
  assert.ok(rectIdx < imageIdx, '흰 사각이 이미지보다 먼저 그려져야 함')
  const rect = ops[rectIdx].opts
  assert.equal(rect.borderWidth, 0)
  assert.equal(rect.color.red, 1)
  assert.equal(rect.color.green, 1)
  assert.equal(rect.color.blue, 1)
})

test('stampSignatureField: maskBackground 없으면 사각 없음', async () => {
  const { page, ops } = createSpyPage()
  const doc = await PDFDocument.create()
  const png = Buffer.from(SIGNATURE_PNG_B64, 'base64')
  const field = {
    placements: [{ page: 0, x: 60, y: 55, width: 40, height: 20 }],
  }
  await stampSignatureField(doc, [page], field, png)
  assert.equal(
    ops.filter((o) => o.kind === 'rectangle').length,
    0,
    'maskBackground 가 true 가 아니면 배경 마스크 없음',
  )
  assert.equal(ops.filter((o) => o.kind === 'image').length, 1)
})
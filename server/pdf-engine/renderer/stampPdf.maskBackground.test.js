import test from 'node:test'
import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import path from 'node:path'
import { PDFDocument, rgb } from 'pdf-lib'
import { stampPdf } from './stampPdf.js'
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
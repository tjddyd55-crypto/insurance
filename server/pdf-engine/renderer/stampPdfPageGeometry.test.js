/**
 * 회전·CropBox — stampPdf/pdf-lib 실제 동작 고정 (엔진 정책 임의 변경 금지).
 *
 * 결론 요약:
 * - stampPdf 는 pdf-lib page.drawText(placement.x, placement.y) 만 사용하며 /Rotate·CropBox 변환을 적용하지 않는다.
 * - PdfOverlayCanvas 는 pdfjs getViewport({scale}) 로 미리보기(회전 반영된 뷰포트 크기)를 쓰지만,
 *   좌표 저장은 viewport.width/height 로 단순 선형 매핑한다 → 회전 페이지에서 미리보기 픽과 스탬프가 어긋날 수 있다.
 * - CropBox≠MediaBox 도 stamp 측에서 별도 보정 없음.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import path from 'node:path'
import { PDFDocument, degrees, rgb } from 'pdf-lib'
import { stampPdf } from './stampPdf.js'
import { normalizeFieldSpecList } from '../schema/fieldSpec.js'

async function hasFont() {
  const candidates = [
    path.join(process.cwd(), 'server/fonts/NotoSansKR-Regular.otf'),
    path.join(process.cwd(), 'server/fonts/NotoSansKR-Regular.ttf'),
  ]
  for (const c of candidates) {
    try {
      await access(c)
      return true
    } catch {
      /* continue */
    }
  }
  return false
}

const markerField = {
  fieldKey: 'geom_marker',
  label: 'marker',
  fieldType: 'text',
  required: false,
  orderIndex: 0,
  placements: [{ page: 0, x: 72, y: 72, fontSize: 10, align: 'left' }],
}

test('stampPdf: 회전 90° 페이지에도 예외 없이 스탬프 (좌표는 pdf-lib user space 그대로)', async (t) => {
  if (!(await hasFont())) {
    t.skip('font missing')
    return
  }
  const doc = await PDFDocument.create()
  const page = doc.addPage([595.28, 841.89])
  page.setRotation(degrees(90))
  page.drawText('ROT90 template', { x: 72, y: 800, size: 8, color: rgb(0.5, 0.5, 0.5) })
  const template = Buffer.from(await doc.save())
  const fields = normalizeFieldSpecList([markerField])
  const out = await stampPdf(template, fields, { geom_marker: 'R90' })
  const reloaded = await PDFDocument.load(out)
  assert.equal(reloaded.getPage(0).getRotation().angle, 90)
  assert.ok(out.byteLength > template.byteLength)
})

test('stampPdf: CropBox 오프셋 페이지에도 스탬프 (CropBox 보정 없음)', async (t) => {
  if (!(await hasFont())) {
    t.skip('font missing')
    return
  }
  const doc = await PDFDocument.create()
  const page = doc.addPage([595.28, 841.89])
  page.setMediaBox(0, 0, 595.28, 841.89)
  page.setCropBox(36, 36, 559.28, 805.89)
  const template = Buffer.from(await doc.save())
  const fields = normalizeFieldSpecList([markerField])
  const out = await stampPdf(template, fields, { geom_marker: 'CROP' })
  assert.ok(out.byteLength > 1000)
})
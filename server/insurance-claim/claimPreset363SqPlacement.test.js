import test from 'node:test'
import assert from 'node:assert/strict'
import { loadClaimFieldPresetById, normalizePresetFields } from './claimFieldPresetService.js'

const MERITZ_SQ_BY_PAGE = {
  0: [
    { x0: 349.3, x1: 363.3, top: 275.7, bottom: 289.7 },
    { x0: 475.7, x1: 490.7, top: 275.8, bottom: 290.8 },
    { x0: 348.7, x1: 362.7, top: 346.7, bottom: 360.7 },
    { x0: 475.7, x1: 490.7, top: 346.8, bottom: 361.8 },
    { x0: 348.0, x1: 362.0, top: 437.7, bottom: 451.7 },
    { x0: 475.7, x1: 490.7, top: 437.8, bottom: 452.8 },
  ],
  1: [
    { x0: 345.0, x1: 359.0, top: 67.7, bottom: 81.7 },
    { x0: 484.3, x1: 499.3, top: 67.8, bottom: 82.8 },
    { x0: 345.0, x1: 359.0, top: 133.7, bottom: 147.7 },
    { x0: 484.3, x1: 499.3, top: 133.8, bottom: 148.8 },
    { x0: 345.0, x1: 359.0, top: 214.7, bottom: 228.7 },
    { x0: 484.3, x1: 499.3, top: 214.8, bottom: 229.8 },
    { x0: 345.0, x1: 359.0, top: 608.7, bottom: 622.7 },
    { x0: 484.3, x1: 499.3, top: 608.8, bottom: 623.8 },
    { x0: 345.0, x1: 359.0, top: 706.7, bottom: 720.7 },
    { x0: 484.3, x1: 499.3, top: 706.8, bottom: 721.8 },
  ],
  2: [
    { x0: 345.0, x1: 359.0, top: 221.7, bottom: 235.7 },
    { x0: 484.3, x1: 499.3, top: 222.8, bottom: 237.8 },
    { x0: 345.0, x1: 359.0, top: 274.7, bottom: 288.7 },
    { x0: 484.3, x1: 499.3, top: 274.8, bottom: 289.8 },
    { x0: 345.0, x1: 359.0, top: 356.7, bottom: 370.7 },
    { x0: 484.3, x1: 499.3, top: 356.8, bottom: 371.8 },
  ],
}

const PAGE_H = 842

function pdfPlacementTopLeftCenter(placement) {
  const cx = placement.x + (placement.width ?? 12) / 2
  const topFromBottom = PAGE_H - placement.y - (placement.height ?? 12)
  const cy = topFromBottom + (placement.height ?? 12) / 2
  return { cx, cy }
}

function centerInSqBox(center, box) {
  return (
    center.cx >= box.x0 &&
    center.cx <= box.x1 &&
    center.cy >= box.top &&
    center.cy <= box.bottom
  )
}

test('메리츠 동의서 — consentChoice 체크 중심이 sq bbox 안에 있다', async () => {
  const preset = await loadClaimFieldPresetById('meritz-fire.consent_form.v1')
  const fields = normalizePresetFields(preset.fields)
  const choiceFields = fields.filter((f) => f.dataMapping?.consentChoice === true)
  const failures = []
  for (const field of choiceFields) {
    for (const p of field.placements ?? []) {
      const page = p.page ?? 0
      const boxes = MERITZ_SQ_BY_PAGE[page] ?? []
      const center = pdfPlacementTopLeftCenter(p)
      if (!boxes.some((b) => centerInSqBox(center, b))) {
        failures.push({
          fieldKey: field.fieldKey,
          checkedValue: p.checkedValue,
          page,
          center,
        })
      }
    }
  }
  assert.equal(failures.length, 0, `checkbox off sq boxes: ${JSON.stringify(failures)}`)
})
/**
 * Issue #362 — 가상 양식(칸 테두리) + text/segments/digits 스탬프 + PNG 산출.
 * 출력: /workspace/t907-qa/pdf/362/ (repo 밖)
 */
import { mkdir, writeFile, access } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { PDFDocument, rgb, degrees } from 'pdf-lib'
import { stampPdf } from '../../server/pdf-engine/renderer/stampPdf.js'
import { normalizeFieldSpecList } from '../../server/pdf-engine/schema/fieldSpec.js'
import { buildDigitPlacementsFromAnchors } from '../../server/pdf-engine/qa/digitPlacementLayout.js'
import {
  DIGIT_CELL_HEIGHT_PT,
  DIGIT_CELL_WIDTH_PT,
} from '../../server/pdf-engine/schema/digitCell.js'

const execFileAsync = promisify(execFile)
const OUT_DIR = '/workspace/t907-qa/pdf/362'
const BOX_W = DIGIT_CELL_WIDTH_PT
const BOX_H = DIGIT_CELL_HEIGHT_PT

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')

const SYNTH = {
  name: '가상홍길동',
  hospital: '합성병원테스트',
  ssnDigits: '0000001111111',
  phone: '01000001111',
  account: '0012345678',
  date: '2025-12-02',
  datetime: '2025-12-02T14:35:00',
  plain: '가상검증텍스트',
}

async function hasFont() {
  const candidates = [
    path.join(repoRoot, 'server/fonts/NotoSansKR-Regular.otf'),
    path.join(repoRoot, 'server/fonts/NotoSansKR-Regular.ttf'),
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

/** placement (x,y) = 칸 가로 중심 · 글자 baseline — QA 테두리도 동일 앵커 */
function drawCellBox(page, x, y, w = BOX_W, h = BOX_H) {
  page.drawRectangle({
    x: x - w / 2,
    y: y - h / 2,
    width: w,
    height: h,
    borderColor: rgb(0.65, 0.65, 0.65),
    borderWidth: 0.6,
    color: rgb(1, 1, 1),
    opacity: 0,
  })
}

function drawTextBox(page, x, y, w, h) {
  page.drawRectangle({
    x,
    y,
    width: w,
    height: h,
    borderColor: rgb(0.55, 0.55, 0.55),
    borderWidth: 0.5,
  })
}

function buildScenarioFields() {
  const ssnDigitPlacements = buildDigitPlacementsFromAnchors({
    page: 0,
    firstX: 72,
    firstY: 640,
    lastX: 72 + 12 * 14,
    lastY: 640,
    fontSize: 11,
    digitCount: 13,
    gapAfterIndex: 5,
    extraGapPt: 8,
  })

  const acctLeft = buildDigitPlacementsFromAnchors({
    page: 0,
    firstX: 72,
    firstY: 560,
    lastX: 72 + 9 * 16,
    lastY: 560,
    fontSize: 11,
    digitCount: 10,
  })

  const acctRight = buildDigitPlacementsFromAnchors({
    page: 0,
    firstX: 72,
    firstY: 530,
    lastX: 72 + 9 * 16,
    lastY: 530,
    fontSize: 11,
    digitCount: 10,
  })

  return normalizeFieldSpecList([
    {
      fieldKey: 'plain_text',
      label: '일반',
      fieldType: 'text',
      required: false,
      orderIndex: 0,
      placements: [{ page: 0, x: 72, y: 750, width: 200, height: 14, fontSize: 12, align: 'left' }],
    },
    {
      fieldKey: 'korean_name',
      label: '한글명',
      fieldType: 'text',
      required: false,
      orderIndex: 1,
      placements: [{ page: 0, x: 72, y: 720, width: 160, height: 14, fontSize: 12, align: 'left' }],
    },
    {
      fieldKey: 'hospital_name',
      label: '병원',
      fieldType: 'text',
      required: false,
      orderIndex: 2,
      placements: [{ page: 0, x: 72, y: 692, width: 220, height: 14, fontSize: 12, align: 'left' }],
    },
    {
      fieldKey: 'ssn_digits',
      label: '주민13digits',
      fieldType: 'text',
      required: false,
      orderIndex: 3,
      textOutput: {
        mode: 'digits',
        digitCount: 13,
        digitAlign: 'left',
        gapAfterIndex: 5,
        extraGapPt: 8,
        valueKind: 'digits_only',
      },
      placements: ssnDigitPlacements,
    },
    {
      fieldKey: 'ssn_segments',
      label: '주민segments',
      fieldType: 'text',
      required: false,
      orderIndex: 4,
      textOutput: { mode: 'segments', segmentPreset: 'ssn', valueKind: 'digits_only' },
      placements: [
        { page: 0, x: 72, y: 610, sliceStart: 0, sliceEnd: 6, fontSize: 11, align: 'left' },
        { page: 0, x: 200, y: 610, sliceStart: 6, sliceEnd: 13, fontSize: 11, align: 'left' },
      ],
    },
    {
      fieldKey: 'phone_segments',
      label: '전화',
      fieldType: 'text',
      required: false,
      orderIndex: 5,
      textOutput: { mode: 'segments', segmentPreset: 'phone' },
      placements: [
        { page: 0, x: 72, y: 580, sliceStart: 0, sliceEnd: 3, fontSize: 11, align: 'left' },
        { page: 0, x: 120, y: 580, sliceStart: 3, sliceEnd: 7, fontSize: 11, align: 'left' },
        { page: 0, x: 200, y: 580, sliceStart: 7, sliceEnd: 11, fontSize: 11, align: 'left' },
      ],
    },
    {
      fieldKey: 'acct_left',
      label: '계좌좌',
      fieldType: 'text',
      required: false,
      orderIndex: 6,
      textOutput: { mode: 'digits', digitCount: 10, digitAlign: 'left', valueKind: 'digits_only' },
      placements: acctLeft,
    },
    {
      fieldKey: 'acct_right',
      label: '계좌우',
      fieldType: 'text',
      required: false,
      orderIndex: 7,
      textOutput: { mode: 'digits', digitCount: 10, digitAlign: 'right', valueKind: 'digits_only' },
      placements: acctRight,
    },
    {
      fieldKey: 'date_parts',
      label: '날짜',
      fieldType: 'text',
      required: false,
      orderIndex: 8,
      textOutput: { mode: 'segments' },
      placements: [
        { page: 0, x: 72, y: 500, datePart: 'year', fontSize: 11, align: 'left' },
        { page: 0, x: 130, y: 500, datePart: 'month', fontSize: 11, align: 'left' },
        { page: 0, x: 170, y: 500, datePart: 'day', fontSize: 11, align: 'left' },
      ],
    },
    {
      fieldKey: 'time_parts',
      label: '시간',
      fieldType: 'text',
      required: false,
      orderIndex: 9,
      textOutput: { mode: 'segments' },
      placements: [
        { page: 0, x: 72, y: 470, datePart: 'hour', fontSize: 11, align: 'left' },
        { page: 0, x: 120, y: 470, datePart: 'minute', fontSize: 11, align: 'left' },
      ],
    },
  ])
}

function valuesForFields() {
  return {
    plain_text: SYNTH.plain,
    korean_name: SYNTH.name,
    hospital_name: SYNTH.hospital,
    ssn_digits: SYNTH.ssnDigits,
    ssn_segments: SYNTH.ssnDigits,
    phone_segments: SYNTH.phone,
    acct_left: SYNTH.account,
    acct_right: SYNTH.account,
    date_parts: SYNTH.date,
    time_parts: SYNTH.datetime,
  }
}

async function buildStandardTemplate(fields) {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595.28, 841.89])
  page.drawText('Issue #362 synthetic form (pt, lower-left origin)', {
    x: 36,
    y: 820,
    size: 9,
    color: rgb(0.35, 0.35, 0.35),
  })

  for (const field of fields) {
    for (const p of field.placements) {
      if (field.textOutput?.mode === 'digits' || p.charIndex != null) {
        drawCellBox(page, p.x, p.y)
        continue
      }
      const w = p.width && p.width > 0 ? p.width : 80
      const h = p.height && p.height > 0 ? p.height : 14
      drawTextBox(page, p.x, p.y, w, h)
    }
  }

  return Buffer.from(await doc.save())
}

async function stampAndWrite(name, template, fields, values) {
  const stamped = await stampPdf(template, fields, values)
  const pdfPath = path.join(OUT_DIR, `${name}.pdf`)
  await writeFile(pdfPath, stamped)
  return pdfPath
}

async function rasterize(pdfPath, outPrefix) {
  try {
    await execFileAsync('pdftoppm', ['-png', '-r', '150', pdfPath, outPrefix])
    console.log('PNG', outPrefix)
  } catch (e) {
    console.warn('pdftoppm unavailable:', e.message)
  }
}

async function buildGeometryTemplate(kind) {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595.28, 841.89])
  const fields = normalizeFieldSpecList([
    {
      fieldKey: 'geom_marker',
      label: 'marker',
      fieldType: 'text',
      required: false,
      orderIndex: 0,
      placements: [{ page: 0, x: 72, y: 72, fontSize: 11, align: 'left' }],
    },
  ])

  drawCellBox(page, 72, 72, 28, 18)

  if (kind === 'rot90') {
    page.setRotation(degrees(90))
    page.drawText('ROTATION 90 — stamp uses raw user space (no engine correction)', {
      x: 36,
      y: 800,
      size: 8,
      color: rgb(0.4, 0.4, 0.4),
    })
  } else if (kind === 'rot270') {
    page.setRotation(degrees(270))
    page.drawText('ROTATION 270 — stamp uses raw user space', { x: 36, y: 800, size: 8 })
  } else if (kind === 'cropbox') {
    page.setMediaBox(0, 0, 595.28, 841.89)
    page.setCropBox(36, 36, 559.28, 805.89)
    page.drawText('CropBox inset — no stamp offset correction', { x: 36, y: 800, size: 8 })
  }

  const template = Buffer.from(await doc.save())
  const pdfPath = await stampAndWrite(`issue-362-${kind}`, template, fields, { geom_marker: kind.toUpperCase() })
  await rasterize(pdfPath, path.join(OUT_DIR, `issue-362-${kind}-page`))
}

async function main() {
  if (!(await hasFont())) {
    console.error('한글 폰트 없음 — server/fonts/NotoSansKR-Regular 필요')
    process.exit(1)
  }
  await mkdir(OUT_DIR, { recursive: true })

  const fields = buildScenarioFields()
  const values = valuesForFields()
  const standardTemplate = await buildStandardTemplate(fields)
  const standardPath = await stampAndWrite('issue-362-full-standard', standardTemplate, fields, values)
  await rasterize(standardPath, path.join(OUT_DIR, 'issue-362-full-standard-page'))

  await buildGeometryTemplate('rot90')
  await buildGeometryTemplate('rot270')
  await buildGeometryTemplate('cropbox')

  console.log('Done. Outputs in', OUT_DIR)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
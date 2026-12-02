/**
 * Issue #362 — 가상 PDF에 text/segments/digits 스탬프 후 산출물 저장.
 * 출력: /workspace/t907-qa/pdf/362/ (repo 밖)
 */
import { mkdir, writeFile, access } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PDFDocument } from 'pdf-lib'
import { stampPdf } from '../../server/pdf-engine/renderer/stampPdf.js'
import { normalizeFieldSpecList } from '../../server/pdf-engine/schema/fieldSpec.js'

const OUT_DIR = '/workspace/t907-qa/pdf/362'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')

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

async function buildTemplate() {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595.28, 841.89])
  page.drawText('Issue 362 virtual template (LL origin)', { x: 72, y: 800, size: 10 })
  return Buffer.from(await doc.save())
}

async function main() {
  if (!(await hasFont())) {
    console.error('한글 폰트 없음 — server/fonts/NotoSansKR-Regular 필요')
    process.exit(1)
  }
  await mkdir(OUT_DIR, { recursive: true })

  const template = await buildTemplate()
  const fields = normalizeFieldSpecList([
    {
      fieldKey: 'plain_text',
      label: '일반',
      fieldType: 'text',
      required: false,
      orderIndex: 0,
      placements: [{ page: 0, x: 72, y: 750, fontSize: 12, align: 'left' }],
    },
    {
      fieldKey: 'synth_ssn',
      label: '합성주민',
      fieldType: 'text',
      required: false,
      orderIndex: 1,
      textOutput: { mode: 'digits', digitCount: 6, digitAlign: 'left' },
      placements: [0, 1, 2, 3, 4, 5].map((i) => ({
        page: 0,
        x: 72 + i * 14,
        y: 720,
        charIndex: i,
        fontSize: 12,
        align: 'center',
      })),
    },
    {
      fieldKey: 'synth_phone',
      label: '합성전화',
      fieldType: 'text',
      required: false,
      orderIndex: 2,
      textOutput: { mode: 'segments', segmentPreset: 'phone' },
      placements: [
        { page: 0, x: 72, y: 690, sliceStart: 0, sliceEnd: 3, fontSize: 12, align: 'left' },
        { page: 0, x: 120, y: 690, sliceStart: 3, sliceEnd: 7, fontSize: 12, align: 'left' },
        { page: 0, x: 200, y: 690, sliceStart: 7, sliceEnd: 11, fontSize: 12, align: 'left' },
      ],
    },
    {
      fieldKey: 'synth_date',
      label: '합성일자',
      fieldType: 'text',
      required: false,
      orderIndex: 3,
      textOutput: { mode: 'segments' },
      placements: [
        { page: 0, x: 72, y: 660, datePart: 'year', fontSize: 12, align: 'left' },
        { page: 0, x: 130, y: 660, datePart: 'month', fontSize: 12, align: 'left' },
        { page: 0, x: 170, y: 660, datePart: 'day', fontSize: 12, align: 'left' },
      ],
    },
  ])

  const values = {
    plain_text: '가상검증텍스트',
    synth_ssn: '990101',
    synth_phone: '01099998888',
    synth_date: '2025-12-02',
  }

  const out = await stampPdf(template, fields, values)
  const outPath = path.join(OUT_DIR, 'issue-362-stamped.pdf')
  await writeFile(outPath, out)
  console.log('Wrote', outPath, `(${out.byteLength} bytes)`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
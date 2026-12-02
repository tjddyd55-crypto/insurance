import { test } from 'node:test'
import assert from 'node:assert/strict'
import { access } from 'node:fs/promises'
import path from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { stampPdf } from '../pdf-engine/renderer/stampPdf.js'
import { normalizeFieldSpecList } from '../pdf-engine/schema/fieldSpec.js'
import { buildInsuranceClaimStampPayload } from './buildInsuranceClaimStampPayload.js'
import { parsePlacementsColumn, serializePlacementsColumn } from '../pdf-engine/schema/placementsColumn.js'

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

async function blankPdf() {
  const doc = await PDFDocument.create()
  doc.addPage([595.28, 841.89])
  return Buffer.from(await doc.save())
}

test('stampPdf: 레거시 placements 배열만으로 스탬프', async (t) => {
  if (!(await hasFont())) {
    t.skip('font missing')
    return
  }
  const fields = normalizeFieldSpecList([
    {
      fieldKey: 'legacy_name',
      label: '이름',
      fieldType: 'text',
      required: false,
      orderIndex: 0,
      placements: [{ page: 0, x: 72, y: 700, fontSize: 12, align: 'left' }],
    },
  ])
  const out = await stampPdf(await blankPdf(), fields, { legacy_name: '가상고객명' })
  const reloaded = await PDFDocument.load(out)
  assert.equal(reloaded.getPageCount(), 1)
})

test('buildInsuranceClaimStampPayload: 선택형 동의 없으면 checkbox 미설정', async () => {
  const fields = normalizeFieldSpecList([
    {
      fieldKey: 'consent_p1_agree_1',
      label: '동의',
      fieldType: 'checkbox',
      required: false,
      orderIndex: 0,
      dataMapping: { consentChoice: true },
      placements: [
        { page: 0, x: 1, y: 1, checkedValue: 'disagree' },
        { page: 0, x: 2, y: 1, checkedValue: 'agree' },
      ],
    },
  ])
  const request = {
    insuredSnapshot: { name: '가상', ssn: '', phone: '', address: '', job: '' },
    contractorSameAsInsured: true,
    claimData: {},
    paymentData: {},
  }
  const { values } = await buildInsuranceClaimStampPayload(fields, request, 'consent_form', {
    consentTarget: 'insured',
  })
  assert.equal('consent_p1_agree_1' in values, false)
})

test('buildInsuranceClaimStampPayload: 레거시 동의서 checkbox는 데이터 없어도 전체 체크', async () => {
  const fields = normalizeFieldSpecList([
    {
      fieldKey: 'consent_p1_agree_1',
      label: '동의',
      fieldType: 'checkbox',
      required: false,
      orderIndex: 0,
      placements: [{ page: 0, x: 1, y: 1, checkedValue: 'agree' }],
    },
  ])
  const request = {
    insuredSnapshot: { name: '가상', ssn: '', phone: '', address: '', job: '' },
    contractorSameAsInsured: true,
    claimData: {},
    paymentData: {},
  }
  const { values } = await buildInsuranceClaimStampPayload(fields, request, 'consent_form', {
    consentTarget: 'insured',
  })
  assert.equal(values.consent_p1_agree_1, 'agree')
})

test('buildInsuranceClaimStampPayload: 레거시 필드 정의로 values 생성', async () => {
  const fields = normalizeFieldSpecList([
    {
      fieldKey: 'insured_name',
      label: '피보험자',
      fieldType: 'text',
      required: false,
      orderIndex: 0,
      placements: [{ page: 0, x: 1, y: 1, align: 'left' }],
    },
  ])
  const request = {
    insuredSnapshot: { name: '합성테스트', ssn: '', phone: '', address: '', job: '' },
    contractorSameAsInsured: true,
    claimData: {},
    paymentData: {},
  }
  const { values } = await buildInsuranceClaimStampPayload(fields, request, 'claim_form')
  assert.equal(values.insured_name, '합성테스트')
})

test('placementsColumn: 관리자 legacy 좌표 보존 round-trip', () => {
  const legacy = [
    { page: 0, x: 111.11, y: 222.22, width: 40, height: 12, fontSize: 10, align: 'center' },
  ]
  const parsed = parsePlacementsColumn(legacy)
  const again = serializePlacementsColumn(parsed.placements, parsed.textOutput)
  assert.deepEqual(again, legacy)
})
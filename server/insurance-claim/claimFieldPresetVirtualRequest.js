/**
 * DEV 관리자·QA용 가상 청구 요청 (실고객정보 미사용).
 * 폼 applyTemplateFieldValue 와 동일 규칙으로 claimData/paymentData 에 저장한다.
 */

import { placementCheckedValue } from '../pdf-engine/renderer/checkboxStampLogic.js'
import {
  applyTemplateFieldValueToState,
  emptyClaimTemplateFormState,
} from './claimTemplateFormStorage.js'
import { virtualValueForPresetField } from './claimFieldPresetVirtualValues.js'

const VIRTUAL_SIGNATURE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAGQAAAAUCAYAAABcGW6wAAAABGdBTUEAALGPC/xhBQAAAA1VBMVEX///8AAP8zM//19fVm45eFAAAAGUlEQVR42u3BMQEAAADCoPVP7WsIoAAAAAAAAACuBqPqAAGdL0JPAAAAAElFTkSuQmCC'

const GUARDIAN_SIGNATURE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAGQAAAAUCAYAAABcGW6wAAAApUlEQVR4nO3BMQEAAADCoPVPbQ0PoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOCvAcQAATN0oNgAAAAASUVORK5CYII='

function applyVirtualFieldsToState(fields, options = {}) {
  let state = {
    ...emptyClaimTemplateFormState(),
    insured: {
      name: '가상홍길동',
      ssn: '8002131234567',
      phone: '01012345678',
      address: '서울시 가상구 테스트로 1',
      job: '가상직장·가상직무',
    },
    contractor: {
      name: '가상김계약',
      ssn: '7001012345678',
      phone: '01098765432',
      address: '서울시 가상구 테스트로 2',
      job: '가상직장2',
    },
    contractorSameAsInsured: false,
    paymentData: {
      accountType: 'auto_debit',
      bankName: '가상은행',
      accountNumber: '00123456789012',
      accountHolder: '가상홍길동',
    },
  }

  let consentIndex = 0
  for (const field of fields) {
    const value = virtualValueForPresetField(field, {
      consentAgree: options.consentAgree,
      fieldIndex: consentIndex,
    })
    if (value == null) {
      if (field.dataMapping?.consentChoice === true) {
        consentIndex += 1
      }
      continue
    }
    if (field.dataMapping?.consentChoice === true) {
      consentIndex += 1
    }
    state = applyTemplateFieldValueToState(field, value, state)
  }

  return state
}

/**
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec[]} [fields]
 * @param {{ consentAgree?: boolean | 'mixed' | 'none' }} [options]
 */
export function buildVirtualClaimRequestForPresetTest(options = {}, fields = []) {
  const state =
    fields.length > 0
      ? applyVirtualFieldsToState(fields, options)
      : applyVirtualFieldsToState([], options)

  return {
    insuredSnapshot: { ...state.insured },
    contractorSameAsInsured: state.contractorSameAsInsured,
    contractorSnapshot: { ...state.contractor },
    claimData: {
      ...state.claimData,
      companySpecificFields: {},
    },
    paymentData: { ...state.paymentData },
    signatureData: {
      insuredSignature: {
        storageKey: 'virtual-test/signature-insured.png',
        inlinePngBase64: VIRTUAL_SIGNATURE_PNG_BASE64,
      },
      contractorSignature: {
        storageKey: 'virtual-test/signature-contractor.png',
        inlinePngBase64: VIRTUAL_SIGNATURE_PNG_BASE64,
      },
      guardianSignature: {
        storageKey: 'virtual-test/signature-guardian.png',
        inlinePngBase64: GUARDIAN_SIGNATURE_PNG_BASE64,
      },
    },
  }
}

/**
 * QA 전용 — signature fieldKey 별 PNG (운영 저장 경로와 무관).
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec[]} fields
 */
export function buildQaSignaturePngByFieldKey(fields) {
  /** @type {Record<string, Buffer>} */
  const out = {}
  for (const field of fields) {
    if (field.fieldType !== 'signature') continue
    const key = String(field.fieldKey ?? '').trim()
    if (!key) continue
    const isGuardian = /guardian|법정|대리인/i.test(`${key} ${field.label ?? ''}`)
    const b64 = isGuardian ? GUARDIAN_SIGNATURE_PNG_BASE64 : VIRTUAL_SIGNATURE_PNG_BASE64
    out[key] = Buffer.from(b64, 'base64')
  }
  return out
}

export { placementCheckedValue }
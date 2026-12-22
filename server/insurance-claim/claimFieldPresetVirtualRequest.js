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

/** pdf-lib 에서 embed 가능한 검은 획 서명 PNG (120×36) */
const VIRTUAL_SIGNATURE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAHgAAAAkCAYAAABCKP5eAAAACXBIWXMAAAsTAAALEwEAmpwYAAADm0lEQVR4nO2ayyt8YRjH519wlxCLUa4lFi5FFBuSWzYuuSULykKiiRARig3KJSlFKVnIhtxKUlIUUTYWhMglbFy+v56n30xkZvAz5/h5PZ96E3PmzNv5nO9znvcdBghKY/juCQjaIoIVRwQrjghWHBGsOCJYcUSw4ohgxRHBX+D6+hobGxsYGxtDZ2cnGhoaUFVVhaKiIv5ZU1ODlpYWjI6OYmlpCcfHx9AbEfwJDg4OMDIywgKDg4Ph5OT06REUFISCggIMDAzw+bRGBL8DJbS2thYhISHvyvP29kZgYCDCw8MRFhYGf39/eHh42H0PHVtXV4fl5WU8PDzgI5yfn6O6uhqlpaXvHiuCrUDJam9vR0REhFUpAQEBnOLu7m7MzMzw8bbkPD4+4vDwkAX29fWhuLjYZvr9/Pz4vMPDw9ja2sLd3Z3lPBcXF1hcXERFRQV8fHws75menoY9RPBfSEJPTw/i4+PfXHhXV1dkZmaiv78fOzs7eH5+xlfZ29tDb28v0tLS4ObmZjPhVAV8fX2tvpadnc3nscevFXx/f8+poqQmJSXB2dn5zQVMTExkqaenp5rO5fLyEpOTkygpKeHqYK+ke3p68jOcmraPoLzgp6cnTiddECp99Lwjoe7u7lYvYHR0NDo6OnRpgGyxv7/PpberqwuNjY08qLwvLCzg6urqU+fSVPDNzQ3m5uZ4crRkyMnJQVRUFEJDQ7n0WEuNi4sLv0Z3MjUgMTExSEhI4FJGZbKwsJBHWVkZL0XMg36nv+fl5SElJQWxsbHcsdIdby8RNAeS2trait3dXaiGwwWvr6+jvr6eyxs9u/5lKaHl8PLy4gTTHGdnZ7l5URmHCKa2nVJK6bR1YalRiIuLQ25uLiorK7lU0iYANTbmQV0plSOTycSpLC8v51RmZWUhPT2dk0wjMjKS021tUHJTU1ORn5/Pn9Pc3MwbDSsrKzg6OsJvw/DVRqWtrY1T8VImdYXJycloamrC/Pw83wDCDxJMywRqAmgx/1IsJYuSeHZ25viZCvoIPjk5QUZGxpvlBJVA4YcLXl1dhdFofLWvOj4+7pCFv/DNgicmJl7tq9KW2e3trUbTEnQVPDQ0ZFmz0rqSUisoInhwcNAilzYg1tbW9JmZoL3gqakp3lkyy93c3HTMpwr/h2DacDBvUmxvb+s3K0G/Ek3/eUDfugg/E+W/TfrtiGDFEcGKI4IVRwQrjghWHBEMtfkDTu5JKUcI2iAAAAAASUVORK5CYII='

const GUARDIAN_SIGNATURE_PNG_BASE64 = VIRTUAL_SIGNATURE_PNG_BASE64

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
      holderSsn: '8002131234567',
    },
  }

  const formFieldKeys = new Set(
    fields.map((f) => String(f.fieldKey ?? '').trim()).filter(Boolean),
  )

  let consentIndex = 0
  for (const field of fields) {
    const value = virtualValueForPresetField(field, {
      consentAgree: options.consentAgree,
      fieldIndex: consentIndex,
      formFieldKeys,
      fields,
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
    paymentData: { ...state.paymentData, holderSsn: state.paymentData.holderSsn ?? state.insured.ssn },
    beneficiarySnapshot: {
      name: '가상수익자',
      ssn: '7501011234567',
      phone: '01055556666',
      address: '서울시 가상구 수익자로',
      job: '가상수익직',
    },
    guardianSnapshot: {
      name: '가상법정대리인',
    },
    guardian2Snapshot: {
      name: '가상법정대리인2',
    },
    delegateSnapshot: {
      name: '가상대리인',
    },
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
      beneficiarySignature: {
        storageKey: 'virtual-test/signature-beneficiary.png',
        inlinePngBase64: VIRTUAL_SIGNATURE_PNG_BASE64,
      },
      guardian2Signature: {
        storageKey: 'virtual-test/signature-guardian2.png',
        inlinePngBase64: GUARDIAN_SIGNATURE_PNG_BASE64,
      },
      jointCustodySignature: {
        storageKey: 'virtual-test/signature-joint-custody.png',
        inlinePngBase64: GUARDIAN_SIGNATURE_PNG_BASE64,
      },
      delegateSignature: {
        storageKey: 'virtual-test/signature-delegate.png',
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
/**
 * DEV 관리자 테스트 PDF용 가상 청구 요청 (실고객정보 미사용).
 */

const VIRTUAL_CLAIM_NUMBER = '2025-VM-000363'
const VIRTUAL_SIGNATURE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAGQAAAAUCAYAAABcGW6wAAAABGdBTUEAALGPC/xhBQAAAA1VBMVEX///8AAP8zM//19fVm45eFAAAAGUlEQVR42u3BMQEAAADCoPVP7WsIoAAAAAAAAACuBqPqAAGdL0JPAAAAAElFTkSuQmCC'

export function buildVirtualClaimRequestForPresetTest(options = {}) {
  const consentMode = options.consentAgree === false ? 'none' : options.consentAgree === 'mixed' ? 'mixed' : 'all'
  /** @type {Record<string, string>} */
  const companySpecificFields = {
    claim_medical_aid: 'yes',
    claim_group_insurance: 'no',
    claim_notify_target: 'insured',
    claim_notify_channel: JSON.stringify(['sms', 'email']),
    claim_planner_sms: 'yes',
    claim_intake: 'new',
    claim_type: 'disease',
    claim_treatment: 'outpatient',
    claim_coverage: JSON.stringify(['actual_medical', 'diagnosis']),
    claim_other_insurance: JSON.stringify(['samsung_fire', 'meritz']),
    claim_motorcycle: 'no',
    claim_auto_insurance: 'yes',
    claim_auto_debit: 'yes',
    claim_accident_ampm: 'am',
    claim_notify_extra_email: 'virtual@test.example',
    claim_notify_extra_fax: '0212345678',
    claim_notify_extra_phone: '0319876543',
    claim_vehicle_number: '12가3456',
    claim_vehicle_seat: '운전석',
    claim_auto_insurer: '가상손보',
    claim_auto_manager: '가상담당',
    claim_auto_phone: '0212345678',
    claim_hospital_name: '가상대학병원',
    claim_hospital_department: '가상내과',
  }

  if (consentMode !== 'none') {
    let toggle = false
    for (let p = 1; p <= 4; p += 1) {
      companySpecificFields[`consent_p${p}_claim_number`] = VIRTUAL_CLAIM_NUMBER
      for (let i = 1; i <= 11; i += 1) {
        const key = `consent_p${p}_agree_${i}`
        if (consentMode === 'all') {
          companySpecificFields[key] = 'agree'
        } else if (consentMode === 'mixed') {
          companySpecificFields[key] = toggle ? 'agree' : 'disagree'
          toggle = !toggle
        }
      }
    }
  }

  return {
    insuredSnapshot: {
      name: '가상홍길동',
      ssn: '8002131234567',
      phone: '01012345678',
      address: '서울시 가상구 테스트로 1',
      job: '가상직장·가상직무',
    },
    contractorSameAsInsured: false,
    contractorSnapshot: {
      name: '가상김계약',
      ssn: '7001012345678',
      phone: '01098765432',
      address: '서울시 가상구 테스트로 2',
      job: '가상직장2',
    },
    claimData: {
      claimType: 'disease',
      treatmentDate: '2025-12-02T14:35:00',
      claimDescription: '가상 치료경위: 측정 검증용 다줄\n2025-12-02 내원 후 통원 치료.',
      bankName: '가상은행',
      accountNumber: '00123456789012',
      accountHolder: '가상홍길동',
      companySpecificFields,
    },
    paymentData: {
      accountType: 'auto_debit',
      bankName: '가상은행',
      accountNumber: '00123456789012',
      accountHolder: '가상홍길동',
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
    },
  }
}
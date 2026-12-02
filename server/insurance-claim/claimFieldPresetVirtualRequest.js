/**
 * DEV 관리자 테스트 PDF용 가상 청구 요청 (실고객정보 미사용).
 */
export function buildVirtualClaimRequestForPresetTest(options = {}) {
  const consentMode = options.consentAgree === false ? 'none' : options.consentAgree === 'mixed' ? 'mixed' : 'all'
  /** @type {Record<string, string>} */
  const companySpecificFields = {}
  if (consentMode !== 'none') {
    let toggle = false
    for (let p = 1; p <= 4; p += 1) {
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
      job: '가상직장',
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
      claimDescription: '가상 치료경위 검증 텍스트',
      bankName: '가상은행',
      accountNumber: '00123456789012',
      accountHolder: '가상홍길동',
      companySpecificFields: {
        ...companySpecificFields,
        claim_medical_aid_yes: 'yes',
        claim_type_disease: 'disease',
        claim_treatment_inpatient: 'inpatient',
        claim_notify_channel_email: 'email',
        claim_intake_new: 'new',
        claim_auto_debit_yes: 'yes',
      },
    },
    paymentData: {
      accountType: 'auto_debit',
      bankName: '가상은행',
      accountNumber: '00123456789012',
      accountHolder: '가상홍길동',
    },
    signatureData: {},
  }
}
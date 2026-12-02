/**
 * DEV 관리자 테스트 PDF용 가상 청구 요청 (실고객정보 미사용).
 */
export function buildVirtualClaimRequestForPresetTest(options = {}) {
  const consentAgree = options.consentAgree !== false
  /** @type {Record<string, string>} */
  const companySpecificFields = {}
  if (consentAgree) {
    for (let p = 1; p <= 4; p += 1) {
      for (let i = 1; i <= 11; i += 1) {
        companySpecificFields[`consent_p${p}_agree_${i}`] = '동의함'
      }
    }
  }

  return {
    insuredSnapshot: {
      name: '가상홍길동',
      ssn: '8002131234567',
      phone: '01000001111',
      address: '서울시 가상구 테스트로 1',
      job: '가상직장',
    },
    contractorSameAsInsured: false,
    contractorSnapshot: {
      name: '가상김계약',
      ssn: '7001012345678',
      phone: '01000002222',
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
      companySpecificFields,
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
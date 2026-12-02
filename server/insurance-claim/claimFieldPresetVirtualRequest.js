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
        claim_medical_aid_no: 'no',
        claim_group_insurance_yes: 'yes',
        claim_type_disease: 'disease',
        claim_type_injury: 'injury',
        claim_type_traffic: 'traffic',
        claim_treatment_inpatient: 'inpatient',
        claim_treatment_outpatient: 'outpatient',
        claim_notify_target_insured: 'insured',
        claim_notify_channel_email: 'email',
        claim_notify_channel_phone: 'phone',
        claim_planner_sms_yes: 'yes',
        claim_intake_new: 'new',
        claim_auto_debit_yes: 'yes',
        claim_coverage_actual_medical: 'actual_medical',
        claim_coverage_diagnosis: 'diagnosis',
        claim_other_insurance_samsung_fire: 'samsung_fire',
        claim_motorcycle_yes: 'yes',
        claim_auto_insurance_yes: 'yes',
        claim_type_compensation: 'compensation',
        claim_accident_inpatient: 'inpatient',
        claim_notify_channel_fax: 'fax',
        claim_vehicle_number: '12가3456',
        claim_vehicle_seat: '운전석',
        claim_auto_insurer: '가상손보',
        claim_auto_manager: '가상담당',
        claim_auto_phone: '0212345678',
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
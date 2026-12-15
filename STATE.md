# t1015 연간 라벨 작업 상태

## stage5b

manage summary 구독 planName은 최근 paid 결제의 `billing_plans.cycle=yearly`일 때만 연간 요금제명으로 보정(DEV: sub `insurance_basic`+yearly, 결제 `insurance_annual`).
프런트 `resolvePlanDisplayName`은 `subscription.planName` SSOT. 관리자 `/ 연` 표기 유지.
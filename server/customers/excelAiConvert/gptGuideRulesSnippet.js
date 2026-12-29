/**
 * Faithful excerpt of CUSTOMER_EXCEL_GPT_GUIDE_PROMPT rules for server-side unstructured conversion.
 * Keep aligned with src/features/customers/config/customerExcelGptGuideContent.ts
 */
export const CUSTOMER_EXCEL_GPT_RULES_SNIPPET = `[목표]
기존 고객 데이터를 ONE FC 샘플 Excel과 동일한 표준 키 구조로 변환한다.
원본에 없는 값을 만들어내지 않는다. 이름만 보고 성별을 추측하지 않는다.

[고객번호]
기존 고객번호가 없으면 원본 행 순서대로 C001, C002... 고유 번호를 부여한다.

[빈값]
"없음", "-", "미상", "해당없음", "0", "N/A", "null", "unknown" 은 빈칸으로 처리한다.

[형식]
휴대폰·주민·사업자·계좌번호는 앞자리 0을 유지한다. 날짜는 YYYY-MM-DD.
성별: 남자/남성/M → 남, 여자/여성/F → 여. 주민번호 7번째 자리로 판별 가능할 때만.

[메모]
매핑되지 않은 의미 있는 원본 값은 memo에 "원본헤더: 값" 형태로 "/" 구분자로 보존한다.

[자동차]
여러 대는 별도 행으로 분리한다. 한 셀에 몰아넣지 않는다.

[원본 고객 수]
임의 중복 제거·합치지 않는다. 완전히 빈 행만 제외한다.`
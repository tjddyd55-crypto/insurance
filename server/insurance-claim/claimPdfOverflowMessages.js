/**
 * @param {{
 *   companyName?: string | null,
 *   documentKind?: 'claim' | 'consent' | string | null,
 *   fieldLabel: string,
 *   maxChars: number,
 *   currentChars: number,
 * }} input
 */
export function buildPdfOverflowUserMessage({ companyName, documentKind, fieldLabel, maxChars, currentChars }) {
  const docLabel = documentKind === 'consent' ? '동의서' : '청구서'
  const company = String(companyName ?? '').trim() || '보험사'
  return `${company} ${docLabel}의 "${fieldLabel}" 칸에는 약 ${maxChars}자까지 들어갑니다(현재 ${currentChars}자). 내용을 줄여 다시 입력해 주세요.`
}
/** person.key 는 저장 전후로 바뀌므로 서명 패드·대기 상태는 역할+이름으로 고정한다. */
export function claimSignerPadKey(role: string, personName: string): string {
  return `${role}:${personName.trim()}`
}
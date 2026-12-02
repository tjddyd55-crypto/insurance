const STATUS_LABEL: Record<string, string> = {
  available: '사용 가능',
  needs_review: '확인 필요',
  stopped: '사용 중지',
  expired: '만료',
}

export function referenceMaterialStatusLabel(status: string): string {
  return STATUS_LABEL[status] ?? status
}
export const MATERIAL_SHARE_PRIVACY_NOTICE_FULL =
  '링크를 아는 사람은 누구나 로그인 없이 이 자료를 볼 수 있습니다. 주민등록번호, 진단서, 청구서류 등 개인정보·민감정보가 포함된 파일은 올리지 마세요. 고객 첨부파일과 보험금 청구 PDF는 자동으로 공개되지 않습니다.'

export const MATERIAL_SHARE_PRIVACY_NOTICE_SHORT =
  '공유 링크는 로그인 없이 열람 가능합니다. 개인정보·민감정보 파일은 올리지 마세요.'

export const MATERIAL_SHARE_MENU_ITEM = {
  label: '자료 공유',
  path: '/material-shares',
} as const

export const ALLOWED_TYPE_LABELS: Record<string, string> = {
  image: '이미지',
  pdf: 'PDF',
  office: 'Office (Word·PowerPoint)',
  html: 'HTML',
}

export const TITLE_MAX = 100
export const DESCRIPTION_MAX = 1000

export const MATERIAL_SHARE_CONVERSION_CUSTOMER_NOTE =
  '변환 중인 파일이 있습니다. 변환이 끝나기 전에는 고객이 해당 문서를 볼 수 없습니다.'
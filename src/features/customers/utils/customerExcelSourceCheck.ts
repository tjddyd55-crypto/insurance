import * as XLSX from 'xlsx'

export async function inspectWorkbook(file: File) {
  return XLSX.read(await file.arrayBuffer(), { type: 'array' })
}

export function selectedWorkbook(book: XLSX.WorkBook, names: string[], name: string) {
  const output = XLSX.utils.book_new()
  for (const sheet of names) XLSX.utils.book_append_sheet(output, book.Sheets[sheet], sheet)
  return new File([XLSX.write(output, { type: 'array', bookType: 'xlsx' })], name.replace(/\.[^.]+$/, '') + '.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

export function checkCoverage(book: XLSX.WorkBook, sheets: string[], result: XLSX.WorkBook) {
  const rules = [
    { label: '주민번호', pattern: /(?<!\d)\d{6}[- .]?\d{7}(?!\d)/g, sheet: '고객기본정보', field: '주민등록번호' },
    { label: '휴대폰', pattern: /(?<!\d)01[016789][- .]?\d{3,4}[- .]?\d{4}(?!\d)/g, sheet: '고객기본정보', field: '휴대폰' },
    { label: '차량번호', pattern: /(?<!\d)\d{2,3}[ \t]*[가나다라마거너더러머버서어저고노도로모보소오조구누두루무부수우주아바사자배허하호][ \t]*\d{4}(?!\d)/g, sheet: '자동차', field: '차량번호' },
  ]
  const normalize = (value: string) => value.replace(/[- .\t]/g, '')
  const values = sheets.flatMap((name) => Object.entries(book.Sheets[name]).filter(([key]) => !key.startsWith('!'))
    .map(([key, cell]) => ({ at: name + '!' + key, value: String(cell.w ?? cell.v ?? '') })))
  return rules.map(({ label, pattern, sheet, field }) => {
    if (!result.Sheets[sheet]) return label + ' 대조 불가'
    const rows = XLSX.utils.sheet_to_json<Record<string, string>>(result.Sheets[sheet], { raw: false })
    const output = new Set(rows.flatMap((row) => (String(row[field] ?? '').match(pattern) ?? []).map(normalize)))
    const missing = new Map<string, string>()
    for (const { at, value } of values) {
      for (const hit of value.match(pattern) ?? []) {
        if (!output.has(normalize(hit))) missing.set(normalize(hit), at)
      }
    }
    return label + ' 미일치 후보 ' + missing.size + '건 ' + [...new Set(missing.values())].slice(0, 8).join(', ')
  })
}

export function isStandardCustomerSheet(book: XLSX.WorkBook, name: string) {
  const sheet = book.Sheets[name]
  if (!sheet) return false
  const header = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, range: 'A1:AZ2' })
  return header.some((row) => {
    const labels = new Set(row.map((value) => String(value).trim()))
    return (labels.has('고객번호') || labels.has('importKey')) &&
      (labels.has('이름') || labels.has('name')) &&
      ['휴대폰', '휴대폰번호', '주민등록번호', '주민번호', 'phone', 'ssn'].some((field) => labels.has(field))
  })
}

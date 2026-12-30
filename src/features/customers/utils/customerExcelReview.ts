import type { CustomerExcelParsedRow } from './customerExcelUpload'
import type { CustomerExcelRelatedSheets } from '../config/customerExcelFullProfileSsot'

const digits = (s: string) => s.replace(/\D/g, '')
const plateKey = (s: string) => s.replace(/[\s-]/g, '').toUpperCase()

// Work on the freshly parsed workbook only. Do not merge existing database customers.
export function reconcileOwners(rows: CustomerExcelParsedRow[], related: CustomerExcelRelatedSheets, invalidKeys = new Set<string>()) {
  const keys = new Map<string, string>()
  const groups = new Map<string, CustomerExcelParsedRow[]>()
  const issues = new Map<string, string>()
  const aliases = new Map<string, string>()
  for (const row of rows) {
    const id = digits(row.ssn)
    const identity = id.length === 13 ? 'id:' + id : 'row:' + row.importKey
    if (invalidKeys.has(row.importKey)) issues.set(identity, '제외된 행과 같은 고객번호 사용')
    const previous = keys.get(row.importKey)
    if (previous && previous !== identity) {
      issues.set(previous, '한 고객번호에 서로 다른 고객 정보')
      issues.set(identity, '한 고객번호에 서로 다른 고객 정보')
    }
    keys.set(row.importKey, identity)
    const group = groups.get(identity) ?? []
    group.push(row)
    groups.set(identity, group)
  }
  const ignored = new Set(['importKey', 'memoRaw', 'ssn', 'carNumber', 'carType', 'carYear', 'carModel', 'renewalDate'])
  for (const [identity, group] of groups) {
    if (group.length > 1) {
      for (const field of Object.keys(group[0]) as (keyof CustomerExcelParsedRow)[]) {
        if (ignored.has(field)) continue
        const values = new Set(group.map((r) => {
          const value = String(r[field] ?? '').trim()
          return field === 'phone' ? digits(value) : value
        }).filter(Boolean))
        if (values.size > 1) {
          issues.set(identity, '동일 고객의 기본정보 불일치')
          break
        }
      }
    }
    for (const row of group) aliases.set(row.importKey, group[0].importKey)
  }
  const cars = [...related.cars]
  for (const row of rows) {
    const { carNumber, carModel, carType, carYear, renewalDate, importKey } = row
    if (![carNumber, carModel, carType, carYear, renewalDate].some(Boolean)) continue
    cars.push({ importKey, carNumber, carModel, carType, carYear, renewalDate, memo: '', isPrimary: false })
  }
  const locations = new Map<string, number[]>()
  related.cars.forEach((car, index) => {
    const plate = plateKey(car.carNumber)
    if (!plate) return
    const indices = locations.get(plate) ?? []
    indices.push(index + 2)
    locations.set(plate, indices)
  })
  const seen = new Map<string, typeof cars[number]>()
  const unique: typeof cars = []
  const collisions = new Set<string>()
  for (const car of cars) {
    const plate = plateKey(car.carNumber)
    const prior = plate && seen.get(plate)
    if (!prior) {
      if (plate) seen.set(plate, car)
      unique.push(car)
      continue
    }
    const owner = keys.get(car.importKey)
    const first = keys.get(prior.importKey)
    if (!owner || owner !== first) {
      collisions.add(plate)
      for (const key of [owner, first]) {
        if (key) {
          const indices = locations.get(plate)
          issues.set(key, '차량번호가 다른 고객과 중복됨' + (indices ? ' (자동차 시트 ' + indices.join(', ') + '행)' : ''))
        }
      }
      continue
    }
    for (const field of ['carModel', 'carYear', 'carType', 'renewalDate', 'insuranceCompany'] as const) {
      if (prior[field] && car[field] && prior[field] !== car[field]) {
        issues.set(owner, '같은 차량의 보험회사 또는 차량 정보 불일치')
      } else if (car[field]) prior[field] = car[field] ?? ''
    }
    prior.isPrimary ||= car.isPrimary
    prior.memo = [...new Set([prior.memo, car.memo].filter(Boolean))].join(' / ')
  }
  const primary = new Set<string>()
  for (const car of unique) {
    const owner = keys.get(car.importKey)
    if (owner && car.isPrimary) {
      if (primary.has(owner)) issues.set(owner, '대표차량이 여러 대 지정됨')
      primary.add(owner)
    }
  }
  const review = new Map<CustomerExcelParsedRow, string>()
  for (const [identity, group] of groups) {
    const issue = issues.get(identity)
    for (const row of group) {
      if (issue) review.set(row, issue)
      else {
        row.importKey = group[0].importKey
        if (group.length > 1) {
          row.carNumber = row.carModel = row.carYear = row.carType = row.renewalDate = ''
        }
      }
    }
  }
  related.cars = unique
  for (const list of [related.cars, related.specialDates, related.customFields, related.fireLocations]) {
    for (const entry of list) entry.importKey = aliases.get(entry.importKey) ?? entry.importKey
  }
  return { review, conflicts: collisions.size }
}

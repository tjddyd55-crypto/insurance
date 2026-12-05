import { describe, expect, it } from 'vitest'
import { sameVisitInfo, buildContactImportPlan, reviewContact, updateReviewContactRow, type ExtractedCompany } from './aiContactImport'
import { EMPTY_GENERAL_REQUEST } from './generalRequestFields'
import type { ContactCompanyCardDraft } from './contactCardWorkspaceModel'
const baseline:ContactCompanyCardDraft={cardKey:'dir-1',category:'NON_LIFE',companyCode:'INS000001',companyId:1,companyName:'KB손보',customerCenter:'1544-0114',systemPhone:'',incallNumber:'',visitInfo:'수요일',contacts:[{rowKey:'1',name:'테스트',position:'매니저',phone:'010-0000-1111'},{rowKey:'2',name:'유지',position:'지점장',phone:'010-0000-2222'}],isNew:false,markedForDeletion:false}
const row:ExtractedCompany={name:'KB손해보험',category:'NON_LIFE',customerCenter:'',systemPhone:'1544-8119',incallNumber:'',visitInfo:'',contacts:[{name:'테스트',position:'매니저',phone:'010-0000-3333'}],general:{...EMPTY_GENERAL_REQUEST}}
describe('AI contact comparison',()=>{
 it('updates a matched contact and preserves unspecified data',()=>{
   const result=buildContactImportPlan([row],[baseline])
   expect(result.plans[0].draft.contacts.map(c=>c.phone)).toEqual(['010-0000-3333','010-0000-2222'])
   expect(result.plans[0].draft.customerCenter).toBe('1544-0114')
   expect(result.plans[0].draft.visitInfo).toBe('수요일')
   expect(baseline.contacts[0].phone).toBe('010-0000-1111')
 })
 it('does not match general insurance against non-life',()=>{
   const result=buildContactImportPlan([{...row,category:'GENERAL',general:{...EMPTY_GENERAL_REQUEST,fax:'0505-000-0000'}}],[baseline])
   expect(result.plans[0].draft.isNew).toBe(true)
   expect(result.plans[0].draft.category).toBe('GENERAL')
 })
})

describe('contact comparison formatting and aliases',()=>{
 it('ignores hyphen and space differences but preserves extensions',()=>{
   const old={...baseline,systemPhone:'15448119',incallNumber:'0264707911'}
   const same=buildContactImportPlan([{...row,systemPhone:'1544-8119',incallNumber:'02-6470-7911',contacts:[]}],[old])
   expect(same.plans[0].changes).toEqual([])
   const changed=buildContactImportPlan([{...row,incallNumber:'02-6470-7911~22',contacts:[]}],[old])
   expect(changed.plans[0].changes).toHaveLength(1)
 })
 it('matches Chubb Life aliases without creating another company',()=>{
   const old={...baseline,category:'LIFE' as const,companyName:'처브생명'}
   const result=buildContactImportPlan([{...row,name:'처브라이프',category:'LIFE',contacts:[]}],[old])
   expect(result.plans[0].draft.isNew).toBe(false)
   expect(result.plans[0].draft.companyName).toBe('처브생명')
 })
})

describe('explicit contact review',()=>{
 it('does not overwrite a different name until explicitly confirmed',()=>{
  const plan=buildContactImportPlan([{...row,contacts:[{name:'변경이름',position:'매니저',phone:'010-0000-1111'}]}],[baseline]).plans[0]
  expect(plan.draft.contacts[0].name).toBe('테스트')
  const review=plan.reviews![0]
  expect(review.candidates).toEqual(['1'])
  const updated=reviewContact(plan,review.id,'1',review.incoming)
  expect(updated.draft.contacts[0].name).toBe('변경이름')
  expect(updated.draft.contacts[1]).toEqual(baseline.contacts[1])
  expect(updated.reviews).toEqual([])
  expect(reviewContact(plan,review.id,'keep',review.incoming).draft.contacts).toEqual(baseline.contacts)
 })
 it('accepts unnamed office duty and preserves existing contacts when excluded',()=>{
  const plan=buildContactImportPlan([{...row,contacts:[{name:'',position:'업무지원문의',phone:'02-1234-5678'}]}],[baseline]).plans[0]
  expect(plan.draft.contacts[2].name).toBe('')
  expect(plan.draft.contacts[2].position).toBe('업무지원문의')
  const updated=updateReviewContactRow(plan,plan.draft.contacts[2].rowKey,null)
  expect(updated.draft.contacts).toEqual(baseline.contacts)
 })
})

describe('formatting and visit attribution',()=>{
 it('ignores whitespace and a redundant single known contact prefix',()=>{
  expect(sameVisitInfo('수or 목요일','수 or 목요일',[])).toBe(true)
  expect(sameVisitInfo('카톡','테스트: 카톡',['테스트'])).toBe(true)
  expect(sameVisitInfo('카톡','테스트: 전화',['테스트'])).toBe(false)
  expect(sameVisitInfo('카톡','테스트: 카톡; 다른사람: 전화',['테스트'])).toBe(false)
  expect(sameVisitInfo('카톡','다른사람: 카톡',['테스트'])).toBe(false)
 })
})

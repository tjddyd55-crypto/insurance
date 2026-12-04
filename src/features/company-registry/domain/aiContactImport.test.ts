import { describe, expect, it } from 'vitest'
import { buildContactImportPlan, type ExtractedCompany } from './aiContactImport'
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

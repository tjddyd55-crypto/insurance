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

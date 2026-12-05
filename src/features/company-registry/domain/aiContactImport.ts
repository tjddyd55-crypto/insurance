import type { ContactCompanyCardDraft } from './contactCardWorkspaceModel'
import { emptyContactRow, newCardKey } from './contactCardWorkspaceModel'
import { buildStaticCompanyCode } from './companyCode'
import { EMPTY_GENERAL_REQUEST, type GeneralRequestFields } from './generalRequestFields'
import type { InsuranceCategory } from './insuranceConstants'
import type { InsuranceCompanyContactDraft } from './types'

export type ExtractedCompany = { name:string; category:InsuranceCategory; customerCenter:string; systemPhone:string; incallNumber:string; visitInfo:string; contacts:InsuranceCompanyContactDraft[]; general:GeneralRequestFields }
export type ContactReview = { id:string; candidates:string[]; incoming:{name:string;position:string;phone:string}; reason:string }
export type ContactImportPlan = { draft:ContactCompanyCardDraft; before?:ContactCompanyCardDraft; changes:string[]; reviews?:ContactReview[] }
const aliases:Record<string,string>={'처브라이프':'처브생명','처브라이프생명':'처브생명','처브라이프생명보험':'처브생명','chubblife':'처브생명','메트라이프생명':'메트라이프','nh농협생명':'농협생명','신한라이프생명':'신한라이프','kb라이프생명':'kb라이프','bnp파리바카디프생명':'카디프생명','카디프생명보험':'카디프생명','ibk연금보험':'ibk연금','푸본현대':'푸본현대생명','dgb생명':'im라이프','아이엠라이프':'im라이프','im라이프생명':'im라이프','mg손해보험':'mg손보','예별손해보험':'mg손보','aia':'aia생명','aia생명보험':'aia생명','에이아이에이생명':'aia생명','에이아이에이생명보험':'aia생명','kb손해보험':'kb손보','db손해보험':'db손보','농협손해보험':'농협손보','nh농협손해보험':'농협손보','롯데손해보험':'롯데손보','한화손해보험':'한화손보','하나손해보험':'하나손보','라이나손해보험':'라이나손보','미래에셋생명':'미래에셋','메리츠':'메리츠화재','에별손해':'mg손보','예별손해':'mg손보'}
const clean=(v:unknown)=>typeof v==='string'?v.trim():''
const nameKey=(v:string)=>clean(v).normalize('NFKC').replace(/\s/g,'').toLowerCase()
export function companyKey(v:string,cat:InsuranceCategory){const k=nameKey(v).replace(cat==='GENERAL'?/일반보험|일반/g:/$^/g,'').replace(/\(mg\)/g,'');return aliases[k]||k}
const digits=(v:string)=>v.replace(/[^0-9]/g,'')
// Ignore formatting only; preserve extension, range, slash and other routing markers.
export function normalizeContactNumber(v:string):string {
  return clean(v).normalize('NFKC').replace(/[\s\-‐‑‒–—]/g,'').replace(/～/g,'~')
}
export function normalizeContactText(v:string):string {
  return clean(v).normalize('NFKC').replace(/\s+/g,'')
}
export function sameVisitInfo(old:string,next:string,names:readonly string[]):boolean {
  const a=normalizeContactText(old),b=normalizeContactText(next)
  if(a===b)return true
  // Only strip an exact known contact name and colon from a single instruction.
  // Preserve multiple per-person schedules, which may carry additional meaning.
  if(!a||a.includes(':')||/[;\n]/.test(next))return false
  return names.some(name=>{const prefix=normalizeContactText(name)+':';return prefix!==':'&&b===prefix+a})
}
const generalLabels:Record<keyof GeneralRequestFields,string>={manager:'담당자',phone:'전화번호',fax:'팩스',email:'이메일',businessHours:'업무시간',callHours:'전화 상담 시간',faxHours:'팩스 접수 시간',method:'설계의뢰 방법',notes:'업무 안내'}

const fields=['customerCenter','systemPhone','incallNumber','visitInfo'] as const
const labels={customerCenter:'고객센터',systemPhone:'전산문의',incallNumber:'인콜번호',visitInfo:'방문일/기타'}
export function buildContactImportPlan(rows:ExtractedCompany[],baseline:ContactCompanyCardDraft[]):{plans:ContactImportPlan[];warnings:string[]} {
  const plans:ContactImportPlan[]=[];const warnings:string[]=[]; const seen=new Set<string>()
  for(const row of rows){
    if(!row||!['LIFE','NON_LIFE','GENERAL'].includes(row.category)||!clean(row.name)){warnings.push('보험회사 또는 보험종류 확인 필요');continue}
    const key=row.category+':'+companyKey(row.name,row.category)
    if(seen.has(key)){warnings.push(row.name+': 중복 분석 행은 별도 확인 필요');continue}seen.add(key)
    const matches=baseline.filter(b=>b.category===row.category&&companyKey(b.companyName,b.category)===companyKey(row.name,row.category))
    if(matches.length>1){warnings.push(row.name+': 기존 회사 중복으로 건너뜀');continue}
    const before=matches[0]
    const name=clean(row.name)+(row.category==='GENERAL'&&!/일반/.test(row.name)?' 일반':'')
    const draft:ContactCompanyCardDraft=before?JSON.parse(JSON.stringify(before)):{cardKey:newCardKey(),category:row.category,companyCode:buildStaticCompanyCode(row.category,name),companyId:null,companyName:name,customerCenter:'',systemPhone:'',incallNumber:'',visitInfo:'',contacts:[],isNew:true,markedForDeletion:false,...(row.category==='GENERAL'?{generalRequest:{...EMPTY_GENERAL_REQUEST}}:{})}
    const changes:string[]=[];const reviews:ContactReview[]=[]
    if(!before)changes.push('신규 보험회사')
    if(row.category==='GENERAL'){
      const general={...(draft.generalRequest||EMPTY_GENERAL_REQUEST)}
      for(const k of Object.keys(EMPTY_GENERAL_REQUEST) as (keyof GeneralRequestFields)[]){const v=clean(row.general?.[k]);if(v&&(['phone','fax'].includes(k)?normalizeContactNumber(v)!==normalizeContactNumber(general[k]):normalizeContactText(v)!==normalizeContactText(general[k]))){changes.push(generalLabels[k]+': '+(general[k]||'미등록')+' → '+v);general[k]=v}}
      draft.generalRequest=general
      if(!Object.values(general).some(Boolean)){warnings.push(row.name+': 일반보험 정보 없음');continue}
    }else{
      for(const k of fields){const v=clean(row[k]);if(v&&(k==='visitInfo'?!sameVisitInfo(draft[k],v,[...draft.contacts.map(c=>c.name),...(Array.isArray(row.contacts)?row.contacts.map(c=>clean(c.name)):[])]):normalizeContactNumber(v)!==normalizeContactNumber(draft[k]))){changes.push(labels[k]+': '+(draft[k]||'미등록')+' → '+v);draft[k]=v}}
      for(const c of Array.isArray(row.contacts)?row.contacts:[]){
        const name=clean(c.name),phone=clean(c.phone),position=clean(c.position)
        if(digits(phone).length<8||(!name&&!position)){reviews.push({id:newCardKey(),candidates:[],incoming:{name,position,phone},reason:'담당자 또는 전화번호 확인 필요'});continue}
        const same=draft.contacts.filter(p=>name?nameKey(p.name)===nameKey(name):!p.name.trim()&&nameKey(p.position)===nameKey(position))
        const phoneMatches=draft.contacts.filter(p=>normalizeContactNumber(p.phone)===normalizeContactNumber(phone))
        if(!same.length&&phoneMatches.length){reviews.push({id:newCardKey(),candidates:phoneMatches.map(p=>p.rowKey),incoming:{name,position,phone},reason:'기존 담당자와 전화번호가 같습니다. 이름을 확인하세요.'});continue}
        if(same.length>1){reviews.push({id:newCardKey(),candidates:same.map(p=>p.rowKey),incoming:{name,position,phone},reason:'동명이인 확인 필요'});continue}
        if(same.length===1){const p=same[0];if(normalizeContactNumber(p.phone)!==normalizeContactNumber(phone)||(position&&normalizeContactText(p.position)!==normalizeContactText(position))){changes.push(name+': '+p.position+' '+p.phone+' → '+(position||p.position)+' '+phone);p.phone=phone;if(position)p.position=position}}
        else{changes.push('담당자 추가: '+name+' '+position+' '+phone);draft.contacts.push({...emptyContactRow(),name,position,phone})}
      }
      if(!before&&!draft.contacts.length&&!reviews.length){warnings.push(row.name+': 신규 담당자 정보 없음');continue}
    }
    plans.push({draft,before,changes,reviews})
  }
  return {plans,warnings}
}

type ContactRow = ContactCompanyCardDraft['contacts'][number]
export function reviewContact(plan:ContactImportPlan,id:string,target:string,incoming:ContactReview['incoming']):ContactImportPlan {
  const review=plan.reviews?.find(r=>r.id===id)
  if(!review)return plan
  const reviews=plan.reviews!.filter(r=>r.id!==id)
  if(target==='keep')return {...plan,reviews}
  const name=clean(incoming.name),position=clean(incoming.position),phone=clean(incoming.phone)
  if((!name&&!position)||digits(phone).length<8)throw new Error('이름 또는 직책과 올바른 전화번호를 입력하세요.')
  if(target!=='add'&&!review.candidates.includes(target))throw new Error('기존 담당자를 다시 선택하세요.')
  const contacts=plan.draft.contacts.map(p=>({...p}))
  const existing=contacts.find(p=>p.rowKey===target)
  if(target!=='add'&&!existing)throw new Error('기존 담당자를 찾을 수 없습니다.')
  if(existing)Object.assign(existing,{name,position:position||existing.position,phone})
  else contacts.push({...emptyContactRow(),name,position,phone})
  return {...plan,reviews,draft:{...plan.draft,contacts},changes:[...plan.changes,(existing?'담당자 확인 수정: ':'담당자 확인 추가: ')+(name||position)+' '+phone]}
}
export function contactRowChanged(a:ContactRow|undefined,b:ContactRow|undefined):boolean {
  if(!a||!b)return a!==b
  return normalizeContactText(a.name)!==normalizeContactText(b.name)||normalizeContactText(a.position)!==normalizeContactText(b.position)||normalizeContactNumber(a.phone)!==normalizeContactNumber(b.phone)
}
export function updateReviewContactRow(plan:ContactImportPlan,key:string,value:Partial<ContactRow>|null):ContactImportPlan {
  const before=plan.before?.contacts.find(r=>r.rowKey===key)
  const current=plan.draft.contacts.find(r=>r.rowKey===key)
  if(!current)return plan
  const contacts=value===null?(before?plan.draft.contacts.map(r=>r.rowKey===key?{...before}:r):plan.draft.contacts.filter(r=>r.rowKey!==key)):plan.draft.contacts.map(r=>r.rowKey===key?{...r,...value}:r)
  const draft={...plan.draft,contacts}
  const changed=contacts.some(r=>contactRowChanged(plan.before?.contacts.find(b=>b.rowKey===r.rowKey),r)&&Boolean(r.name||r.position||r.phone))
  const meta=fields.some(k=>draft[k]!== (plan.before?.[k]??''))||JSON.stringify(draft.generalRequest)!==JSON.stringify(plan.before?.generalRequest)
  return {...plan,draft,changes:changed||meta?['선택한 연락처 및 회사 정보 변경']:[]}
}

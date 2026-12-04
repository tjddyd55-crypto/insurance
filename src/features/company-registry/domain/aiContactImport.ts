import type { ContactCompanyCardDraft } from './contactCardWorkspaceModel'
import { emptyContactRow, newCardKey } from './contactCardWorkspaceModel'
import { buildStaticCompanyCode } from './companyCode'
import { EMPTY_GENERAL_REQUEST, type GeneralRequestFields } from './generalRequestFields'
import type { InsuranceCategory } from './insuranceConstants'
import type { InsuranceCompanyContactDraft } from './types'

export type ExtractedCompany = { name:string; category:InsuranceCategory; customerCenter:string; systemPhone:string; incallNumber:string; visitInfo:string; contacts:InsuranceCompanyContactDraft[]; general:GeneralRequestFields }
export type ContactImportPlan = { draft:ContactCompanyCardDraft; before?:ContactCompanyCardDraft; changes:string[] }
const aliases:Record<string,string>={'처브라이프':'처브생명','처브라이프생명':'처브생명','처브라이프생명보험':'처브생명','chubblife':'처브생명','메트라이프생명':'메트라이프','nh농협생명':'농협생명','신한라이프생명':'신한라이프','kb라이프생명':'kb라이프','bnp파리바카디프생명':'카디프생명','카디프생명보험':'카디프생명','ibk연금보험':'ibk연금','푸본현대':'푸본현대생명','dgb생명':'im라이프','아이엠라이프':'im라이프','im라이프생명':'im라이프','mg손해보험':'mg손보','예별손해보험':'mg손보','aia':'aia생명','aia생명보험':'aia생명','에이아이에이생명':'aia생명','에이아이에이생명보험':'aia생명','kb손해보험':'kb손보','db손해보험':'db손보','농협손해보험':'농협손보','nh농협손해보험':'농협손보','롯데손해보험':'롯데손보','한화손해보험':'한화손보','하나손해보험':'하나손보','라이나손해보험':'라이나손보','미래에셋생명':'미래에셋','메리츠':'메리츠화재','에별손해':'mg손보','예별손해':'mg손보'}
const clean=(v:unknown)=>typeof v==='string'?v.trim():''
const nameKey=(v:string)=>clean(v).normalize('NFKC').replace(/\s/g,'').toLowerCase()
export function companyKey(v:string,cat:InsuranceCategory){const k=nameKey(v).replace(cat==='GENERAL'?/일반보험|일반/g:/$^/g,'').replace(/\(mg\)/g,'');return aliases[k]||k}
const digits=(v:string)=>v.replace(/[^0-9]/g,'')
// Ignore formatting only; preserve extension, range, slash and other routing markers.
export function normalizeContactNumber(v:string):string {
  return clean(v).normalize('NFKC').replace(/[\s\-‐‑‒–—]/g,'').replace(/～/g,'~')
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
    const changes:string[]=[]
    if(!before)changes.push('신규 보험회사')
    if(row.category==='GENERAL'){
      const general={...(draft.generalRequest||EMPTY_GENERAL_REQUEST)}
      for(const k of Object.keys(EMPTY_GENERAL_REQUEST) as (keyof GeneralRequestFields)[]){const v=clean(row.general?.[k]);if(v&&(['phone','fax'].includes(k)?normalizeContactNumber(v)!==normalizeContactNumber(general[k]):v!==general[k])){changes.push(generalLabels[k]+': '+(general[k]||'미등록')+' → '+v);general[k]=v}}
      draft.generalRequest=general
      if(!Object.values(general).some(Boolean)){warnings.push(row.name+': 일반보험 정보 없음');continue}
    }else{
      for(const k of fields){const v=clean(row[k]);if(v&&(k==='visitInfo'?v!==draft[k]:normalizeContactNumber(v)!==normalizeContactNumber(draft[k]))){changes.push(labels[k]+': '+(draft[k]||'미등록')+' → '+v);draft[k]=v}}
      for(const c of Array.isArray(row.contacts)?row.contacts:[]){
        const name=clean(c.name),phone=clean(c.phone),position=clean(c.position)
        if(!name||digits(phone).length<8){warnings.push(row.name+': 불완전한 담당자 '+name);continue}
        const same=draft.contacts.filter(p=>nameKey(p.name)===nameKey(name))
        if(!same.length&&draft.contacts.some(p=>normalizeContactNumber(p.phone)===normalizeContactNumber(phone))){warnings.push(row.name+' '+name+': 기존 담당자와 전화번호가 같습니다. 이름 확인 필요');continue}
        if(same.length>1){warnings.push(row.name+' '+name+': 동명이인 확인 필요');continue}
        if(same.length===1){const p=same[0];if(normalizeContactNumber(p.phone)!==normalizeContactNumber(phone)||(position&&p.position!==position)){changes.push(name+': '+p.position+' '+p.phone+' → '+(position||p.position)+' '+phone);p.phone=phone;if(position)p.position=position}}
        else{changes.push('담당자 추가: '+name+' '+position+' '+phone);draft.contacts.push({...emptyContactRow(),name,position,phone})}
      }
      if(!before&&!draft.contacts.length){warnings.push(row.name+': 신규 담당자 정보 없음');continue}
    }
    plans.push({draft,before,changes})
  }
  return {plans,warnings}
}

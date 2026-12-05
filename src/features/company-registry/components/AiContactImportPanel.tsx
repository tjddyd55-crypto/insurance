import { useEffect, useRef, useState } from 'react'
import FileUploader from '../../../components/common/FileUploader'
import '../../ai-secretary/components/GaNewsletterAiWorkspace.css'
import { apiRequest } from '../../../lib/apiClient'
import { CompanyCard } from './CompanyCard'
import type { CompanyDirectoryEntry } from '../domain/types'
import type { ContactCompanyCardDraft } from '../domain/contactCardWorkspaceModel'
import { FormButton } from '../../../components/form'
import { listCompanyDirectory } from '../api/companyRegistryApi'
import { directoryEntryToCardDraft } from '../domain/contactCardWorkspaceModel'
import { groupCompanyDirectoryEntriesByMasterId } from '../utils/companyDirectoryViewGrouping'
import { companyKey, normalizeContactNumber, normalizeContactText, buildContactImportPlan, reviewContact, contactRowChanged, updateReviewContactRow, type ContactReview, type ExtractedCompany, type ContactImportPlan } from '../domain/aiContactImport'
import { saveContactCardWorkspace, formatSaveResultsMessage } from '../utils/saveContactCardWorkspace'

function AttachmentPreview({file}:{file:File}){
  const [src,setSrc]=useState('')
  useEffect(()=>{if(!file.type.startsWith('image/'))return;const url=URL.createObjectURL(file);setSrc(url);return()=>URL.revokeObjectURL(url)},[file])
  return src?<img src={src} alt={file.name} className="ga-news-ai__image"/>:null
}
const metaFields=['customerCenter','systemPhone','incallNumber','visitInfo'] as const
const metaLabels={customerCenter:'고객센터',systemPhone:'전산문의',incallNumber:'인콜',visitInfo:'방문일'} as const
const personFields=['position','name','phone'] as const
const fieldLabels={position:'직책',name:'이름',phone:'전화번호'} as const
function ProposalInput({value,label,busy,changed,onChange}:{value:string;label:string;busy:boolean;changed:boolean;onChange:(v:string)=>void}){
 return <input aria-label={label} className="admin-form-input" value={value} disabled={busy} onChange={e=>onChange(e.target.value)} style={{width:'100%',minWidth:0,boxSizing:'border-box',padding:'5px 4px',fontSize:13,color:changed?'#166534':undefined,background:'#fff'}}/>
}
function InlineProposalCard({plan,busy,onEdit,onMetaEdit,onResolve,onApply,selected,onSelect}:{plan:ContactImportPlan;busy:boolean;onEdit:(key:string,value:Parameters<typeof updateReviewContactRow>[2])=>void;onMetaEdit:(key:string,value:string,general:boolean)=>void;onResolve:(id:string,target:string,value:ContactReview['incoming'])=>void;onApply:()=>void;selected:boolean;onSelect:(checked:boolean)=>void}){
 const draft=plan.draft, before=plan.before
 const original=before?.contacts.filter(p=>p.name||p.position||p.phone)??[]
 const entry:CompanyDirectoryEntry={id:draft.companyId??0,companyCode:draft.companyCode,category:draft.category,name:draft.companyName,customerCenter:before?.customerCenter??'',systemPhone:before?.systemPhone??'',incallNumber:before?.incallNumber??'',visitInfo:before?.visitInfo??'',contacts:original.map((p,i)=>({...p,id:i+1,companyId:draft.companyId??0})),general:null}
 const editPerson=(row:ContactCompanyCardDraft['contacts'][number],old?:ContactCompanyCardDraft['contacts'][number])=>{
 const input=(key:typeof personFields[number])=><ProposalInput key={key} label={fieldLabels[key]} value={row[key]} busy={busy} changed={!old||(key==='phone'?normalizeContactNumber(old[key])!==normalizeContactNumber(row[key]):normalizeContactText(old[key])!==normalizeContactText(row[key]))} onChange={v=>onEdit(row.rowKey,{[key]:v})}/>
 return <div key={row.rowKey} className="contact-row ai-contact-proposal-person" style={{background:'#f0fdf4',minWidth:0}}>
 <div className="position" style={{minWidth:0}}>{input('position')}</div><div className="contact-row-main"><div className="name" style={{minWidth:0}}>{input('name')}</div><div className="phone" style={{minWidth:0}}>{input('phone')}</div></div><div className="actions actions-mini"><button type="button" aria-label="변경 제외" disabled={busy} onClick={()=>onEdit(row.rowKey,null)}>×</button></div></div>
 }
 const footer=<div style={{borderTop:'1px solid #e5e7eb',paddingTop:8,marginTop:8,display:'flex',gap:8,alignItems:'center',justifyContent:'space-between'}}><label><input type="checkbox" checked={selected} disabled={busy||!plan.changes.length||Boolean(plan.reviews?.length)} onChange={e=>onSelect(e.target.checked)}/> 선택</label><FormButton htmlType="button" disabled={busy||!plan.changes.length||Boolean(plan.reviews?.length)} onClick={onApply}>적용하기</FormButton></div>
 const pending=(plan.reviews??[]).map(review=><UnmatchedProposal key={review.id} review={review} plan={plan} busy={busy} onResolve={onResolve}/>)
 if(draft.category==='GENERAL'){
 const labels:Record<string,string>={manager:'담당자',phone:'전화번호',fax:'FAX',email:'이메일',businessHours:'업무시간',callHours:'전화 상담',faxHours:'팩스 접수',method:'설계의뢰 방법',notes:'업무 안내'}
 return <article className="company-card"><div className="company-card__header"><h3 className="company-card__title">{draft.companyName}</h3></div><div className="company-info-block">{Object.entries(draft.generalRequest??{}).map(([key,value])=>{const old=Object.entries(before?.generalRequest??{}).find(([k])=>k===key)?.[1]??'';if(!old&&!value)return null;return <div key={key}><div className="info-row"><span className="label">{labels[key]??key}</span><span className="value">{old||'—'}</span><span/></div>{old!==value&&<div className="info-row" style={{background:'#f0fdf4'}}><span className="label">{labels[key]??key}</span><ProposalInput value={value} label={labels[key]??key} busy={busy} changed onChange={v=>onMetaEdit(key,v,true)}/><button type="button" disabled={busy} onClick={()=>onMetaEdit(key,old,true)}>×</button></div>}</div>})}</div>{footer}</article>
 }
 return <CompanyCard variant="directory" entry={entry} inlineEdit={{
 field:key=>draft[key]!== (before?.[key]??'')?<div className="info-row" style={{background:'#f0fdf4'}}><span className="label">{metaLabels[key]}</span><ProposalInput label={metaLabels[key]} value={draft[key]} busy={busy} changed onChange={v=>onMetaEdit(key,v,false)}/><div className="info-row-actions"><button type="button" aria-label="변경 제외" disabled={busy} onClick={()=>onMetaEdit(key,before?.[key]??'',false)}>×</button></div></div>:null,
 contact:id=>{const old=original[id-1];const row=draft.contacts.find(p=>p.rowKey===old?.rowKey);return row&&contactRowChanged(old,row)?editPerson(row,old):null},
 appended:<>{draft.contacts.filter(p=>(p.name||p.position||p.phone)&&!original.some(o=>o.rowKey===p.rowKey)).map(p=>editPerson(p))}{pending}</>,
 footer
 }}/>
}
function UnmatchedProposal({review,plan,busy,onResolve}:{review:ContactReview;plan:ContactImportPlan;busy:boolean;onResolve:(id:string,target:string,value:ContactReview['incoming'])=>void}){
 const [value,setValue]=useState(review.incoming)
 const [target,setTarget]=useState('')
 const candidates=plan.draft.contacts.filter(p=>review.candidates.includes(p.rowKey))
 return <div style={{borderTop:'1px solid #ddd',padding:'8px 0'}}><small>일치하는 담당자를 확정할 수 없습니다.</small><div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:4}}>{personFields.map(key=><ProposalInput key={key} value={value[key]} label={fieldLabels[key]} changed busy={busy} onChange={v=>setValue(p=>({...p,[key]:v}))}/>)}</div><select aria-label="기존 담당자 연결" value={target} disabled={busy} onChange={e=>setTarget(e.target.value)}><option value="">기존 담당자 확인</option>{candidates.map(p=><option key={p.rowKey} value={p.rowKey}>{p.position} {p.name} {p.phone}</option>)}<option value="add">별도 신규 담당자</option></select><FormButton htmlType="button" disabled={busy||!target} onClick={()=>onResolve(review.id,target,value)}>확정</FormButton><button type="button" disabled={busy} onClick={()=>onResolve(review.id,'keep',value)}>제외</button></div>
}
type Extraction={companies:ExtractedCompany[];warnings:string[]}
export function AiContactImportPanel({token,onSaved}:{token:string;onSaved:()=>Promise<void>}){
  const [text,setText]=useState('')
  const [files,setFiles]=useState<File[]>([])
  const [busy,setBusy]=useState(false)
  const [plans,setPlans]=useState<ContactImportPlan[]>([])
  const [warnings,setWarnings]=useState<string[]>([])
  const [selected,setSelected]=useState<Set<string>>(new Set())
  const [message,setMessage]=useState('')
  const [done,setDone]=useState(false)
  const [showSame,setShowSame]=useState(false)
  const [progress,setProgress]=useState<{label:string;done:number;total:number}|null>(null)
  const [savedCount,setSavedCount]=useState(0)
  const analysisRef=useRef<AbortController|null>(null)
  const [elapsed,setElapsed]=useState(0)
  const [analyzing,setAnalyzing]=useState(false)
  useEffect(()=>{if(!analyzing)return;const start=Date.now();const timer=window.setInterval(()=>setElapsed(Math.floor((Date.now()-start)/1000)),1000);return()=>window.clearInterval(timer)},[analyzing])
  useEffect(()=>()=>analysisRef.current?.abort(),[])

  async function analyze(){
    if(analysisRef.current||busy)return
    const controller=new AbortController();analysisRef.current=controller;setElapsed(0);setAnalyzing(true)
    let timedOut=false
    const timer=window.setTimeout(()=>{timedOut=true;controller.abort()},195000)
    const abortable=<T,>(promise:Promise<T>):Promise<T>=>new Promise((resolve,reject)=>{if(controller.signal.aborted){reject(new Error('분석 중단'));return}const stop=()=>reject(new Error('분석 중단'));controller.signal.addEventListener('abort',stop,{once:true});promise.then(resolve,reject).finally(()=>controller.signal.removeEventListener('abort',stop))})
    setBusy(true);setMessage('');setPlans([]);setWarnings([]);setDone(false);setSavedCount(0);setShowSame(false);setProgress({label:'자료 준비 중',done:0,total:1})
    try{
      const rows:ExtractedCompany[]=[];const notes:string[]=[];let input=text.trim()
      const images:File[]=[]
      for(const file of files){
        if(file.size>6*1024*1024)throw new Error('파일당 최대 6MB입니다.')
        if(/^image\/(png|jpeg|webp)$/.test(file.type)){images.push(file);continue}
        if(/\.xlsx?$/i.test(file.name)){
          const XLSX=await import('xlsx')
          const wb=XLSX.read(await file.arrayBuffer(),{type:'array'})
          for(const sheet of wb.SheetNames)input+='\n'+sheet+'\n'+XLSX.utils.sheet_to_csv(wb.Sheets[sheet])
        }else if(/\.(csv|txt)$/i.test(file.name)){input+='\n'+await file.text()}
        else throw new Error('JPG, PNG, WebP, Excel, CSV, TXT 파일만 지원합니다.')
      }
      if(input.length>60000)throw new Error('텍스트/엑셀 내용이 너무 많습니다. 나누어 등록하세요.')
      if(!input&&!images.length)throw new Error('자료를 입력하세요.')
      const total=images.length+(input?1:0)+1;let processed=0
      setProgress({label:'AI 연락처 분석 중',done:0,total})
      const request=async (body:{text:string;image?:string})=>{
        const result=await abortable(apiRequest<Extraction>('/api/company/ai-extract',{method:'POST',token,signal:controller.signal,body:JSON.stringify(body)}))
        rows.push(...result.companies);notes.push(...result.warnings);setProgress({label:'AI 연락처 분석 중',done:++processed,total})
      }
      if(input)await request({text:input})
      if(controller.signal.aborted)throw new Error('분석 중단')
      for(const file of images){
        const image=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error('이미지를 읽지 못했습니다.'));reader.readAsDataURL(file)})
        if(controller.signal.aborted)throw new Error('분석 중단')
        await request({text:'',image})
      }
      setProgress({label:'기존 연락처 비교 중',done:processed,total})
      const baseline=groupCompanyDirectoryEntriesByMasterId(await abortable(listCompanyDirectory(token))).map(directoryEntryToCardDraft)
      const result=buildContactImportPlan(rows,baseline)
      result.plans=result.plans.map(plan=>{let next=plan;for(const review of plan.reviews??[]){if(review.candidates.length!==1||!review.reason.startsWith('기존 담당자와 전화번호가 같습니다'))continue;try{next=reviewContact(next,review.id,review.candidates[0],review.incoming)}catch{/* keep ambiguous or invalid proposal unresolved */}}return next})
      setPlans(result.plans);setWarnings([...new Set([...notes.filter(n=>typeof n==='string'&&n.trim()).map(n=>n.replace(/customerCenter/g,'고객센터').replace(/systemPhone/g,'전산문의').replace(/incallNumber/g,'인콜번호').replace(/visitInfo/g,'방문일').replace(/GENERAL/g,'일반보험')), ...result.warnings])]);setSelected(new Set());setDone(true)
    }catch(e){setMessage(controller.signal.aborted?(timedOut?'분석 응답 제한 시간을 초과했습니다. 저장된 내용은 없습니다. 다시 분석하거나 자료를 나누어 주세요.':'분석 대기를 취소했습니다. 서버에서 이미 시작한 AI 요청은 완료될 수 있습니다.'):e instanceof Error?e.message:'AI 분석 실패')}finally{window.clearTimeout(timer);analysisRef.current=null;setAnalyzing(false);setBusy(false);setProgress(null)}
  }
  async function save(onlyKey?:string){
    const chosen=plans.filter(p=>(onlyKey?p.draft.cardKey===onlyKey:selected.has(p.draft.cardKey))&&p.changes.length&&!p.reviews?.length)
    if(!chosen.length)return
    setBusy(true);setMessage('');setProgress({label:'선택한 연락처 저장 중',done:0,total:chosen.length})
    try{
      const fresh=groupCompanyDirectoryEntriesByMasterId(await listCompanyDirectory(token)).map(directoryEntryToCardDraft)
      const stable=(d:ContactImportPlan['draft'])=>JSON.stringify({...d,contacts:d.contacts.map(({name,position,phone})=>({name,position,phone}))})
      for(const p of chosen){
        if(p.before){const now=fresh.find(d=>d.cardKey===p.before?.cardKey);if(!now||stable(now)!==stable(p.before))throw new Error('기존 연락처가 변경되었습니다. 다시 분석하세요.')}
        else if(fresh.some(d=>d.category===p.draft.category&&companyKey(d.companyName,d.category)===companyKey(p.draft.companyName,p.draft.category)))throw new Error('신규 보험회사가 이미 등록되었습니다. 다시 분석하세요.')
      }
      const result=await saveContactCardWorkspace({token,mode:'ga',drafts:chosen.map(p=>p.draft),baseline:chosen.flatMap(p=>p.before?[p.before]:[]),personalContacts:[]})
      setMessage(formatSaveResultsMessage(result));const ok=new Set(result.filter(r=>r.ok).map(r=>r.cardKey));setSavedCount(prev=>prev+ok.size);setPlans(prev=>prev.filter(p=>!ok.has(p.draft.cardKey)));setSelected(prev=>new Set([...prev].filter(k=>!ok.has(k))));await onSaved()
    }catch(e){setMessage(e instanceof Error?e.message:'저장 실패')}finally{setBusy(false)}
  }
  const changed=plans.filter(p=>p.changes.length&&!p.reviews?.length)
  const reviewCount=plans.reduce((n,p)=>n+(p.reviews?.length??0),0)
  function applyReview(key:string,id:string,target:string,value:ContactReview['incoming']){try{const plan=plans.find(p=>p.draft.cardKey===key);if(!plan)return;const next=reviewContact(plan,id,target,value);setPlans(prev=>prev.map(p=>p.draft.cardKey===key?next:p));setMessage('')}catch(e){setMessage(e instanceof Error?e.message:'확인 처리 실패')}}
  function editRow(key:string,rowKey:string,value:Parameters<typeof updateReviewContactRow>[2]){setPlans(prev=>prev.map(p=>p.draft.cardKey===key?updateReviewContactRow(p,rowKey,value):p));setSelected(prev=>{const next=new Set(prev);next.delete(key);return next})}
  function editMeta(cardKey:string,key:string,value:string,general:boolean){
    setPlans(prev=>prev.map(p=>{
      if(p.draft.cardKey!==cardKey)return p
      const draft=general?{...p.draft,generalRequest:{...p.draft.generalRequest!,[key]:value}}:{...p.draft,[key]:value}
      const metaChanged=metaFields.some(k=>draft[k]!== (p.before?.[k]??''))||JSON.stringify(draft.generalRequest??{})!==JSON.stringify(p.before?.generalRequest??{})
      const peopleChanged=draft.contacts.some(row=>Boolean(row.name||row.position||row.phone)&&contactRowChanged(p.before?.contacts.find(b=>b.rowKey===row.rowKey),row))
      return {...p,draft,changes:metaChanged||peopleChanged?['선택한 회사 정보 변경']:[]}
    }))
    setSelected(prev=>{const next=new Set(prev);next.delete(cardKey);return next})
  }
  function resetPreview(){setPlans([]);setSelected(new Set());setDone(false);setWarnings([]);setMessage('');setSavedCount(0);setShowSame(false)}
  function addFiles(incoming:FileList|File[]){
    if(busy)return
    const allowed=Array.from(incoming).filter(f=>f.size>0&&f.size<=6*1024*1024&&(/^(image\/(png|jpeg|webp))$/.test(f.type)||/\.(xlsx?|csv|txt)$/i.test(f.name)))
    resetPreview()
    setFiles(prev=>{const next=[...prev];for(const f of allowed){if(!next.some(x=>x.name===f.name&&x.size===f.size&&x.lastModified===f.lastModified))next.push(f)}return next.slice(0,5)})
    if(allowed.length!==incoming.length)setMessage('지원되는 파일만 첨부하세요. 파일당 최대 6MB입니다.')
    else if(files.length+allowed.length>5)setMessage('최대 5개까지 첨부할 수 있습니다.')
  }
  return <section className="card ga-news-ai" aria-label="AI 연락처 등록" style={{marginBottom:16,maxWidth:'none'}}>
    <h2 style={{fontSize:'1.25rem'}}>AI 연락처 등록</h2>
    <p className="insurer-news-muted">사진·엑셀·텍스트로 연락처를 등록하세요. 외부 AI 처리에 필요한 업무용 정보만 첨부하세요. 원본에 없는 기존 정보는 삭제하지 않습니다.</p>
    <div className="ga-news-ai__inputs">
      <div className="field"><span className="field__label">파일 첨부 (최대 5개)</span><FileUploader accept="image/jpeg,image/png,image/webp,.xlsx,.xls,.csv,.txt" disabled={busy} onFiles={addFiles} primaryHint="파일을 드래그하거나 클릭하여 선택하세요." hintLines={['JPG · PNG · WEBP · Excel · CSV · TXT (각 최대 6MB)']}/></div>
      <label className="field"><span className="field__label">연락처 내용</span><textarea className="admin-form-input" rows={4} value={text} disabled={busy} onChange={e=>{setText(e.target.value);resetPreview()}} placeholder="연락처 텍스트 붙여넣기"/></label>
    </div>
    {files.length>0&&<div className="ga-news-ai__grid">{files.map((f,i)=><div className="ga-news-ai__item" key={f.name+f.lastModified+i}><AttachmentPreview file={f}/><div className="ga-news-ai__item-body"><span className="ga-news-ai__name" title={f.name}>{f.name}</span><FormButton htmlType="button" variant="secondary" disabled={busy} onClick={()=>{setFiles(prev=>prev.filter((_,j)=>j!==i));resetPreview()}}>제외</FormButton></div></div>)}</div>}
    <div className="ga-news-ai__actions"><FormButton htmlType="button" variant="primary" disabled={busy||(!text.trim()&&!files.length)} onClick={()=>void analyze()}>{busy?'처리 중…':'AI 분석 및 비교'}</FormButton></div>
    {busy&&progress&&<div className="ga-news-ai__progress" role="status"><strong>{progress.label}</strong><progress value={analyzing&&progress.done===0?undefined:progress.done} max={progress.total} aria-label={progress.label}/><small>{progress.done}/{progress.total} 단계 완료{analyzing?' · 경과 '+elapsed+'초':''}</small>{analyzing&&<><small>AI 응답을 받는 중입니다. 실제 분석 비율은 제공되지 않습니다.</small><FormButton htmlType="button" variant="secondary" onClick={()=>analysisRef.current?.abort()}>분석 대기 취소</FormButton></>}</div>}
    {message&&<p role="status">{message}</p>}
    {savedCount>0&&<p role="status" style={{color:'#168044',fontWeight:600}}>저장 완료: {savedCount}개 보험회사</p>}
    {warnings.length>0&&<details><summary>확인 필요 {warnings.length}건 · 펼쳐서 확인</summary><ul>{warnings.map((w,i)=><li key={i}>{w}</li>)}</ul></details>}
    {done&&<><h2 style={{fontSize:'1.15rem'}}>AI 연락처 분석 완료</h2><div style={{display:'grid',gridTemplateColumns:'repeat(4,minmax(0,1fr))',gap:6}}>{[['신규',plans.filter(p=>!p.before).length],['변경',plans.filter(p=>p.before&&p.changes.length).length],['동일',plans.filter(p=>!p.changes.length).length],['확인 필요',warnings.length+reviewCount]].map(([label,count])=><div key={label} style={{border:'1px solid #dbe2e8',borderRadius:8,padding:8,textAlign:'center'}}><strong style={{display:'block',fontSize:'1.3rem'}}>{count}</strong><small>{label}</small></div>)}</div>
    <label><input type="checkbox" checked={showSame} onChange={e=>setShowSame(e.target.checked)}/> 동일한 보험회사도 표시</label>
    <label><input type="checkbox" disabled={busy||!changed.length} checked={changed.length>0&&changed.every(p=>selected.has(p.draft.cardKey))} onChange={e=>setSelected(e.target.checked?new Set(changed.map(p=>p.draft.cardKey)):new Set())}/> 변경 내용 전체 선택</label>
    <div className="insurance-contacts-cards" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,380px),1fr))',gap:12,alignItems:'start'}}>{plans.filter(p=>showSame||p.changes.length||p.reviews?.length).map(p=><InlineProposalCard key={p.draft.cardKey} plan={p} busy={busy} selected={selected.has(p.draft.cardKey)} onSelect={checked=>setSelected(prev=>{const next=new Set(prev);if(checked)next.add(p.draft.cardKey);else next.delete(p.draft.cardKey);return next})} onEdit={(key,value)=>editRow(p.draft.cardKey,key,value)} onMetaEdit={(key,value,general)=>editMeta(p.draft.cardKey,key,value,general)} onResolve={(id,target,value)=>applyReview(p.draft.cardKey,id,target,value)} onApply={()=>void save(p.draft.cardKey)}/>)}</div>
    <FormButton disabled={busy||!changed.some(p=>selected.has(p.draft.cardKey))} onClick={()=>void save()}>선택한 {changed.filter(p=>selected.has(p.draft.cardKey)).length}개 보험회사 저장</FormButton></>}
  </section>
}

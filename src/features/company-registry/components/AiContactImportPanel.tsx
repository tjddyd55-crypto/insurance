import { useState } from 'react'
import FileUploader from '../../../components/common/FileUploader'
import '../../ai-secretary/components/GaNewsletterAiWorkspace.css'
import { apiRequest } from '../../../lib/apiClient'
import { FormButton } from '../../../components/form'
import { listCompanyDirectory } from '../api/companyRegistryApi'
import { directoryEntryToCardDraft } from '../domain/contactCardWorkspaceModel'
import { groupCompanyDirectoryEntriesByMasterId } from '../utils/companyDirectoryViewGrouping'
import { buildContactImportPlan, type ExtractedCompany, type ContactImportPlan } from '../domain/aiContactImport'
import { saveContactCardWorkspace, formatSaveResultsMessage } from '../utils/saveContactCardWorkspace'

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
  async function analyze(){
    setBusy(true);setMessage('');setPlans([]);setWarnings([]);setDone(false)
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
      const request=async (body:{text:string;image?:string})=>{
        const result=await apiRequest<Extraction>('/api/company/ai-extract',{method:'POST',token,body:JSON.stringify(body)})
        rows.push(...result.companies);notes.push(...result.warnings)
      }
      if(input)await request({text:input})
      for(const file of images){
        const image=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error('이미지를 읽지 못했습니다.'));reader.readAsDataURL(file)})
        await request({text:'',image})
      }
      const baseline=groupCompanyDirectoryEntriesByMasterId(await listCompanyDirectory(token)).map(directoryEntryToCardDraft)
      const result=buildContactImportPlan(rows,baseline)
      setPlans(result.plans);setWarnings([...notes,...result.warnings]);setSelected(new Set());setDone(true)
    }catch(e){setMessage(e instanceof Error?e.message:'AI 분석 실패')}finally{setBusy(false)}
  }
  async function save(){
    const chosen=plans.filter(p=>selected.has(p.draft.cardKey)&&p.changes.length)
    if(!chosen.length)return
    setBusy(true);setMessage('')
    try{
      const fresh=groupCompanyDirectoryEntriesByMasterId(await listCompanyDirectory(token)).map(directoryEntryToCardDraft)
      const stable=(d:ContactImportPlan['draft'])=>JSON.stringify({...d,contacts:d.contacts.map(({name,position,phone})=>({name,position,phone}))})
      for(const p of chosen){
        if(p.before){const now=fresh.find(d=>d.cardKey===p.before?.cardKey);if(!now||stable(now)!==stable(p.before))throw new Error('기존 연락처가 변경되었습니다. 다시 분석하세요.')}
        else if(fresh.some(d=>d.category===p.draft.category&&d.companyName===p.draft.companyName))throw new Error('신규 보험회사가 이미 등록되었습니다. 다시 분석하세요.')
      }
      const result=await saveContactCardWorkspace({token,mode:'ga',drafts:chosen.map(p=>p.draft),baseline:chosen.flatMap(p=>p.before?[p.before]:[]),personalContacts:[]})
      setMessage(formatSaveResultsMessage(result));const ok=new Set(result.filter(r=>r.ok).map(r=>r.cardKey));setPlans(prev=>prev.filter(p=>!ok.has(p.draft.cardKey)));setSelected(prev=>new Set([...prev].filter(k=>!ok.has(k))));await onSaved()
    }catch(e){setMessage(e instanceof Error?e.message:'저장 실패')}finally{setBusy(false)}
  }
  const changed=plans.filter(p=>p.changes.length)
  function resetPreview(){setPlans([]);setSelected(new Set());setDone(false);setWarnings([]);setMessage('')}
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
    {files.length>0&&<div className="ga-news-ai__grid">{files.map((f,i)=><div className="ga-news-ai__item" key={f.name+f.lastModified+i}><div className="ga-news-ai__item-body"><span className="ga-news-ai__name" title={f.name}>{f.name}</span><FormButton htmlType="button" variant="secondary" disabled={busy} onClick={()=>{setFiles(prev=>prev.filter((_,j)=>j!==i));resetPreview()}}>제외</FormButton></div></div>)}</div>}
    <div className="ga-news-ai__actions"><FormButton htmlType="button" variant="primary" disabled={busy||(!text.trim()&&!files.length)} onClick={()=>void analyze()}>{busy?'처리 중…':'AI 분석 및 비교'}</FormButton></div>
    {message&&<p role="status">{message}</p>}
    {warnings.length>0&&<details open><summary>확인 필요 {warnings.length}건</summary><ul>{warnings.map((w,i)=><li key={i}>{w}</li>)}</ul></details>}
    {done&&<><p>신규 {plans.filter(p=>!p.before).length}개 · 변경 {plans.filter(p=>p.before&&p.changes.length).length}개 · 동일 {plans.filter(p=>!p.changes.length).length}개</p>
    <label><input type="checkbox" disabled={busy||!changed.length} checked={changed.length>0&&changed.every(p=>selected.has(p.draft.cardKey))} onChange={e=>setSelected(e.target.checked?new Set(changed.map(p=>p.draft.cardKey)):new Set())}/> 변경 내용 전체 선택</label>
    {plans.map(p=><div key={p.draft.cardKey} style={{border:'1px solid #ddd',padding:10,borderRadius:6}}><label><input type="checkbox" disabled={busy||!p.changes.length} checked={selected.has(p.draft.cardKey)} onChange={e=>setSelected(prev=>{const next=new Set(prev);if(e.target.checked)next.add(p.draft.cardKey);else next.delete(p.draft.cardKey);return next})}/> <strong>{p.draft.companyName}</strong> · {p.draft.category==='GENERAL'?'일반보험':p.draft.category==='LIFE'?'생명보험':'손해보험'} · {!p.before?'신규':p.changes.length?'변경':'동일'}</label><ul>{p.changes.map((c,i)=><li key={i}>{c}</li>)}</ul></div>)}
    <FormButton disabled={busy||!selected.size} onClick={()=>void save()}>선택한 {selected.size}개 보험회사 저장</FormButton></>}
  </section>
}

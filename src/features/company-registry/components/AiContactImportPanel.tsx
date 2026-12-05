import { useEffect, useRef, useState } from 'react'
import FileUploader from '../../../components/common/FileUploader'
import '../../ai-secretary/components/GaNewsletterAiWorkspace.css'
import { formatPhone } from '../../contacts/utils/phone'
import { apiRequest } from '../../../lib/apiClient'
import { FormButton } from '../../../components/form'
import { listCompanyDirectory } from '../api/companyRegistryApi'
import { directoryEntryToCardDraft } from '../domain/contactCardWorkspaceModel'
import { groupCompanyDirectoryEntriesByMasterId } from '../utils/companyDirectoryViewGrouping'
import { companyKey, normalizeContactNumber, buildContactImportPlan, reviewContact, contactRowChanged, updateReviewContactRow, type ContactReview, type ExtractedCompany, type ContactImportPlan } from '../domain/aiContactImport'
import { saveContactCardWorkspace, formatSaveResultsMessage } from '../utils/saveContactCardWorkspace'

function AttachmentPreview({file}:{file:File}){
  const [src,setSrc]=useState('')
  useEffect(()=>{if(!file.type.startsWith('image/'))return;const url=URL.createObjectURL(file);setSrc(url);return()=>URL.revokeObjectURL(url)},[file])
  return src?<img src={src} alt={file.name} className="ga-news-ai__image"/>:null
}
function ReviewEditor({review,plan,busy,onResolve}:{review:ContactReview;plan:ContactImportPlan;busy:boolean;onResolve:(target:string,value:ContactReview['incoming'])=>void}){
 const [value,setValue]=useState(review.incoming)
 const [target,setTarget]=useState('keep')
 const candidates=plan.draft.contacts.filter(row=>review.candidates.includes(row.rowKey))
 const incomingName=value.name.trim()||value.position.trim()||'이름 미입력'
 return <div style={{border:'1px solid #d9ab67',borderRadius:8,padding:10,display:'grid',gap:10,minWidth:0,marginTop:8}}>
   <strong style={{overflowWrap:'anywhere'}}>{review.reason.startsWith('기존 담당자와 전화번호가 같습니다')?'동일 번호 · 담당자 확인':review.reason}</strong>
   <div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:'6px 8px',alignItems:'stretch'}}>
     <strong style={{background:'#f8fafc',borderRadius:6,padding:8,color:'#475569'}}>기존 정보</strong>
     <strong style={{background:'#f0fdf4',borderRadius:6,padding:8,color:'#166534'}}>AI 분석 정보</strong>
     {(['name','position','phone'] as const).map((key,i)=>{
       const label=['이름','직책 / 업무명','전화번호'][i]
       const chosen=candidates.find(row=>row.rowKey===target)??(candidates.length===1?candidates[0]:undefined)
       const comparable=(v:string)=>key==='phone'?normalizeContactNumber(v):v.trim().normalize('NFKC')
       const differs=Boolean(chosen&&comparable(chosen[key])!==comparable(value[key]))
       const display=(v:string)=>key==='phone'?formatPhone(v):v
       return <div key={key} style={{display:'contents'}}>
         <div style={{background:'#f8fafc',border:'1px solid #e5e7eb',borderRadius:6,padding:8,minWidth:0,overflowWrap:'anywhere',display:'flex',flexDirection:'column',gap:6}}>
           <span style={{fontSize:12,color:'#64748b'}}>{label}</span>
           {(chosen?[chosen]:candidates).map(row=><div key={row.rowKey} style={{minHeight:30,display:'flex',alignItems:'center',fontWeight:differs?600:400,color:differs?'#b91c1c':undefined}}>{key==='name'&&differs&&chosen&&Array.from(row.name).length===Array.from(value.name).length?Array.from(row.name).map((ch,j)=><span key={j} style={{background:ch!==Array.from(value.name)[j]?'#fee2e2':undefined,color:ch!==Array.from(value.name)[j]?'#b91c1c':'#334155'}}>{ch}</span>):display(row[key])||'—'}</div>)}
           {!candidates.length&&<span>—</span>}
         </div>
         <label style={{border:'1px solid '+(differs?'#86c99d':'#e5e7eb'),background:differs?'#f0fdf4':'#fff',borderRadius:6,padding:8,minWidth:0,display:'flex',flexDirection:'column',gap:6}}>
           <span style={{fontSize:12,color:'#64748b'}}>{label}{key==='name'?' (선택)':''}{differs?' · 변경':''}</span>
           <input className="admin-form-input" aria-label={'AI '+label} style={{width:'100%',minWidth:0,boxSizing:'border-box',padding:'6px 4px',color:differs?'#166534':undefined,fontWeight:differs?600:400}} disabled={busy} value={value[key]} onChange={e=>setValue(prev=>({...prev,[key]:e.target.value}))}/>

         </label>
       </div>
     })}
   </div>
   <fieldset disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0,display:'grid',gap:6}}>
     <legend style={{fontWeight:600,marginBottom:6}}>처리 방법 선택</legend>
     {[{key:'keep',label:'기존 정보 유지 / 이번 항목 제외'},...candidates.map(row=>({key:row.rowKey,label:(row.name||row.position||'기존 담당자')+' → '+incomingName+' 변경'})),{key:'add',label:incomingName+' 신규 추가'}].map(option=><label key={option.key} style={{display:'flex',alignItems:'flex-start',gap:8,padding:8,border:'1px solid '+(target===option.key?'#16a34a':'#e5e7eb'),borderRadius:6,background:target===option.key?'#f0fdf4':'#fff',cursor:busy?'default':'pointer',overflowWrap:'anywhere'}}><input type="radio" name={'contact-review-'+review.id} value={option.key} checked={target===option.key} onChange={()=>setTarget(option.key)} style={{flexShrink:0,marginTop:3}}/><span style={{minWidth:0}}>{option.label}</span></label>)}
   </fieldset>
   <FormButton htmlType="button" variant="primary" disabled={busy} onClick={()=>onResolve(target,value)}>선택 적용</FormButton>
 </div>
}
function ChangePreview({plan}:{plan:ContactImportPlan}){
 const before=plan.before
 const draft=plan.draft
 const fields=[['customerCenter','고객센터'],['systemPhone','전산문의'],['incallNumber','인콜번호'],['visitInfo','방문일 / 기타']] as const
 const generalLabels:Record<string,string>={manager:'담당자',phone:'전화번호',fax:'팩스',email:'이메일',businessHours:'업무시간',callHours:'전화 상담 시간',faxHours:'팩스 접수 시간',method:'설계의뢰 방법',notes:'업무 안내'}
 const rows:{label:string;old:string;next:string}[]=[]
 for(const [key,label] of fields){const old=before?.[key]??'',next=draft[key];if(old!==next)rows.push({label,old,next})}
 for(const [key,next] of Object.entries(draft.generalRequest??{})){const old=Object.entries(before?.generalRequest??{}).find(([k])=>k===key)?.[1]??'';if(old!==next)rows.push({label:generalLabels[key]??key,old,next})}
 for(const row of draft.contacts){
   if(!row.name&&!row.position&&!row.phone)continue
   const old=before?.contacts.find(b=>b.rowKey===row.rowKey)
   if(!contactRowChanged(old,row))continue
   if(!old){rows.push({label:'담당자 추가',old:'',next:[row.name,row.position,row.phone].filter(Boolean).join(' · ')});continue}
   for(const [key,label] of [['name','이름'],['position','직책'],['phone','전화번호']] as const){
     if(key==='phone'?normalizeContactNumber(old[key])===normalizeContactNumber(row[key]):old[key]===row[key])continue
     rows.push({label:(row.name||old.name||row.position)+' · '+label,old:old[key],next:row[key]})
   }
 }
 if(!rows.length)return null
 return <div style={{display:'grid',gap:8,marginTop:10}}>
   <div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:6,fontSize:12,fontWeight:600}}><span style={{color:'#64748b'}}>기존 정보</span><span style={{color:'#166534'}}>변경 정보</span></div>
   {rows.map((row,i)=><div key={i} style={{borderTop:'1px solid #e5e7eb',paddingTop:8,minWidth:0}}>
     <div style={{fontWeight:600,fontSize:13,marginBottom:5}}>{row.label}</div>
     <div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:6}}>
       <div style={{background:'#f8fafc',borderRadius:5,padding:7,color:row.old?'#b91c1c':'#64748b',overflowWrap:'anywhere',lineHeight:1.5}}>{row.old||'미등록'}</div>
       <div style={{background:'#f0fdf4',borderRadius:5,padding:7,color:'#166534',overflowWrap:'anywhere',lineHeight:1.5}}>{row.next||'미등록'}</div>
     </div>
   </div>)}
 </div>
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
      setPlans(result.plans);setWarnings([...new Set([...notes.filter(n=>typeof n==='string'&&n.trim()).map(n=>n.replace(/customerCenter/g,'고객센터').replace(/systemPhone/g,'전산문의').replace(/incallNumber/g,'인콜번호').replace(/visitInfo/g,'방문일').replace(/GENERAL/g,'일반보험')), ...result.warnings])]);setSelected(new Set());setDone(true)
    }catch(e){setMessage(controller.signal.aborted?(timedOut?'분석 응답 제한 시간을 초과했습니다. 저장된 내용은 없습니다. 다시 분석하거나 자료를 나누어 주세요.':'분석 대기를 취소했습니다. 서버에서 이미 시작한 AI 요청은 완료될 수 있습니다.'):e instanceof Error?e.message:'AI 분석 실패')}finally{window.clearTimeout(timer);analysisRef.current=null;setAnalyzing(false);setBusy(false);setProgress(null)}
  }
  async function save(){
    const chosen=plans.filter(p=>selected.has(p.draft.cardKey)&&p.changes.length&&!p.reviews?.length)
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
    <div style={{columns:'340px auto',columnGap:12}}>{plans.filter(p=>showSame||p.changes.length||p.reviews?.length).sort((a,b)=>Number(Boolean(b.reviews?.length))-Number(Boolean(a.reviews?.length))).map(p=><div key={p.draft.cardKey} style={{border:'1px solid #ddd',padding:12,borderRadius:8,minWidth:0,breakInside:'avoid',marginBottom:12,display:'inline-block',width:'100%',boxSizing:'border-box'}}><label><input type="checkbox" disabled={busy||!p.changes.length||Boolean(p.reviews?.length)} checked={selected.has(p.draft.cardKey)} onChange={e=>setSelected(prev=>{const next=new Set(prev);if(e.target.checked)next.add(p.draft.cardKey);else next.delete(p.draft.cardKey);return next})}/> <strong>{p.draft.companyName}</strong> · {p.draft.category==='GENERAL'?'일반보험':p.draft.category==='LIFE'?'생명보험':'손해보험'} · {p.reviews?.length?'확인 필요':!p.before?'신규':p.changes.length?'변경':'동일'}</label><ChangePreview plan={p}/>{p.reviews?.map(review=><ReviewEditor key={review.id} review={review} plan={p} busy={busy} onResolve={(target,value)=>applyReview(p.draft.cardKey,review.id,target,value)}/>)}{p.draft.category!=='GENERAL'&&p.draft.contacts.filter(row=>Boolean(row.name||row.position||row.phone)&&contactRowChanged(p.before?.contacts.find(b=>b.rowKey===row.rowKey),row)).map(row=><details key={row.rowKey}><summary>{row.name||row.position} · 수정 / 제외</summary>{(['name','position','phone'] as const).map((key,i)=><label key={key} style={{display:'block'}}>{['이름','직책','전화번호'][i]}<input className="admin-form-input" disabled={busy} value={row[key]} onChange={e=>editRow(p.draft.cardKey,row.rowKey,{[key]:e.target.value})}/></label>)}<FormButton htmlType="button" variant="secondary" disabled={busy} onClick={()=>editRow(p.draft.cardKey,row.rowKey,null)}>이 담당자 변경 제외</FormButton></details>)}</div>)}</div>
    <FormButton disabled={busy||!changed.some(p=>selected.has(p.draft.cardKey))} onClick={()=>void save()}>선택한 {changed.filter(p=>selected.has(p.draft.cardKey)).length}개 보험회사 저장</FormButton></>}
  </section>
}

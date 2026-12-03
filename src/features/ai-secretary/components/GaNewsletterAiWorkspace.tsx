import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { classifyGaNewsletterImage, createManagerNewsletter, listGaNewsletterPublishContexts, uploadNewsletterAttachments, type PublishContextApi } from '../../insurer-news/services/insurerNews.service'
import { validateInsurerNewsFile } from '../../insurer-news/utils/validateInsurerNewsFile'
import type { LocalAttachmentDraft } from '../../insurer-news/types'
import { FormButton } from '../../../components/form'
import { useNavigate } from 'react-router-dom'
import './GaNewsletterAiWorkspace.css'
import { summarizeNewsletterRegistration } from './gaNewsletterRegistrationProgress'
import FileUploader from '../../../components/common/FileUploader'

function ImagePreview({file}: {file: File}) {
  const [src, setSrc] = useState('')
  useEffect(() => { const url = URL.createObjectURL(file); setSrc(url); return () => URL.revokeObjectURL(url) }, [file])
  return src ? <img src={src} alt={file.name} className="ga-news-ai__image" /> : null
}

type Row = { id: string; file: File; code: string; status: 'pending' | 'review' | 'ready' | 'published' | 'uncertain'; message?: string }

export function GaNewsletterAiWorkspace({ embedded = false, onFinish }: { embedded?: boolean; onFinish?: () => void } = {}) {
  const { token } = useAuth()
  const navigate = useNavigate()
  const [progress, setProgress] = useState<{phase: string; done: number; total: number} | null>(null)
  const [detail, setDetail] = useState('')
  const [uploadedCount, setUploadedCount] = useState(0)
  const [options, setOptions] = useState<PublishContextApi[]>([])
  const [rows, setRows] = useState<Row[]>([])
  const [request, setRequest] = useState('원수사 소식지에 등록해 줘')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const lock = useRef(false)
  useEffect(() => {
    let live = true
    if (token) listGaNewsletterPublishContexts(token).then(value => { if (live) setOptions(value) }).catch(() => { if (live) setMessage('보험회사 목록을 불러오지 못했습니다.') })
    return () => { live = false }
  }, [token])
  const published = rows.filter(row => row.status === 'published')
  const summary = summarizeNewsletterRegistration(rows)
  const complete = !busy && summary.complete
  const sectionRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (complete) sectionRef.current?.scrollIntoView({ block: 'start' })
  }, [complete])
  function reset() { if (!lock.current) { setRows([]); setMessage(''); setProgress(null); setDetail(''); setUploadedCount(0) } }
  function finish() { reset(); if (onFinish) onFinish(); else navigate('/portal/newsletters') }
  function addFiles(files: FileList | File[]) {
    if (lock.current || complete) return
    setProgress(null)
    const next: Row[] = []
    for (const file of Array.from(files)) {
      const validation = validateInsurerNewsFile(file)
      if (!validation.ok || validation.kind !== 'image' || file.size === 0) { setMessage('이미지(JPG, PNG, WEBP, GIF)만 10MB 이하로 첨부하세요.'); continue }
      if ([...rows, ...next].some(row => row.file.name === file.name && row.file.size === file.size && row.file.lastModified === file.lastModified)) continue
      next.push({ id: crypto.randomUUID(), file, code: '', status: 'pending' })
    }
    if (rows.length + next.length > 50) setMessage('한 번에 최대 50장까지 첨부할 수 있습니다.')
    setRows(prev => [...prev, ...next].slice(0, 50))
  }
  function update(id: string, patch: Partial<Row>) { setRows(prev => prev.map(row => row.id === id ? { ...row, ...patch } : row)) }
  async function classify() {
    if (!token || lock.current || !request.trim() || !options.length) return
    lock.current = true; setBusy(true); setMessage('이미지별 보험회사 판별 중…')
    const pending = rows.filter(row => row.status === 'pending')
    let processed = 0
    setProgress({phase:'자동 분류', done:0, total:pending.length})
    setDetail('이미지별 보험회사 판별 중')
    try {
      for (const row of pending) {
        try {
          const code = await classifyGaNewsletterImage(token, row.file)
          const valid = options.some(option => option.insurerCode === code)
          update(row.id, { code: valid ? code! : '', status: valid ? 'ready' : 'review' })
        } catch { update(row.id, { status: 'review', message: '보험회사를 직접 선택하세요.' }) }
        setProgress({phase:'자동 분류', done:++processed, total:pending.length})
      }
      setMessage('판별 완료. 보험회사를 확인하고 원본 이미지를 등록하세요.')
    } finally { lock.current = false; setBusy(false) }
  }
  async function publish() {
    if (!token || lock.current) return
    const ready = rows.filter(row => row.status === 'ready' && options.some(option => option.insurerCode === row.code))
    if (!ready.length) return
    lock.current = true; setBusy(true); setMessage('원본 이미지 등록 중…')
    let count = 0
    let processed = 0
    let filesProcessed = 0
    setUploadedCount(0)
    setProgress({phase:'등록 처리', done:0, total:ready.length})
    try {
      for (const context of options) {
        const group = ready.filter(row => row.code === context.insurerCode)
        if (!group.length) continue
        try {
          const drafts: LocalAttachmentDraft[] = group.map(row => ({ localId: row.id, file: row.file, kind: 'image', previewUrl: null, status: 'pending' }))
          const uploaded: LocalAttachmentDraft[] = []
          for (const draft of drafts) {
            setDetail(context.insurerName + ' · 이미지 업로드 ' + filesProcessed + '/' + ready.length)
            uploaded.push(...await uploadNewsletterAttachments(token, [draft], { presignInsurerCode: context.insurerCode, channel: 'INSURER' }))
            filesProcessed++
            setUploadedCount(filesProcessed)
          }
          setDetail(context.insurerName + ' · 소식지 저장 (' + filesProcessed + '/' + ready.length + '장 업로드 처리)')
          if (uploaded.length !== group.length || uploaded.some(row => row.status !== 'completed' || !row.objectKey || !row.cdnUrl)) {
            group.forEach(row => update(row.id, { message: '첨부 업로드 실패. 다시 시도할 수 있습니다.' }))
            continue
          }
          // 저장 요청 이후 응답이 유실되면 자동 재등록하지 않는다.
          group.forEach(row => update(row.id, { status: 'uncertain', message: '저장 확인 중' }))
          try {
            await createManagerNewsletter(token, {
              ...context, id: crypto.randomUUID(), title: '', summary: '요약 없음', bodyText: '', heroImageUrl: uploaded[0].cdnUrl!,
              publishedAt: new Date().toISOString(), status: 'PUBLISHED', hasImages: true, hasPdf: false, hasTextBody: false,
              attachments: uploaded.map((row, i) => ({ id: row.localId, kind: 'image', url: row.cdnUrl!, objectKey: row.objectKey!, fileName: row.file.name, mimeType: row.mimeType, size: row.sizeBytes, sortOrder: i })),
            }, { channel: 'INSURER' })
            group.forEach(row => update(row.id, { status: 'published', message: '등록 완료' }))
            count += group.length
          } catch { group.forEach(row => update(row.id, { status: 'uncertain', message: '등록 여부를 소식지에서 확인하세요. 중복 방지를 위해 자동 재시도하지 않습니다.' })) }
        } catch { group.forEach(row => update(row.id, { message: '업로드 실패. 다시 시도하세요.' })) }
        finally { processed += group.length; setProgress({phase:'등록 처리', done:processed,total:ready.length}); setDetail('저장 성공 ' + count + '장') }
      }
      setMessage('이번 요청 등록 완료 이미지: ' + count + '장. 미등록·확인 필요 항목은 아래에서 확인하세요.')
    } finally { lock.current = false; setBusy(false) }
  }
  const content = <section ref={sectionRef} className="card ga-news-ai" aria-label="AI 소식지 등록">
    {complete ? <div className="ga-news-ai__complete" role="status"><div className="ga-news-ai__check" aria-hidden="true">✓</div><h2>등록 완료</h2><p>{published.length}장의 이미지가 {new Set(published.map(row=>row.code)).size}개 보험회사 소식지에 등록되었습니다.</p><div className="ga-news-ai__results">{options.filter(option=>published.some(row=>row.code===option.insurerCode)).map(option=><div key={option.insurerCode}><span>{option.insurerName}</span><strong>{published.filter(row=>row.code===option.insurerCode).length}장</strong></div>)}</div><div className="ga-news-ai__actions"><FormButton htmlType="button" variant="secondary" onClick={reset}>추가 등록</FormButton><FormButton htmlType="button" variant="primary" onClick={finish}>완료</FormButton></div></div> : <>
      {embedded ? <><h2 style={{fontSize:'1.25rem',marginTop:0}}>AI 등록</h2><p className="insurer-news-muted">보험회사 선택 없이 여러 회사의 이미지를 함께 첨부하세요. AI가 보험회사를 구분하고 원본 그대로 등록합니다.</p></> : null}
      <div className="ga-news-ai__inputs"><div className="field"><span className="field__label">이미지 첨부 (최대 50장)</span>
        <FileUploader accept="image/jpeg,image/png,image/webp,image/gif" disabled={busy} onFiles={addFiles} primaryHint="이미지를 드래그하거나 클릭하여 선택하세요." hintLines={['JPG · PNG · WEBP · GIF (각 최대 10MB)']} />
      </div>
      <label className="field"><span className="field__label">업무 요청</span><textarea className="admin-form-input" value={request} onChange={event => setRequest(event.target.value)} disabled={busy} rows={2} /></label></div>
      <div className="ga-news-ai__actions"><FormButton htmlType="button" variant="secondary" disabled={busy || !options.length || !rows.some(row => row.status === 'pending') || !request.trim()} onClick={() => void classify()}>보험회사 자동 분류</FormButton>
      <FormButton htmlType="button" variant="primary" disabled={busy || !rows.some(row => row.status === 'ready')} onClick={() => void publish()}>분류된 이미지 등록</FormButton></div>
      {busy && progress ? <div className="ga-news-ai__progress" role="status"><div><strong>{progress.phase} 중</strong><span>{progress.done}/{progress.total}장 · {Math.round(progress.done / Math.max(1, progress.total)*100)}%</span></div><progress value={progress.done} max={progress.total} aria-label={progress.phase+' 진행률'} />{progress.phase === '등록 처리' ? <><div><span>이미지 업로드 처리</span><span>{uploadedCount}/{progress.total}장</span></div><progress value={uploadedCount} max={progress.total} aria-label="이미지 업로드 처리 진행률" /></> : null}<small>{detail}</small></div>:null}
      {message ? <p role="status">{message}</p>:null}
      {rows.length ? <p className="ga-news-ai__summary">첨부 {rows.length}장 · 등록 완료 {published.length}장 · 등록 가능 {rows.filter(r=>r.status==='ready').length}장 · 확인 필요 {rows.filter(r=>r.status==='review'||r.status==='uncertain').length}장</p>:null}
      <div className="ga-news-ai__grid">{rows.map(row => <article key={row.id} className="ga-news-ai__item">
        <ImagePreview file={row.file} />
        <div className="ga-news-ai__item-body"><span className="ga-news-ai__name" title={row.file.name}>{row.file.name}</span>
        <select aria-label={row.file.name + ' 보험회사'} className="admin-form-input" value={row.code} disabled={busy || row.status === 'published' || row.status === 'uncertain'} onChange={event => update(row.id,{code:event.target.value,status:event.target.value?'ready':'review',message:undefined})}>
          <option value="">보험회사 선택 필요</option>
          {options.map(option => <option key={option.insurerCode} value={option.insurerCode}>{option.insurerName}</option>)}
        </select>
        <div className="ga-news-ai__item-footer"><small data-status={row.status}>{row.message || (row.status === 'ready' ? '등록 가능' : row.status === 'pending' ? '분류 대기' : row.status === 'review' ? '확인 필요' : row.status)}</small>
        {row.status !== 'published' && row.status !== 'uncertain' ? <FormButton htmlType="button" variant="secondary" disabled={busy} onClick={() => setRows(prev => prev.filter(item=>item.id!==row.id))}>제외</FormButton> : null}
      </div></div></article>)}</div>
    </>}
  </section>
  if (embedded) return content
  return <main className="page page--with-back insurer-news-page ga-news-ai-page">
    <header className="page-header"><h1>AI 비서</h1><p>원수사 소식지 이미지 일괄 등록 · 같은 날 같은 보험회사는 기존 소식지에 추가</p></header>
    {content}
  </main>
}

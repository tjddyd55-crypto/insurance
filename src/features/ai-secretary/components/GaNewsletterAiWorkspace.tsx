import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { classifyGaNewsletterImage, createManagerNewsletter, listGaNewsletterPublishContexts, uploadNewsletterAttachments, type PublishContextApi } from '../../insurer-news/services/insurerNews.service'
import { validateInsurerNewsFile } from '../../insurer-news/utils/validateInsurerNewsFile'
import type { LocalAttachmentDraft } from '../../insurer-news/types'
import { FormButton } from '../../../components/form'
import { Link } from 'react-router-dom'
import FileUploader from '../../../components/common/FileUploader'

function ImagePreview({file}: {file: File}) {
  const [src, setSrc] = useState('')
  useEffect(() => { const url = URL.createObjectURL(file); setSrc(url); return () => URL.revokeObjectURL(url) }, [file])
  return src ? <img src={src} alt={file.name} style={{width:80,height:80,objectFit:'contain'}} /> : null
}

type Row = { id: string; file: File; code: string; status: 'pending' | 'review' | 'ready' | 'published' | 'uncertain'; message?: string }

export function GaNewsletterAiWorkspace({ embedded = false }: { embedded?: boolean } = {}) {
  const { token } = useAuth()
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
  function addFiles(files: FileList | File[]) {
    if (lock.current) return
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
    try {
      for (const row of rows.filter(row => row.status === 'pending')) {
        try {
          const code = await classifyGaNewsletterImage(token, row.file)
          const valid = options.some(option => option.insurerCode === code)
          update(row.id, { code: valid ? code! : '', status: valid ? 'ready' : 'review' })
        } catch { update(row.id, { status: 'review', message: '보험회사를 직접 선택하세요.' }) }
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
    try {
      for (const context of options) {
        const group = ready.filter(row => row.code === context.insurerCode)
        if (!group.length) continue
        try {
          const drafts: LocalAttachmentDraft[] = group.map(row => ({ localId: row.id, file: row.file, kind: 'image', previewUrl: null, status: 'pending' }))
          const uploaded = await uploadNewsletterAttachments(token, drafts, { presignInsurerCode: context.insurerCode, channel: 'INSURER' })
          if (uploaded.some(row => row.status !== 'completed' || !row.objectKey || !row.cdnUrl)) {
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
      }
      setMessage('이번 요청 등록 완료 이미지: ' + count + '장. 미등록·확인 필요 항목은 아래에서 확인하세요.')
    } finally { lock.current = false; setBusy(false) }
  }
  const content = <div className="auth-card card" style={{padding:16}}>
      {embedded ? <><h2 style={{fontSize:'1.25rem',marginTop:0}}>AI 등록</h2><p className="insurer-news-muted">보험회사 선택 없이 여러 회사의 이미지를 함께 첨부하세요. AI가 보험회사를 구분하고 원본 그대로 등록합니다.</p></> : null}
      <label className="field"><span className="field__label">이미지 첨부 (최대 50장)</span>
        <FileUploader accept="image/jpeg,image/png,image/webp,image/gif" disabled={busy} onFiles={addFiles} primaryHint="이미지를 드래그하거나 클릭하여 선택하세요." hintLines={['JPG · PNG · WEBP · GIF (각 최대 10MB)']} />
      </label>
      <label className="field"><span className="field__label">업무 요청</span><textarea className="admin-form-input" value={request} onChange={event => setRequest(event.target.value)} disabled={busy} rows={2} /></label>
      <FormButton htmlType="button" disabled={busy || !options.length || !rows.some(row => row.status === 'pending') || !request.trim()} onClick={() => void classify()}>보험회사 자동 분류</FormButton>
      <p role="status">{message}</p>
      {rows.map(row => <div key={row.id} className="field" style={{borderBottom:'1px solid #ddd',padding:'8px 0'}}>
        <ImagePreview file={row.file} />
        <span style={{overflowWrap:'anywhere'}}>{row.file.name}</span>
        <select aria-label={row.file.name + ' 보험회사'} className="admin-form-input" value={row.code} disabled={busy || row.status === 'published' || row.status === 'uncertain'} onChange={event => update(row.id,{code:event.target.value,status:event.target.value?'ready':'review',message:undefined})}>
          <option value="">보험회사 선택 필요</option>
          {options.map(option => <option key={option.insurerCode} value={option.insurerCode}>{option.insurerName}</option>)}
        </select>
        <small>{row.message || (row.status === 'ready' ? '등록 가능' : row.status === 'pending' ? '분류 대기' : row.status === 'review' ? '확인 필요' : row.status)}</small>
        {row.status !== 'published' && row.status !== 'uncertain' ? <FormButton htmlType="button" variant="secondary" disabled={busy} onClick={() => setRows(prev => prev.filter(item=>item.id!==row.id))}>제외</FormButton> : null}
      </div>)}
      <FormButton htmlType="button" disabled={busy || !rows.some(row => row.status === 'ready')} onClick={() => void publish()}>분류된 이미지 등록</FormButton>
      <p><Link to="/portal/newsletters">원수사 소식지 조회</Link></p>
    </div>
  if (embedded) return content
  return <main className="page page--with-back insurer-news-page">
    <header className="page-header"><h1>AI 비서</h1><p>원수사 소식지 이미지 일괄 등록 · 같은 날 같은 보험회사는 기존 소식지에 추가</p></header>
    {content}
  </main>
}

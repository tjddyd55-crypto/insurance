import { useEffect, useState } from 'react'
import { FormButton } from '../../../components/form'
import { useConfirmDialog } from '../../../components/dialog'
import { GaNewsletterAiWorkspace } from '../../ai-secretary/components/GaNewsletterAiWorkspace'
import { isAiSecretaryUserUiEnabled } from '../../ai-secretary/config/aiSecretaryUserUiGate'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { InsurerNewsForm } from '../components/InsurerNewsForm'
import { InsurerNewsUploadPageShell } from './InsurerNewsUploadPageShell'
import { createManagerNewsletter, listGaNewsletterPublishContexts, type PublishContextApi } from '../services/insurerNews.service'

export function GaInsurerNewsUploadPage() {
  const { token, user } = useAuth()
  const navigate = useNavigate()
  const [options, setOptions] = useState<PublishContextApi[]>([])
  const [selected, setSelected] = useState('')
  const [draftState, setDraftState] = useState({ dirty: false, busy: false })
  const [aiOpen, setAiOpen] = useState(false)
  const [aiMounted, setAiMounted] = useState(false)
  const { confirm, confirmDialog } = useConfirmDialog()
  const aiEnabled = isAiSecretaryUserUiEnabled()
  async function changeCompany(next: string) {
    if (draftState.busy || next === selected) return
    if (draftState.dirty && !await confirm({ title: '보험회사 변경', message: '작성 중인 내용과 첨부를 지우고 보험회사를 변경하시겠습니까?', confirmLabel: '변경', cancelLabel: '취소', tone: 'danger' })) return
    setDraftState({ dirty: false, busy: false })
    setSelected(next)
  }
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const allowed = user?.role === 'GA_ADMIN' || user?.role === 'GA_STAFF'
  useEffect(() => {
    if (!token || !allowed) return
    let live = true
    setLoading(true)
    listGaNewsletterPublishContexts(token).then(rows => { if (live) setOptions(rows) })
      .catch(() => { if (live) setError('보험회사 목록을 불러오지 못했습니다.') })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [token, allowed])
  const context = options.find(row => row.insurerCode === selected)
  if (!allowed) return <InsurerNewsUploadPageShell title="원수사 소식지 등록" placeholder={<p>등록 권한이 없습니다.</p>} />
  return <InsurerNewsUploadPageShell title="원수사 소식지 등록" wide={aiOpen}>
    {confirmDialog}
    <label className="field">
      <span className="field__label">보험회사 선택</span>
      <select className="admin-form-input" value={selected} disabled={draftState.busy} onChange={event => void changeCompany(event.target.value)}>
        <option value="">보험회사를 선택하세요</option>
        {options.map(row => <option key={row.insurerCode} value={row.insurerCode}>{row.insurerName}</option>)}
      </select>
    </label>
    {aiEnabled ? <div style={{margin:'12px 0'}}>
      <FormButton htmlType="button" variant="primary" aria-expanded={aiOpen} onClick={() => { setAiMounted(true); setAiOpen(value => !value) }}>AI 등록</FormButton>
      <p className="insurer-news-muted">여러 보험회사 이미지를 한 번에 등록할 때 사용하세요.</p>
      {aiMounted ? <div hidden={!aiOpen}><GaNewsletterAiWorkspace embedded onFinish={() => setAiOpen(false)} /></div> : null}
    </div> : null}
    {context ? <p className="insurer-news-muted">같은 날 같은 보험회사에 등록하면 기존 소식지에 추가됩니다.</p> : null}
    {loading ? <p>불러오는 중…</p> : error ? <p role="alert">{error}</p> : !options.length ? <p>등록된 보험회사가 없습니다.</p> : null}
    {context && token ? <InsurerNewsForm key={context.insurerCode} mode="create" initial={null} context={context} authToken={token}
      enableLinkPreview enableAutoLinking enablePhoneLinks onDraftStateChange={setDraftState} onCancel={() => void changeCompany('')}
      onSubmit={async draft => { await createManagerNewsletter(token, draft); navigate('/portal/newsletters') }} /> : null}
  </InsurerNewsUploadPageShell>
}

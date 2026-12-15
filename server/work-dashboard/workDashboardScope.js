import { parseGaId } from '../lib/parseGaId.js'

/**
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
export function readWorkDashboardScope(req, res) {
  const userId = String(req.user?.id ?? '').trim()
  if (!userId) {
    res.status(401).json({ success: false, message: '로그인이 필요합니다.' })
    return null
  }
  const gaId = parseGaId(req.user?.gaId)
  if (gaId == null) {
    res.status(400).json({ success: false, message: 'GA 컨텍스트가 없습니다.' })
    return null
  }
  const role = String(req.user?.role ?? '').trim()
  return {
    userId,
    gaId,
    role,
    displayName:
      String(req.user?.displayName ?? '').trim() ||
      String(req.user?.name ?? '').trim() ||
      String(req.user?.username ?? '').trim() ||
      'FC',
  }
}

/** FC 업무 대시보드 데이터 — 일반 설계사(USER) 중심. 관리자 역할은 제한된 섹션만. */
export function workDashboardSectionsForRole(role) {
  const r = String(role ?? '').trim()
  if (r === 'USER') {
    return {
      statusCards: true,
      quickActions: true,
      customerStats: true,
      schedulePanels: true,
      claimPanels: true,
      customerAlerts: true,
      insurerNews: true,
      gaNotices: true,
      customerAppSms: true,
      consultations: true,
    }
  }
  if (r === 'GA_STAFF') {
    return {
      statusCards: false,
      quickActions: false,
      customerStats: false,
      schedulePanels: true,
      claimPanels: false,
      customerAlerts: false,
      insurerNews: true,
      gaNotices: true,
      customerAppSms: false,
      consultations: false,
    }
  }
  if (r === 'GA_ADMIN' || r === 'SUPER_ADMIN') {
    return {
      statusCards: false,
      quickActions: false,
      customerStats: false,
      schedulePanels: false,
      claimPanels: false,
      customerAlerts: false,
      insurerNews: true,
      gaNotices: true,
      customerAppSms: false,
      consultations: false,
    }
  }
  return {
    statusCards: false,
    quickActions: false,
    customerStats: false,
    schedulePanels: false,
    claimPanels: false,
    customerAlerts: false,
    insurerNews: false,
    gaNotices: false,
    customerAppSms: false,
    consultations: false,
  }
}
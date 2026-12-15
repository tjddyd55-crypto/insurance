import { readWorkDashboardScope } from './workDashboardScope.js'
import { buildWorkDashboardSummary } from './workDashboardSummaryService.js'

/**
 * @param {import('express').Router} apiRouter
 * @param {{ pool: import('pg').Pool, requireAuth: import('express').RequestHandler, handleDbError: Function }} deps
 */
export function registerWorkDashboardApi(apiRouter, { pool, requireAuth, handleDbError }) {
  apiRouter.get('/work-dashboard/summary', requireAuth, async (req, res) => {
    const scope = readWorkDashboardScope(req, res)
    if (!scope) {
      return
    }
    try {
      const data = await buildWorkDashboardSummary(pool, scope, req)
      res.json({ success: true, data })
    } catch (error) {
      handleDbError(error, req, res)
    }
  })
}
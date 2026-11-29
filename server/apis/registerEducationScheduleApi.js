import { createSingleAiFile } from '../ai-assistant/singleAiFile.js'
import {
  deleteEducationSchedule,
  duplicateEducationSchedule,
  educationError,
  getEducationSchedule,
  insertEducationSchedule,
  isEducationMonth,
  listEducationSchedules,
  loadEducationAccess,
  MAX_SCHEDULE_ROWS,
  scheduleDuplicateKey,
  selectEducationScopes,
  updateEducationSchedule,
  validateScheduleInput,
} from '../education-schedule/educationSchedule.js'
import {
  extractEducationImageDraft,
  reviewEducationDraft,
  validateEducationImageDraft,
} from '../education-schedule/analyzeEducationScheduleImage.js'
import {
  extractEducationTextDraft,
  reviewEducationTextDraft,
} from '../education-schedule/parseEducationScheduleText.js'

const base = '/education-schedules'
const uploadImage = createSingleAiFile({ fields: 0 })
const inProgress = new Set()

function upload(req, res) {
  return new Promise((resolve, reject) => {
    uploadImage(req, res, (error) => {
      if (!error) return resolve()
      if (error.code === 'LIMIT_FILE_SIZE') {
        return reject(educationError(413, 'FILE_TOO_LARGE', '이미지 크기는 20 MB 이하여야 합니다.'))
      }
      return reject(educationError(400, 'INVALID_UPLOAD', '달력 이미지 한 장을 선택해 주세요.'))
    })
  })
}

export function registerEducationScheduleApi(apiRouter, {
  pool, requireAuth, handleDbError, extractImage = extractEducationImageDraft,
  extractText = extractEducationTextDraft,
}) {
  const route = (handler) => async (req, res) => {
    try {
      await handler(req, res)
    } catch (error) {
      if (error.educationScheduleError) {
        res.status(error.status).json({ code: error.code, message: error.message })
      } else {
        handleDbError({ code: error.code, name: error.name }, req, res)
      }
    }
  }

  apiRouter.get(base, requireAuth, route(async (req, res) => {
    const access = await loadEducationAccess(pool, req.user)
    if (!isEducationMonth(req.query.month)) {
      throw educationError(400, 'INVALID_MONTH', '연월을 YYYY-MM 형식으로 입력해 주세요.')
    }
    res.json(await listEducationSchedules(pool, access, req.query.month, req.query.scope))
  }))

  apiRouter.get(`${base}/:id`, requireAuth, route(async (req, res) => {
    const access = await loadEducationAccess(pool, req.user)
    res.json({ schedule: await getEducationSchedule(pool, access, req.params.id) })
  }))

  apiRouter.post(base, requireAuth, route(async (req, res) => {
    const access = await loadEducationAccess(pool, req.user)
    const target = selectEducationScopes(access, req.query.scope, { write: true })
    const input = validateScheduleInput(req.body)
    const schedule = await insertEducationSchedule(pool, target, req.user.id, input)
    if (!schedule) throw duplicateEducationSchedule()
    res.status(201).json({ schedule })
  }))

  apiRouter.patch(`${base}/:id`, requireAuth, route(async (req, res) => {
    const access = await loadEducationAccess(pool, req.user)
    const schedule = await updateEducationSchedule(pool, access, req.params.id, req.user.id, req.body)
    res.json({ schedule })
  }))

  apiRouter.delete(`${base}/:id`, requireAuth, route(async (req, res) => {
    const access = await loadEducationAccess(pool, req.user)
    await deleteEducationSchedule(pool, access, req.params.id)
    res.status(204).end()
  }))

  apiRouter.post(`${base}/bulk`, requireAuth, route(async (req, res) => {
    const db = await pool.connect()
    let rollbackFailure
    try {
      await db.query('BEGIN')
      const access = await loadEducationAccess(db, req.user)
      const target = selectEducationScopes(access, req.query.scope, { write: true })
      if (!Array.isArray(req.body?.rows) || req.body.rows.length < 1 || req.body.rows.length > MAX_SCHEDULE_ROWS) {
        throw educationError(400, 'INVALID_ROWS', `등록할 일정을 1~${MAX_SCHEDULE_ROWS}건 선택해 주세요.`)
      }
      const inputs = req.body.rows.map((row) => validateScheduleInput(row))
      // Take unique-index locks in a consistent order across concurrent bulk requests.
      const ordered = inputs.map((input, index) => ({ input, index, key: scheduleDuplicateKey(input) }))
        .sort((a, b) => (a.key < b.key ? -1 : Number(a.key > b.key)))
      const results = []
      for (const { input, index } of ordered) {
        const schedule = await insertEducationSchedule(db, target, req.user.id, input)
        results[index] = schedule ? { status: 'created', id: schedule.id } : { status: 'duplicate' }
      }
      await db.query('COMMIT')
      const created = results.filter((row) => row.status === 'created').length
      res.json({ created, duplicate: results.length - created, results })
    } catch (error) {
      try {
        await db.query('ROLLBACK')
      } catch (rollbackError) {
        rollbackFailure = rollbackError
      }
      throw error
    } finally {
      db.release(rollbackFailure)
    }
  }))

  apiRouter.post(`${base}/ai/analyze`, requireAuth, route(async (req, res) => {
    const access = await loadEducationAccess(pool, req.user)
    const target = selectEducationScopes(access, req.query.scope, { write: true })
    const { yearMonth } = req.query
    if (yearMonth !== undefined && !isEducationMonth(yearMonth)) {
      throw educationError(400, 'INVALID_MONTH', '연월을 YYYY-MM 형식으로 입력해 주세요.')
    }
    if (req.is('application/json')) {
      if (!yearMonth) throw educationError(400, 'INVALID_MONTH', '확정한 연월을 입력해 주세요.')
      const draft = validateEducationImageDraft(req.body?.draft, 400)
      res.json(await reviewEducationDraft(pool, target, draft, yearMonth))
      return
    }

    if (inProgress.has(req.user.id)) {
      res.set('Retry-After', '5').status(429).json({
        code: 'ANALYSIS_IN_PROGRESS', message: '이미지를 분석 중입니다. 잠시 후 다시 시도해 주세요.',
      })
      return
    }
    inProgress.add(req.user.id)
    try {
      await upload(req, res)
      const { draft, usage } = await extractImage(req.file, req.user)
      const result = await reviewEducationDraft(pool, target, draft, yearMonth)
      res.json({ ...result, ...(result.needsYearMonthConfirm ? { draft } : {}), usage })
    } finally {
      delete req.file
      inProgress.delete(req.user.id)
    }
  }))

  apiRouter.post(`${base}/ai/parse-text`, requireAuth, route(async (req, res) => {
    const access = await loadEducationAccess(pool, req.user)
    const target = selectEducationScopes(access, req.query.scope, { write: true })
    const yearMonth = req.body?.yearMonth ?? req.query.yearMonth
    if (inProgress.has(req.user.id)) {
      res.set('Retry-After', '5').status(429).json({
        code: 'ANALYSIS_IN_PROGRESS', message: '일정을 분석 중입니다. 잠시 후 다시 시도해 주세요.',
      })
      return
    }
    inProgress.add(req.user.id)
    try {
      const parsed = await extractText({
        message: req.body?.message,
        yearMonth,
      }, req.user)
      if (parsed.kind === 'clarification') {
        res.json({ kind: 'clarification', message: parsed.message, usage: parsed.usage })
        return
      }
      const result = await reviewEducationTextDraft(pool, target, parsed.draft, {
        anchorYearMonth: yearMonth,
      })
      res.json({ kind: 'preview', ...result, usage: parsed.usage })
    } finally {
      inProgress.delete(req.user.id)
    }
  }))
}

/**
 * 독립 프로세스: 자료 공유 Office → PDF 변환 워커
 * 사용: node server/material-share/runMaterialShareConversionWorker.js
 */
import pg from 'pg'

import {
  claimNextConversionJob,
  processMaterialShareConversionJob,
  reclaimStaleProcessingJobs,
} from './materialShareConversionWorker.js'
import { ensureMaterialShareSchema } from './materialShareSchema.js'

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
const pollMs = Number(process.env.MATERIAL_SHARE_WORKER_POLL_MS) || 5000

await ensureMaterialShareSchema(pool)

let stopping = false
process.on('SIGINT', () => {
  stopping = true
})
process.on('SIGTERM', () => {
  stopping = true
})

async function loop() {
  while (!stopping) {
    try {
      await reclaimStaleProcessingJobs(pool)
      const job = await claimNextConversionJob(pool)
      if (job) {
        await processMaterialShareConversionJob(pool, job)
      } else {
        await new Promise((r) => setTimeout(r, pollMs))
      }
    } catch (err) {
      console.error('[material-share-worker]', err)
      await new Promise((r) => setTimeout(r, pollMs))
    }
  }
  await pool.end()
}

loop()
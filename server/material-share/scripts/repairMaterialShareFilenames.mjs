#!/usr/bin/env node
import pg from 'pg'

import {
  isLatin1MojibakeUtf8String,
  repairLatin1MojibakeFilename,
  normalizeMaterialShareOriginalName,
} from '../materialShareFilename.js'

const apply = process.argv.includes('--apply')

async function main() {
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) {
    console.error('DATABASE_URL is required')
    process.exit(1)
  }

  const pool = new pg.Pool({ connectionString: databaseUrl })
  try {
    const { rows } = await pool.query(
      `SELECT id, original_name FROM material_share_files ORDER BY id`,
    )
    let candidate = 0
    let changed = 0
    const pending = []

    for (const row of rows) {
      const before = String(row.original_name ?? '')
      if (!isLatin1MojibakeUtf8String(before)) continue
      candidate += 1
      const repaired = normalizeMaterialShareOriginalName(repairLatin1MojibakeFilename(before))
      if (repaired === before) continue
      pending.push({ id: row.id, before, after: repaired })
    }

    if (apply) {
      for (const item of pending) {
        await pool.query(`UPDATE material_share_files SET original_name = $1 WHERE id = $2`, [
          item.after,
          item.id,
        ])
        changed += 1
      }
    }

    console.log(
      JSON.stringify({
        mode: apply ? 'apply' : 'dry-run',
        scanned: rows.length,
        mojibakeCandidates: candidate,
        wouldChange: pending.length,
        changed,
      }),
    )
    if (!apply && pending.length) {
      console.log('Sample (up to 5):')
      for (const item of pending.slice(0, 5)) {
        console.log(`  #${item.id}: ${item.before} -> ${item.after}`)
      }
    }
  } finally {
    await pool.end()
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
})
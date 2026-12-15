/**
 * DEV export JSON → server/insurance-claim/presets 필드 동기화
 * Usage: node scripts/insurance-claim/syncPresetsFromDevExport.mjs <exportDir>
 */
import { readFile, writeFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolvePresetManifestForCompany } from '../../server/insurance-claim/claimFieldPresetService.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '../..')
const PRESET_DIR = path.join(ROOT, 'server/insurance-claim/presets')

/** @type {Set<string>} */
const DB_ONLY_KEYS = new Set(['id', 'documentId', 'createdAt', 'updatedAt'])

/**
 * @param {unknown} value
 * @returns {unknown}
 */
function pruneNullAndDbKeys(value) {
  if (value === null || value === undefined) {
    return undefined
  }
  if (Array.isArray(value)) {
    const items = value.map((item) => pruneNullAndDbKeys(item)).filter((item) => item !== undefined)
    return items
  }
  if (typeof value === 'object') {
    /** @type {Record<string, unknown>} */
    const out = {}
    for (const [key, raw] of Object.entries(value)) {
      if (DB_ONLY_KEYS.has(key)) continue
      const next = pruneNullAndDbKeys(raw)
      if (next !== undefined) out[key] = next
    }
    return out
  }
  return value
}

/**
 * @param {unknown[]} exportFields
 */
export function presetFieldsFromDevExport(exportFields) {
  if (!Array.isArray(exportFields)) {
    throw new Error('export fields must be an array')
  }
  return exportFields.map((field) => {
    const pruned = pruneNullAndDbKeys(field)
    if (!pruned || typeof pruned !== 'object' || Array.isArray(pruned)) {
      throw new Error('invalid field after prune')
    }
    return pruned
  })
}

/**
 * @param {unknown[]} fields
 */
export function canonicalFieldsForCompare(fields) {
  /**
   * @param {unknown} value
   */
  function canon(value) {
    if (value === null || value === undefined) return undefined
    if (Array.isArray(value)) {
      return value.map((item) => canon(item)).filter((item) => item !== undefined)
    }
    if (typeof value === 'object') {
      /** @type {Record<string, unknown>} */
      const out = {}
      for (const key of Object.keys(value).sort()) {
        if (DB_ONLY_KEYS.has(key)) continue
        const next = canon(/** @type {Record<string, unknown>} */ (value)[key])
        if (next !== undefined) out[key] = next
      }
      return out
    }
    return value
  }
  return fields.map((field) => canon(field))
}

/**
 * @param {unknown[]} a
 * @param {unknown[]} b
 */
export function presetFieldsEquivalent(a, b) {
  return JSON.stringify(canonicalFieldsForCompare(a)) === JSON.stringify(canonicalFieldsForCompare(b))
}

/**
 * @param {string} presetPath
 * @param {unknown[]} newFields
 */
async function writePresetFields(presetPath, newFields) {
  const raw = await readFile(presetPath, 'utf8')
  const preset = JSON.parse(raw)
  preset.fields = newFields
  const text = `${JSON.stringify(preset, null, 2)}\n`
  await writeFile(presetPath, text, 'utf8')
}

async function main() {
  const exportDir = process.argv[2]
  if (!exportDir) {
    console.error('Usage: node scripts/insurance-claim/syncPresetsFromDevExport.mjs <exportDir>')
    process.exit(1)
  }
  const absExportDir = path.resolve(exportDir)
  const entries = (await readdir(absExportDir)).filter((name) => name.endsWith('.json')).sort()
  if (entries.length === 0) {
    console.error(`No JSON files in ${absExportDir}`)
    process.exit(1)
  }

  let changed = 0
  let unchanged = 0
  let skipped = 0
  /** @type {string[]} */
  const errors = []
  /** @type {{ fileName: string, presetId: string, before: number, after: number }[]} */
  const fieldCountChanges = []

  for (const name of entries) {
    const exportPath = path.join(absExportDir, name)
    let exportDoc
    try {
      exportDoc = JSON.parse(await readFile(exportPath, 'utf8'))
    } catch (err) {
      errors.push(`${name}: parse failed — ${err instanceof Error ? err.message : String(err)}`)
      continue
    }
    const companyName = exportDoc.companyName
    const documentType = exportDoc.document?.documentType
    if (!companyName || !documentType) {
      errors.push(`${name}: missing companyName or document.documentType`)
      continue
    }
    const manifest = resolvePresetManifestForCompany(companyName, documentType)
    if (!manifest) {
      errors.push(`${name}: no preset manifest for ${companyName} / ${documentType}`)
      skipped += 1
      continue
    }
    const presetPath = path.join(PRESET_DIR, manifest.fileName)
    let preset
    try {
      preset = JSON.parse(await readFile(presetPath, 'utf8'))
    } catch (err) {
      errors.push(`${manifest.fileName}: preset read failed — ${err instanceof Error ? err.message : String(err)}`)
      continue
    }
    const beforeCount = Array.isArray(preset.fields) ? preset.fields.length : 0
    const newFields = presetFieldsFromDevExport(exportDoc.fields ?? [])
    const afterCount = newFields.length

    if (presetFieldsEquivalent(preset.fields ?? [], newFields)) {
      unchanged += 1
      continue
    }

    await writePresetFields(presetPath, newFields)
    changed += 1
    if (beforeCount !== afterCount) {
      fieldCountChanges.push({
        fileName: manifest.fileName,
        presetId: manifest.presetId,
        before: beforeCount,
        after: afterCount,
      })
    }
    console.log(
      `updated ${manifest.fileName} (${manifest.presetId}): fields ${beforeCount} → ${afterCount} [export: ${name}]`,
    )
  }

  console.log('')
  console.log(`Summary: ${entries.length} export file(s), ${changed} preset(s) updated, ${unchanged} already in sync, ${skipped} unmatched`)
  if (fieldCountChanges.length > 0) {
    console.log('Field count changes:')
    for (const row of fieldCountChanges) {
      console.log(`  ${row.fileName}: ${row.before} → ${row.after}`)
    }
  }
  if (errors.length > 0) {
    console.error('Errors:')
    for (const msg of errors) console.error(`  ${msg}`)
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
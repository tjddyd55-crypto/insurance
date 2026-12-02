import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeFieldSpecList } from '../pdf-engine/schema/fieldSpec.js'
import { buildClaimPdfDocumentFingerprint, compareClaimPdfFingerprints } from './claimPdfDocumentFingerprint.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PRESET_DIR = path.join(__dirname, 'presets')

const PRESET_MANIFEST = [
  {
    presetId: 'hyundai-marine.claim_form.v1',
    companyMatch: ['hyundai-marine', '현대해상', 'hyundai marine'],
    documentType: 'claim_form',
    fileName: 'hyundai-marine.claim_form.v1.json',
  },
  {
    presetId: 'hyundai-marine.consent_form.v1',
    companyMatch: ['hyundai-marine', '현대해상', 'hyundai marine'],
    documentType: 'consent_form',
    fileName: 'hyundai-marine.consent_form.v1.json',
  },
  {
    presetId: 'meritz-fire.claim_form.v1',
    companyMatch: ['meritz-fire', 'meritz', '메리츠화재', '메리츠 화재'],
    documentType: 'claim_form',
    fileName: 'meritz-fire.claim_form.v1.json',
  },
  {
    presetId: 'meritz-fire.consent_form.v1',
    companyMatch: ['meritz-fire', 'meritz', '메리츠화재', '메리츠 화재'],
    documentType: 'consent_form',
    fileName: 'meritz-fire.consent_form.v1.json',
  },
]

function normalizeCompanyName(name) {
  return String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

export function listClaimFieldPresets() {
  return PRESET_MANIFEST.map(({ presetId, companyMatch, documentType, fileName }) => ({
    presetId,
    companyMatch,
    documentType,
    fileName,
  }))
}

export function resolvePresetManifestForCompany(companyName, documentType) {
  const norm = normalizeCompanyName(companyName)
  return (
    PRESET_MANIFEST.find((row) => {
      if (row.documentType !== documentType) return false
      return row.companyMatch.some((m) => norm.includes(normalizeCompanyName(m)) || normalizeCompanyName(m).includes(norm))
    }) ?? null
  )
}

export async function loadClaimFieldPresetById(presetId) {
  const row = PRESET_MANIFEST.find((item) => item.presetId === presetId)
  if (!row) return null
  const raw = await readFile(path.join(PRESET_DIR, row.fileName), 'utf8')
  return JSON.parse(raw)
}

export async function loadClaimFieldPresetForCompany(companyName, documentType) {
  const row = resolvePresetManifestForCompany(companyName, documentType)
  if (!row) return null
  return loadClaimFieldPresetById(row.presetId)
}

function fieldKeySet(fields) {
  return new Set(fields.map((f) => String(f.fieldKey ?? '')).filter(Boolean))
}

/**
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec[]} existing
 * @param {import('../pdf-engine/schema/fieldSpec.js').FieldSpec[]} presetFields
 * @param {'merge_missing' | 'replace_all'} mode
 */
export function buildClaimFieldPresetApplyPlan(existing, presetFields, mode) {
  const existingKeys = fieldKeySet(existing)
  if (mode === 'replace_all') {
    return {
      mode,
      fields: presetFields.map((f) => ({ ...f })),
      addedKeys: presetFields.map((f) => f.fieldKey),
      updatedKeys: [],
      preservedKeys: [],
    }
  }
  const merged = existing.map((f) => ({ ...f }))
  const addedKeys = []
  for (const preset of presetFields) {
    const key = String(preset.fieldKey ?? '')
    if (!key || existingKeys.has(key)) {
      continue
    }
    merged.push({ ...preset })
    addedKeys.push(key)
  }
  merged.sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
  return {
    mode: 'merge_missing',
    fields: merged,
    addedKeys,
    updatedKeys: [],
    preservedKeys: [...existingKeys],
  }
}

export function compareClaimFieldsWithPreset(existing, presetFields) {
  const byKey = new Map(existing.map((f) => [String(f.fieldKey), f]))
  const missing = []
  const matched = []
  for (const preset of presetFields) {
    const key = String(preset.fieldKey ?? '')
    if (!key) continue
    if (byKey.has(key)) {
      matched.push(key)
    } else {
      missing.push(key)
    }
  }
  const extra = existing
    .map((f) => String(f.fieldKey ?? ''))
    .filter((key) => key && !presetFields.some((p) => String(p.fieldKey) === key))
  return { missing, matched, extra, presetFieldCount: presetFields.length, existingFieldCount: existing.length }
}

export async function verifyClaimDocumentMatchesPreset(preset, pdfBuffer) {
  const fingerprint = await buildClaimPdfDocumentFingerprint(pdfBuffer)
  const sourceMeta = preset?.sourcePdf ?? {}
  const compare = compareClaimPdfFingerprints(sourceMeta, fingerprint)
  return { fingerprint, compare }
}

export function normalizePresetFields(rawFields) {
  return normalizeFieldSpecList(rawFields)
}
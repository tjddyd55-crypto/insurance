import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { INTRO_FEATURE_SECTIONS } from './introductionLandingContent'

const contentPath = join(dirname(fileURLToPath(import.meta.url)), 'introductionLandingContent.ts')

describe('introductionLandingContent', () => {
  it('contains no hardcoded retail price strings', () => {
    const raw = readFileSync(contentPath, 'utf8')
    expect(raw).not.toMatch(/14,?900/)
    expect(raw).not.toMatch(/178,?800/)
  })

  it('shows available sharing and fax screens', () => {
    const share = INTRO_FEATURE_SECTIONS.find((s) => s.id === 'file-share')
    const fax = INTRO_FEATURE_SECTIONS.find((s) => s.id === 'fax')
    expect(share?.availability).toBe('available')
    expect(fax?.availability).toBe('available')
    expect(share?.imageKey).toBe('pcShare')
    expect(fax?.imageKey).toBe('pcFax')
  })

  it('uses a distinct screen for each available feature', () => {
    const keys = INTRO_FEATURE_SECTIONS.filter((s) => s.availability === 'available').map((s) => s.imageKey)
    expect(keys).not.toContain(undefined)
    expect(keys).not.toContain('pcDashboard')
    expect(new Set(keys).size).toBe(keys.length)
  })
})
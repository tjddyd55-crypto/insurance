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

  it('marks share and fax as coming soon', () => {
    const share = INTRO_FEATURE_SECTIONS.find((s) => s.id === 'file-share')
    const fax = INTRO_FEATURE_SECTIONS.find((s) => s.id === 'fax')
    expect(share?.availability).toBe('coming')
    expect(fax?.availability).toBe('coming')
  })
})
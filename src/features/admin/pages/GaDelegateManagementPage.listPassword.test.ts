import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const here = dirname(fileURLToPath(import.meta.url))
const pageSrc = readFileSync(join(here, 'GaDelegateManagementPage.tsx'), 'utf8')

describe('GaDelegateManagementPage list UI', () => {
  it('does not show password column or card label in listing', () => {
    expect(pageSrc).not.toMatch(/<th>비밀번호<\/th>/)
    expect(pageSrc).not.toMatch(/admin-ga-card__label">비밀번호</)
    expect(pageSrc).not.toMatch(/r\.password/)
  })
})
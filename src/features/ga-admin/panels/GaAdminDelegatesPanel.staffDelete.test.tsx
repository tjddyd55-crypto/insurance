import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const panelSource = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'GaAdminDelegatesPanel.tsx'),
  'utf8',
)

describe('GaAdminDelegatesPanel staff delete UI', () => {
  it('삭제 버튼·확인 모달·API 연동', () => {
    expect(panelSource).toContain('deleteGaAdminDelegate')
    expect(panelSource).toContain('useConfirmDialog')
    expect(panelSource).toContain('variant="danger"')
    expect(panelSource).toContain('영구 삭제')
    expect(panelSource).toContain('되돌릴 수 없습니다')
    expect(panelSource).toContain('다시 사용할 수 있습니다')
  })
})
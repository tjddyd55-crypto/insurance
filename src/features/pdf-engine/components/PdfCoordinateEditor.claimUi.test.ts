import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')

describe('PdfCoordinateEditor claim-only text output UI', () => {
  it('renders PdfClaimTextOutputPanel only when enableClaimTextOutput', () => {
    const editorSrc = readFileSync(
      path.join(repoRoot, 'src/features/pdf-engine/components/PdfCoordinateEditor.tsx'),
      'utf8',
    )
    expect(editorSrc).toMatch(/enableClaimTextOutput\s*&&/)
    expect(editorSrc).toContain('PdfClaimTextOutputPanel')
    expect(editorSrc).toMatch(/enableClaimTextOutput\s*=\s*false/)
  })

  it('supports claim legal rep presets only when claimLegalRepPresetsEnabled', () => {
    const editorSrc = readFileSync(
      path.join(repoRoot, 'src/features/pdf-engine/components/PdfCoordinateEditor.tsx'),
      'utf8',
    )
    expect(editorSrc).toMatch(/claimLegalRepPresetsEnabled\s*\?/)
    expect(editorSrc).toContain('CLAIM_LEGAL_REP_STATIC_PRESETS')
    const pageSrc = readFileSync(
      path.join(repoRoot, 'src/features/insurance-claim-admin/pages/InsuranceClaimDocumentEditorPage.tsx'),
      'utf8',
    )
    expect(pageSrc).toContain('claimLegalRepPresetsEnabled')
  })

  it('전자계약 PdfTemplateEditorPage does not enable claim text output UI', () => {
    const pageSrc = readFileSync(
      path.join(repoRoot, 'src/features/pdf-engine/pages/PdfTemplateEditorPage.tsx'),
      'utf8',
    )
    expect(pageSrc).not.toContain('enableClaimTextOutput')
    expect(pageSrc).not.toContain('PdfClaimTextOutputPanel')
  })
})
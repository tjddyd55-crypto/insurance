import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')

function readSrc(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), 'utf8')
}

const SHELL_MAIN_CLASS = 'page page--with-back insurer-news-page'

describe('InsurerNewsUploadPageShell — 업로드 경로 SSOT', () => {
  it('쉘은 기존 원수사 업로드와 동일한 main 클래스를 사용한다', () => {
    const shell = readSrc('src/features/insurer-news/pages/InsurerNewsUploadPageShell.tsx')
    expect(shell).toContain(SHELL_MAIN_CLASS)
    expect(shell).not.toContain('user-page')
  })

  it('원수사·동적 board-writer 업로드 페이지가 쉘과 InsurerNewsForm을 공유한다', () => {
    const manager = readSrc('src/features/insurer-news/pages/InsurerManagerNewsUploadPage.tsx')
    const boardWriter = readSrc('src/features/insurer-news/pages/BoardWriterNewsUploadPage.tsx')
    const form = readSrc('src/features/insurer-news/components/InsurerNewsForm.tsx')

    expect(manager).toContain('InsurerNewsUploadPageShell')
    expect(manager).toContain('InsurerNewsForm')
    expect(boardWriter).toContain('InsurerNewsUploadPageShell')
    expect(boardWriter).toContain('InsurerNewsForm')
    expect(boardWriter).not.toMatch(/main className="[^"]*user-page/)
    expect(form).toContain('FileUploader')
  })

  it('board-writer PC 레이아웃 본문에 app-main-content 와 동일한 세로 스크롤을 둔다', () => {
    const css = readSrc('src/features/insurer-news/pages/board-writer-workspace.css')
    expect(css).toMatch(/board-writer-workspace-layout--pc[\s\S]*overflow:\s*hidden/)
    expect(css).toMatch(
      /\.board-writer-workspace-layout--pc \.board-writer-workspace-layout__content[\s\S]*overflow-y:\s*auto/,
    )
  })

  it('동적 slug 라우트가 업로드 페이지에 연결된다', () => {
    const router = readSrc('src/appRouter.tsx')
    expect(router).toContain("path: 'board-writer/boards/:boardSlug'")
    expect(router).toContain('{ path: \'news/upload\', element: <BoardWriterNewsUploadPage /> }')
  })
})
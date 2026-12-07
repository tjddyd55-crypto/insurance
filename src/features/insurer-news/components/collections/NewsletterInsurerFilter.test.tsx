// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import {
  NewsletterInsurerFilterTags,
  NewsletterInsurerFilterToolbarControls,
} from './NewsletterInsurerFilter'

describe('NewsletterInsurerFilter UI', () => {
  it('hides tags when nothing selected and omits count summary copy', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    try {
      await act(async () => {
        root.render(
          <NewsletterInsurerFilterTags
            selectedCodes={new Set()}
            codeToName={new Map()}
            onRemoveCode={() => {}}
          />,
        )
      })
      expect(document.querySelector('.newsletter-insurer-filter__tags')).toBeNull()
      expect(document.body.textContent).not.toMatch(/선택된 보험회사/)
    } finally {
      root.unmount()
      host.remove()
    }
  })

  it('shows tags and removes one selection via ×', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    const onRemove = vi.fn()
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    try {
      await act(async () => {
        root.render(
          <NewsletterInsurerFilterTags
            selectedCodes={new Set(['KB01'])}
            codeToName={new Map([['KB01', 'KB손해보험']])}
            onRemoveCode={onRemove}
          />,
        )
      })
      expect(document.querySelector('.newsletter-insurer-filter__tag-label')?.textContent).toBe('KB손해보험')
      const removeBtn = document.querySelector('.newsletter-insurer-filter__tag-remove') as HTMLButtonElement
      expect(removeBtn.getAttribute('aria-label')).toBe('KB손해보험 선택 해제')
      await act(async () => removeBtn.click())
      expect(onRemove).toHaveBeenCalledWith('KB01')
    } finally {
      root.unmount()
      host.remove()
    }
  })

  it('shows active count on trigger and resets via 초기화', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    const onReset = vi.fn()
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    try {
      await act(async () => {
        root.render(
          <NewsletterInsurerFilterToolbarControls
            directoryState={{
              status: 'ready',
              life: [{ companyCode: 'L1', name: '한화생명' }],
              nonLife: [{ companyCode: 'N1', name: 'KB손해보험' }],
            }}
            selectedCodes={new Set(['L1'])}
            openPanel={null}
            onOpenPanelChange={() => {}}
            onToggleCode={() => {}}
            onReset={onReset}
          />,
        )
      })
      const lifeBtn = [...document.querySelectorAll('button')].find((el) =>
        el.textContent?.includes('생명보험'),
      )!
      expect(lifeBtn.textContent).toBe('생명보험 1 ▼')
      expect(lifeBtn.className).toContain('newsletter-insurer-filter__trigger--active')
      const resetBtn = [...document.querySelectorAll('button')].find((el) => el.textContent === '초기화')!
      await act(async () => resetBtn.click())
      expect(onReset).toHaveBeenCalledTimes(1)
    } finally {
      root.unmount()
      host.remove()
    }
  })
})
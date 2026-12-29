/**
 * @vitest-environment jsdom
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { previewScopePc, CoverageSimulatorScopeProvider } from '../CoverageSimulatorScope'
import {
  listConsultationsByTemplateId,
  saveConsultation,
} from '../storage/consultationRepository'
import { COVERAGE_SIMULATOR_PREVIEW_PC_USER_KEY, getScenarioById } from '../storage/scenarioRepository'
import { saveScenarioTemplate } from '../storage/templateRepository'
import { createConsultationFromTemplate } from '../domain/templateOperations'
import { createEmptyConsultationDraft } from '../domain/startConsultation'
import type { ScenarioTemplate } from '../domain/templateTypes'
import { CoverageSimulatorToastProvider } from './CoverageSimulatorToast'
import { CoverageThreePaneWorkspace } from './CoverageThreePaneWorkspace'

vi.mock('../../auth/AuthProvider', () => ({
  useAuth: () => ({
    user: { id: 'user-1' },
    token: 'token-1',
    isAuthenticated: true,
  }),
}))

vi.mock('./CoverageEditorSsot', () => ({
  CoverageEditorSsot: () => <div data-testid="coverage-editor-stub" />,
  resolveCoverageEditorVariant: () => 'pc' as const,
}))

vi.mock('./SimulationCustomerField', () => ({
  SimulationCustomerField: () => null,
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const userKey = COVERAGE_SIMULATOR_PREVIEW_PC_USER_KEY

function stubMatchMediaPc() {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
}

function baseTemplate(overrides: Partial<ScenarioTemplate> & Pick<ScenarioTemplate, 'id' | 'name'>): ScenarioTemplate {
  const now = '2026-06-01T00:00:00.000Z'
  return {
    sourceType: 'user',
    items: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function seedMainWorkspaceFixtures() {
  const cancerTemplate = saveScenarioTemplate(
    userKey,
    baseTemplate({ id: 'tpl-cancer', name: '암' }),
  )
  const brainTemplate = saveScenarioTemplate(
    userKey,
    baseTemplate({ id: 'tpl-brain-copy', name: '뇌혈관 치료 복사본' }),
  )

  const brainSimA = saveConsultation(
    userKey,
    createConsultationFromTemplate(brainTemplate, {
      description: '',
    }),
  )
  brainSimA.title = '뇌 시뮬 A'
  saveConsultation(userKey, brainSimA)

  const brainSimB = saveConsultation(
    userKey,
    createConsultationFromTemplate(brainTemplate, { description: '' }),
  )
  brainSimB.title = '뇌 시뮬 B'
  saveConsultation(userKey, brainSimB)

  const templateLess = saveConsultation(
    userKey,
    createEmptyConsultationDraft(null, '템플릿 없음 시뮬'),
  )

  const orphan = saveConsultation(
    userKey,
    {
      ...createConsultationFromTemplate(cancerTemplate, { description: '' }),
      title: '기존 템플릿 시뮬',
      templateId: 'deleted-template-id',
      templateNameSnapshot: '삭제된 시나리오',
    },
  )

  return { cancerTemplate, brainTemplate, brainSimA, brainSimB, templateLess, orphan }
}

function seedCustomerTabFixtures() {
  const brainTemplate = saveScenarioTemplate(
    userKey,
    baseTemplate({ id: 'tpl-brain-customer', name: '뇌혈관 치료 복사본' }),
  )

  const forCustomer5 = saveConsultation(
    userKey,
    createConsultationFromTemplate(brainTemplate, {
      customer: { customerId: '5', customerNameSnapshot: '고객5' },
    }),
  )
  forCustomer5.title = '고객5 전용 시뮬'
  saveConsultation(userKey, forCustomer5)

  const forOther = saveConsultation(
    userKey,
    createConsultationFromTemplate(brainTemplate, {
      customer: { customerId: '9', customerNameSnapshot: '다른고객' },
    }),
  )
  forOther.title = '다른 고객 시뮬'
  saveConsultation(userKey, forOther)

  return { brainTemplate, forCustomer5, forOther }
}

function simulationRowTitles(): string[] {
  return [...document.querySelectorAll('.cs-three-pane-simulation-row__customer')].map(
    (node) => node.textContent?.trim() ?? '',
  )
}

function clickScenarioByName(name: string) {
  const buttons = document.querySelectorAll<HTMLButtonElement>('.cs-three-pane-scenario-row__main')
  for (const button of buttons) {
    if (button.textContent?.includes(name)) {
      act(() => {
        button.click()
      })
      return
    }
  }
  throw new Error(`시나리오 버튼을 찾지 못함: ${name}`)
}

function clickSimulationByTitle(title: string) {
  const rows = document.querySelectorAll('.cs-three-pane-simulation-row')
  for (const row of rows) {
    const label = row.querySelector('.cs-three-pane-simulation-row__customer')
    if (label?.textContent?.includes(title)) {
      const main = row.querySelector<HTMLButtonElement>('.cs-three-pane-simulation-row__main')
      act(() => {
        main?.click()
      })
      return
    }
  }
  throw new Error(`시뮬레이션 행을 찾지 못함: ${title}`)
}

function clickAddSimulation() {
  const add = document.querySelector<HTMLButtonElement>(
    '.cs-three-pane__column--simulation .cs-three-pane__add',
  )
  expect(add).toBeTruthy()
  act(() => {
    add?.click()
  })
}

function clickAddScenario() {
  const add = document.querySelector<HTMLButtonElement>(
    '.cs-three-pane__column--scenario .cs-three-pane__add',
  )
  expect(add).toBeTruthy()
  act(() => {
    add?.click()
  })
}

function scenarioRowTitles(): string[] {
  return [...document.querySelectorAll('.cs-three-pane-scenario-row__title')].map(
    (node) => node.textContent?.trim() ?? '',
  )
}

async function fillNameCreateDialog(name: string) {
  const input = document.querySelector<HTMLInputElement>(
    '.coverage-simulator-name-create-modal input',
  )
  expect(input).toBeTruthy()
  await act(async () => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
    descriptor?.set?.call(input, name)
    input!.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function clickCreateDialogConfirm() {
  const confirmButtons = [...document.querySelectorAll<HTMLButtonElement>('button')].filter(
    (btn) => btn.textContent?.trim() === '만들기',
  )
  expect(confirmButtons.length).toBeGreaterThan(0)
  await act(async () => {
    confirmButtons[0].click()
  })
  await flushMicrotasks()
}

async function flushMicrotasks() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

function renderWorkspace(options?: {
  customerFilter?: { customerId: string; customerName?: string }
  density?: 'default' | 'compact'
}) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)

  act(() => {
    root.render(
      <MemoryRouter>
        <CoverageSimulatorScopeProvider {...previewScopePc}>
          <CoverageSimulatorToastProvider>
            <CoverageThreePaneWorkspace
              showAppBar={false}
              density={options?.density ?? 'default'}
              customerFilter={options?.customerFilter}
            />
          </CoverageSimulatorToastProvider>
        </CoverageSimulatorScopeProvider>
      </MemoryRouter>,
    )
  })

  return {
    host,
    unmount: () => {
      act(() => {
        root.unmount()
      })
      host.remove()
    },
  }
}

describe('CoverageThreePaneWorkspace scenario filtering', () => {
  let mounted: { unmount: () => void } | null = null

  beforeEach(() => {
    localStorage.clear()
    stubMatchMediaPc()
  })

  afterEach(() => {
    mounted?.unmount()
    mounted = null
    localStorage.clear()
  })

  it('filters the simulation list by selected scenario and excludes orphan rows', async () => {
    seedMainWorkspaceFixtures()
    mounted = renderWorkspace()

    clickScenarioByName('암')
    expect(document.body.textContent).toContain('저장된 시뮬레이션이 없습니다.')
    expect(simulationRowTitles()).toEqual([])

    clickScenarioByName('뇌혈관 치료 복사본')
    const titles = simulationRowTitles()
    expect(titles).toContain('뇌 시뮬 A')
    expect(titles).toContain('뇌 시뮬 B')
    expect(titles).not.toContain('템플릿 없음 시뮬')
    expect(titles).not.toContain('기존 템플릿 시뮬')
  })

  it('updates the middle list when switching scenarios and clears the content pane', async () => {
    seedMainWorkspaceFixtures()
    mounted = renderWorkspace()

    clickScenarioByName('뇌혈관 치료 복사본')
    clickSimulationByTitle('뇌 시뮬 A')
    expect(document.querySelector('[data-testid="coverage-editor-stub"]')).toBeTruthy()

    clickScenarioByName('암')
    expect(document.body.textContent).toContain('시뮬레이션을 선택하거나 새로 만들어 주세요.')
    expect(document.querySelector('[data-testid="coverage-editor-stub"]')).toBeFalsy()
    expect(simulationRowTitles()).toEqual([])
  })

  it('shows only the filtered customer simulations for the selected scenario', () => {
    seedCustomerTabFixtures()
    mounted = renderWorkspace({ customerFilter: { customerId: '5' }, density: 'compact' })

    clickScenarioByName('뇌혈관 치료 복사본')
    const titles = simulationRowTitles()
    expect(titles).toEqual(['고객5 전용 시뮬'])
    expect(titles).not.toContain('다른 고객 시뮬')
  })

  it('creates a simulation linked to the selected scenario via + 추가', async () => {
    const { brainTemplate } = seedMainWorkspaceFixtures()
    mounted = renderWorkspace()

    clickScenarioByName('뇌혈관 치료 복사본')
    clickAddSimulation()

    const input = document.querySelector<HTMLInputElement>(
      '.coverage-simulator-name-create-modal input',
    )
    expect(input).toBeTruthy()
    await act(async () => {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
      descriptor?.set?.call(input, '신규 시뮬')
      input!.dispatchEvent(new Event('input', { bubbles: true }))
    })

    const confirmButtons = [...document.querySelectorAll<HTMLButtonElement>('button')].filter(
      (btn) => btn.textContent?.trim() === '만들기',
    )
    expect(confirmButtons.length).toBeGreaterThan(0)
    await act(async () => {
      confirmButtons[0].click()
    })
    await flushMicrotasks()

    expect(simulationRowTitles()).toContain('신규 시뮬')

    const allForTemplate = listConsultationsByTemplateId(userKey, brainTemplate.id)
    expect(allForTemplate.some((row) => row.title === '신규 시뮬')).toBe(true)
    const detail = getScenarioById(
      userKey,
      allForTemplate.find((row) => row.title === '신규 시뮬')!.id,
    )
    expect(detail?.templateId).toBe(brainTemplate.id)
  })

  it('shows customer-tab scenario and simulation in the main workspace after navigation', async () => {
    const scenarioName = '고객 탭 신규 시나리오'
    const simulationName = '고객 탭 신규 시뮬'

    mounted = renderWorkspace({ customerFilter: { customerId: '5' }, density: 'compact' })
    clickAddScenario()
    await fillNameCreateDialog(scenarioName)
    await clickCreateDialogConfirm()

    clickAddSimulation()
    await fillNameCreateDialog(simulationName)
    await clickCreateDialogConfirm()

    expect(scenarioRowTitles()).toContain(scenarioName)
    expect(simulationRowTitles()).toContain(simulationName)

    mounted.unmount()
    mounted = null

    mounted = renderWorkspace()
    expect(scenarioRowTitles()).toContain(scenarioName)
    clickScenarioByName(scenarioName)
    expect(simulationRowTitles()).toContain(simulationName)
  })

  it('main workspace lists all customers’ simulations for a scenario; customer tab stays scoped', () => {
    const sharedTemplate = saveScenarioTemplate(
      userKey,
      baseTemplate({ id: 'tpl-shared-multi', name: '공유 시나리오' }),
    )

    const sim5 = saveConsultation(
      userKey,
      createConsultationFromTemplate(sharedTemplate, {
        customer: { customerId: '5', customerNameSnapshot: '고객5' },
      }),
    )
    sim5.title = '고객5 공유 시뮬'
    saveConsultation(userKey, sim5)

    const sim9 = saveConsultation(
      userKey,
      createConsultationFromTemplate(sharedTemplate, {
        customer: { customerId: '9', customerNameSnapshot: '고객9' },
      }),
    )
    sim9.title = '고객9 공유 시뮬'
    saveConsultation(userKey, sim9)

    mounted = renderWorkspace()
    clickScenarioByName('공유 시나리오')
    const mainTitles = simulationRowTitles()
    expect(mainTitles).toContain('고객5 공유 시뮬')
    expect(mainTitles).toContain('고객9 공유 시뮬')

    mounted.unmount()
    mounted = null

    mounted = renderWorkspace({ customerFilter: { customerId: '5' }, density: 'compact' })
    clickScenarioByName('공유 시나리오')
    const customerTitles = simulationRowTitles()
    expect(customerTitles).toEqual(['고객5 공유 시뮬'])
    expect(customerTitles).not.toContain('고객9 공유 시뮬')
  })

  it('lists legacy-client simulations under the matching scenario', () => {
    const legacyId = 'legacy-client-uuid'
    const template = saveScenarioTemplate(
      userKey,
      baseTemplate({
        id: 'tpl-server-id',
        name: '레거시 시나리오',
        legacyClientId: legacyId,
      }),
    )
    const legacySim = saveConsultation(
      userKey,
      {
        ...createConsultationFromTemplate(template, { description: '' }),
        templateId: legacyId,
        title: '레거시 연결 시뮬',
      },
    )

    mounted = renderWorkspace()
    clickScenarioByName('레거시 시나리오')
    expect(simulationRowTitles()).toContain('레거시 연결 시뮬')
    void legacySim
  })
})
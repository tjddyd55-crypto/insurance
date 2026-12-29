// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  collectPcTopNavigationActionsFlexParticipants,
  detectPcTopNavigationGroupsVisualOverflow,
  measureHorizontalSpanFromDescendants,
  measurePcTopNavigationActionsIntrinsicWidth,
  clampPcTopNavigationOverflowMenuLeft,
  resolvePcTopNavigationCompactMode,
  resolvePcTopNavigationOverflowMenuPosition,
  resolvePcTopNavigationVisibleGroupCount,
  totalWidthForVisiblePcTopNavigationGroups,
} from './pcTopNavigationCompactOverflow'

describe('resolvePcTopNavigationVisibleGroupCount', () => {
  const groupWidths = [80, 72, 90, 88, 76, 84, 70, 82, 68, 74, 66]
  const base = {
    barWidth: 800,
    actionsIntrinsicWidth: 180,
    barGap: 12,
    groupWidths,
    groupsGap: 4,
    moreButtonWidth: 88,
    hysteresisPx: 2,
  }

  it('shows all groups when everything fits', () => {
    expect(
      resolvePcTopNavigationVisibleGroupCount({
        barWidth: 1440,
        actionsIntrinsicWidth: 200,
        barGap: 12,
        groupWidths,
        groupsGap: 4,
        moreButtonWidth: 88,
        previousVisibleCount: groupWidths.length,
      }),
    ).toBe(groupWidths.length)
  })

  it('reserves 더보기 width when not all groups fit', () => {
    const visible = resolvePcTopNavigationVisibleGroupCount({
      ...base,
      previousVisibleCount: groupWidths.length,
    })
    expect(visible).toBeLessThan(groupWidths.length)
    const used = totalWidthForVisiblePcTopNavigationGroups({
      groupWidths,
      groupsGap: 4,
      moreButtonWidth: 88,
      visibleCount: visible,
    })
    expect(used).toBeLessThanOrEqual(800 - 180 - 12)
  })

  it('shows only 더보기 when bar is extremely narrow', () => {
    expect(
      resolvePcTopNavigationVisibleGroupCount({
        ...base,
        barWidth: 280,
        actionsIntrinsicWidth: 180,
        previousVisibleCount: 3,
      }),
    ).toBe(0)
    const used = totalWidthForVisiblePcTopNavigationGroups({
      groupWidths,
      groupsGap: 4,
      moreButtonWidth: 88,
      visibleCount: 0,
    })
    expect(used).toBe(88)
  })

  it('applies hysteresis when shrinking visible count', () => {
    const visibleTight = resolvePcTopNavigationVisibleGroupCount({
      ...base,
      barWidth: 620,
      previousVisibleCount: 5,
    })
    const visibleLoose = resolvePcTopNavigationVisibleGroupCount({
      ...base,
      barWidth: 622,
      previousVisibleCount: 5,
    })
    expect(visibleLoose).toBeGreaterThanOrEqual(visibleTight)
  })
})

describe('resolvePcTopNavigationCompactMode', () => {
  const base = {
    barWidth: 800,
    actionsIntrinsicWidth: 180,
    barGap: 12,
    hysteresisPx: 2,
  }

  it('enters compact when groups exceed available width', () => {
    expect(
      resolvePcTopNavigationCompactMode({
        ...base,
        groupsScrollWidth: 700,
        currentlyCompact: false,
      }),
    ).toBe(true)
  })

  it('enters compact when groups visually overflow even if intrinsic math is slightly low', () => {
    expect(
      resolvePcTopNavigationCompactMode({
        barWidth: 1100,
        actionsIntrinsicWidth: 200,
        groupsScrollWidth: 919,
        barGap: 12,
        currentlyCompact: false,
        groupsVisualOverflow: true,
        hysteresisPx: 2,
      }),
    ).toBe(true)
  })

  it('stays normal when groups fit with hysteresis', () => {
    expect(
      resolvePcTopNavigationCompactMode({
        ...base,
        groupsScrollWidth: 600,
        currentlyCompact: false,
      }),
    ).toBe(false)
  })

  it('exits compact when groups fit available width', () => {
    expect(
      resolvePcTopNavigationCompactMode({
        ...base,
        groupsScrollWidth: 600,
        currentlyCompact: true,
      }),
    ).toBe(false)
  })

  it('stays compact until hysteresis threshold', () => {
    expect(
      resolvePcTopNavigationCompactMode({
        ...base,
        groupsScrollWidth: 607,
        currentlyCompact: true,
      }),
    ).toBe(true)
  })

  it('ignores groupsVisualOverflow while already compact (groups are off-screen)', () => {
    expect(
      resolvePcTopNavigationCompactMode({
        ...base,
        groupsScrollWidth: 600,
        currentlyCompact: true,
        groupsVisualOverflow: true,
      }),
    ).toBe(false)
  })

  it('exits compact after widening even when actions row would flex-grow in compact layout', () => {
    expect(
      resolvePcTopNavigationCompactMode({
        barWidth: 1440,
        actionsIntrinsicWidth: 200,
        groupsScrollWidth: 900,
        barGap: 12,
        currentlyCompact: true,
        hysteresisPx: 2,
      }),
    ).toBe(false)
  })
})

describe('collectPcTopNavigationActionsFlexParticipants', () => {
  it('promotes display:contents wrappers to real flex items', () => {
    const actions = document.createElement('div')
    document.body.append(actions)

    const wrapper = document.createElement('div')
    wrapper.style.display = 'contents'
    const bellHost = document.createElement('div')
    bellHost.className = 'header-right'
    const bell = document.createElement('button')
    bell.className = 'notification-icon'
    bell.textContent = '🔔'
    bellHost.append(bell)
    wrapper.append(bellHost)
    actions.append(wrapper)

    const participants = collectPcTopNavigationActionsFlexParticipants(actions)
    expect(participants).toHaveLength(1)
    expect(participants[0]).toBe(bellHost)

    actions.remove()
  })
})

describe('measurePcTopNavigationActionsIntrinsicWidth', () => {
  it('sums child scroll widths and flex gap', () => {
    const actions = document.createElement('div')
    actions.style.display = 'flex'
    actions.style.gap = '8px'
    document.body.append(actions)

    const first = document.createElement('span')
    first.textContent = 'AAAA'
    first.style.width = '40px'
    first.style.display = 'inline-block'
    const second = document.createElement('span')
    second.textContent = 'BBBBBB'
    second.style.width = '60px'
    second.style.display = 'inline-block'
    actions.append(first, second)

    Object.defineProperty(first, 'scrollWidth', { value: 40, configurable: true })
    Object.defineProperty(second, 'scrollWidth', { value: 60, configurable: true })
    Object.defineProperty(first, 'offsetWidth', { value: 40, configurable: true })
    Object.defineProperty(second, 'offsetWidth', { value: 60, configurable: true })

    const width = measurePcTopNavigationActionsIntrinsicWidth(actions)
    expect(width).toBeGreaterThanOrEqual(100)

    actions.remove()
  })

  it('includes notification bell behind display:contents root', () => {
    const actions = document.createElement('div')
    actions.style.display = 'inline-flex'
    actions.style.gap = '8px'
    document.body.append(actions)

    const ai = document.createElement('button')
    ai.textContent = 'AI'
    Object.defineProperty(ai, 'scrollWidth', { value: 36, configurable: true })
    Object.defineProperty(ai, 'offsetWidth', { value: 36, configurable: true })
    ai.getBoundingClientRect = () =>
      new DOMRect(100, 0, 36, 32) as DOMRect

    const contentsRoot = document.createElement('div')
    contentsRoot.className = 'app-workspace-chrome-header__notification-root'
    contentsRoot.style.display = 'contents'
    Object.defineProperty(contentsRoot, 'scrollWidth', { value: 0, configurable: true })
    Object.defineProperty(contentsRoot, 'offsetWidth', { value: 0, configurable: true })

    const bellHost = document.createElement('div')
    bellHost.className = 'app-workspace-chrome-header__header-right'
    const bell = document.createElement('button')
    bell.className = 'notification-icon'
    bell.textContent = '🔔'
    Object.defineProperty(bellHost, 'scrollWidth', { value: 40, configurable: true })
    Object.defineProperty(bellHost, 'offsetWidth', { value: 40, configurable: true })
    bellHost.getBoundingClientRect = () => new DOMRect(144, 0, 40, 32) as DOMRect
    bellHost.append(bell)
    contentsRoot.append(bellHost)

    actions.append(ai, contentsRoot)

    const width = measurePcTopNavigationActionsIntrinsicWidth(actions)
    expect(width).toBeGreaterThanOrEqual(76)
    expect(collectPcTopNavigationActionsFlexParticipants(actions).map((el) => el.className)).toEqual([
      '',
      'app-workspace-chrome-header__header-right',
    ])

    actions.remove()
  })

  it('uses descendant horizontal span when direct metrics are zero', () => {
    const actions = document.createElement('div')
    actions.style.display = 'flex'
    document.body.append(actions)

    const wrapper = document.createElement('div')
    wrapper.style.display = 'contents'
    const inner = document.createElement('span')
    inner.textContent = 'badge'
    inner.style.display = 'inline-block'
    Object.defineProperty(inner, 'scrollWidth', { value: 50, configurable: true })
    Object.defineProperty(inner, 'offsetWidth', { value: 50, configurable: true })
    inner.getBoundingClientRect = () => new DOMRect(10, 0, 50, 20) as DOMRect
    wrapper.append(inner)
    actions.append(wrapper)

    expect(measureHorizontalSpanFromDescendants(actions)).toBe(50)
    expect(measurePcTopNavigationActionsIntrinsicWidth(actions)).toBeGreaterThanOrEqual(50)

    actions.remove()
  })
})

describe('detectPcTopNavigationGroupsVisualOverflow', () => {
  it('detects scrollWidth overflow', () => {
    const groups = document.createElement('div')
    Object.defineProperty(groups, 'scrollWidth', { value: 920, configurable: true })
    Object.defineProperty(groups, 'clientWidth', { value: 888, configurable: true })
    groups.getBoundingClientRect = () => new DOMRect(0, 0, 888, 40) as DOMRect
    expect(detectPcTopNavigationGroupsVisualOverflow(groups)).toBe(true)
  })

  it('detects last group clipped by container right edge', () => {
    const groups = document.createElement('div')
    Object.defineProperty(groups, 'scrollWidth', { value: 400, configurable: true })
    Object.defineProperty(groups, 'clientWidth', { value: 400, configurable: true })
    groups.getBoundingClientRect = () => new DOMRect(100, 0, 300, 40) as DOMRect

    const last = document.createElement('button')
    last.getBoundingClientRect = () => new DOMRect(350, 0, 80, 36) as DOMRect
    groups.append(last)

    expect(detectPcTopNavigationGroupsVisualOverflow(groups)).toBe(true)
  })
})

describe('clampPcTopNavigationOverflowMenuLeft', () => {
  it('keeps button left alignment when the menu fits', () => {
    expect(
      clampPcTopNavigationOverflowMenuLeft({
        anchorLeft: 120,
        menuWidth: 280,
        viewportWidth: 1440,
      }),
    ).toBe(120)
  })

  it('clamps at 1024px viewport with 320px menu (reported 5px past-edge case)', () => {
    const left = clampPcTopNavigationOverflowMenuLeft({
      anchorLeft: 709,
      menuWidth: 320,
      viewportWidth: 1024,
    })
    expect(left + 320).toBeLessThanOrEqual(1024 - 8)
    expect(left).toBe(696)
  })

  it('preserves 8px right padding at 800px viewport with 320px menu', () => {
    const left = clampPcTopNavigationOverflowMenuLeft({
      anchorLeft: 480,
      menuWidth: 320,
      viewportWidth: 800,
    })
    expect(left + 320).toBe(800 - 8)
    expect(left).toBe(472)
  })

  it('uses full viewport-inner width when menu spans nearly 100vw - 16px', () => {
    const menuWidth = 784
    const left = clampPcTopNavigationOverflowMenuLeft({
      anchorLeft: 480,
      menuWidth,
      viewportWidth: 800,
    })
    expect(left).toBe(8)
    expect(left + menuWidth).toBeLessThanOrEqual(800 - 8)
  })
})

describe('resolvePcTopNavigationOverflowMenuPosition', () => {
  it('places menu below the button with viewport-aware maxHeight', () => {
    const position = resolvePcTopNavigationOverflowMenuPosition({
      anchorLeft: 40,
      anchorBottom: 52,
      menuWidth: 280,
      viewportWidth: 1440,
      viewportHeight: 900,
    })
    expect(position).toEqual({ top: 56, left: 40, maxHeight: 836 })
  })
})
export type PcTopNavigationOverflowLayoutInput = {
  /** `.pc-top-navigation__bar` client width */
  barWidth: number
  /** Natural content width of `.pc-top-navigation__actions` (not flex-grown layout width) */
  actionsIntrinsicWidth: number
  /** flex `gap` on the bar between major bar children (px) */
  barGap: number
  /** Measured width of each top-level group button, in order */
  groupWidths: readonly number[]
  /** flex `gap` inside `.pc-top-navigation__groups` (px) */
  groupsGap: number
  /** Natural width of the "더보기" button (px) */
  moreButtonWidth: number
  /** Last committed visible leading group count (for hysteresis) */
  previousVisibleCount: number
  hysteresisPx?: number
}

export type PcTopNavigationCompactOverflowInput = {
  /** `.pc-top-navigation__bar` client width */
  barWidth: number
  /** Natural content width of `.pc-top-navigation__actions` (not flex-grown layout width) */
  actionsIntrinsicWidth: number
  /** `.pc-top-navigation__groups` scroll width (full natural content width) */
  groupsScrollWidth: number
  /** flex `gap` on the bar between major bar children (px) */
  barGap: number
  currentlyCompact: boolean
  hysteresisPx?: number
  /** When false, real layout overflow on the groups row (non-compact only). */
  groupsVisualOverflow?: boolean
}

export function measureElementHorizontalIntrinsicWidth(element: HTMLElement): number {
  const rect = element.getBoundingClientRect()
  return Math.max(element.scrollWidth, element.offsetWidth, rect.width)
}

export function totalWidthForVisiblePcTopNavigationGroups(input: {
  groupWidths: readonly number[]
  groupsGap: number
  moreButtonWidth: number
  visibleCount: number
}): number {
  const totalGroups = input.groupWidths.length
  const visible = Math.max(0, Math.min(input.visibleCount, totalGroups))
  if (totalGroups === 0) {
    return 0
  }
  if (visible === 0) {
    return input.moreButtonWidth
  }

  let sum = 0
  for (let index = 0; index < visible; index += 1) {
    sum += input.groupWidths[index] ?? 0
  }
  sum += (visible - 1) * input.groupsGap

  if (visible < totalGroups) {
    sum += input.groupsGap + input.moreButtonWidth
  }

  return sum
}

/**
 * How many leading menu groups fit in the bar without clipping, reserving "더보기" when needed.
 */
export function resolvePcTopNavigationVisibleGroupCount(
  input: PcTopNavigationOverflowLayoutInput,
): number {
  const totalGroups = input.groupWidths.length
  if (totalGroups === 0) {
    return 0
  }

  const hysteresis = input.hysteresisPx ?? 2
  const availableForGroups = Math.max(
    0,
    input.barWidth - input.actionsIntrinsicWidth - input.barGap,
  )

  const layoutSlice = {
    groupWidths: input.groupWidths,
    groupsGap: input.groupsGap,
    moreButtonWidth: input.moreButtonWidth,
  }

  let ideal = totalGroups
  for (let count = totalGroups; count >= 0; count -= 1) {
    if (
      totalWidthForVisiblePcTopNavigationGroups({ ...layoutSlice, visibleCount: count }) <=
      availableForGroups
    ) {
      ideal = count
      break
    }
  }

  const previous = Math.max(0, Math.min(input.previousVisibleCount, totalGroups))
  if (previous === ideal) {
    return ideal
  }

  if (previous > ideal) {
    if (
      totalWidthForVisiblePcTopNavigationGroups({ ...layoutSlice, visibleCount: previous }) <=
      availableForGroups + hysteresis
    ) {
      return previous
    }
    return ideal
  }

  if (
    totalWidthForVisiblePcTopNavigationGroups({
      ...layoutSlice,
      visibleCount: previous + 1,
    }) >
    availableForGroups - hysteresis
  ) {
    return previous
  }

  return ideal
}

export function hasPcTopNavigationMenuOverflow(
  visibleCount: number,
  totalGroups: number,
): boolean {
  return visibleCount < totalGroups
}

function parseFlexGapPx(container: HTMLElement): number {
  const style = getComputedStyle(container)
  const gap = Number.parseFloat(style.columnGap || style.gap || '0')
  return Number.isFinite(gap) ? gap : 0
}

function isElementVisibleForMeasurement(element: HTMLElement): boolean {
  const style = getComputedStyle(element)
  if (style.display === 'none' || style.visibility === 'hidden') {
    return false
  }
  return true
}

/**
 * Flex participants: direct children, promoting `display: contents` wrappers.
 */
export function collectPcTopNavigationActionsFlexParticipants(
  actions: HTMLElement,
): HTMLElement[] {
  const participants: HTMLElement[] = []

  const promote = (node: HTMLElement) => {
    if (!isElementVisibleForMeasurement(node)) {
      return
    }
    const display = getComputedStyle(node).display
    if (display === 'contents') {
      for (const child of Array.from(node.children) as HTMLElement[]) {
        promote(child)
      }
      return
    }
    participants.push(node)
  }

  for (const child of Array.from(actions.children) as HTMLElement[]) {
    promote(child)
  }

  return participants
}

function measureParticipantIntrinsicWidth(participant: HTMLElement): number {
  const rect = participant.getBoundingClientRect()
  const fromMetrics = Math.max(participant.scrollWidth, participant.offsetWidth, rect.width)
  if (fromMetrics > 0) {
    return fromMetrics
  }

  return measureHorizontalSpanFromDescendants(participant)
}

/**
 * Horizontal span of visible layout boxes inside `root`, handling nested `display: contents`.
 */
export function measureHorizontalSpanFromDescendants(root: HTMLElement): number {
  let minLeft = Number.POSITIVE_INFINITY
  let maxRight = Number.NEGATIVE_INFINITY

  const hasVisibleLayoutChild = (element: HTMLElement): boolean => {
    for (const child of Array.from(element.children) as HTMLElement[]) {
      if (!isElementVisibleForMeasurement(child)) {
        continue
      }
      if (getComputedStyle(child).display === 'contents') {
        if (hasVisibleLayoutChild(child)) {
          return true
        }
        continue
      }
      return true
    }
    return false
  }

  const visit = (parent: HTMLElement) => {
    for (const child of Array.from(parent.children) as HTMLElement[]) {
      if (!isElementVisibleForMeasurement(child)) {
        continue
      }
      const display = getComputedStyle(child).display
      if (display === 'contents') {
        visit(child)
        continue
      }

      if (hasVisibleLayoutChild(child)) {
        visit(child)
        continue
      }

      const rect = child.getBoundingClientRect()
      const intrinsicW = Math.max(child.scrollWidth, child.offsetWidth, rect.width)
      if (intrinsicW <= 0 && rect.height <= 0) {
        continue
      }

      minLeft = Math.min(minLeft, rect.left)
      maxRight = Math.max(maxRight, rect.left + intrinsicW)
    }
  }

  visit(root)

  if (!Number.isFinite(minLeft) || !Number.isFinite(maxRight) || maxRight <= minLeft) {
    return 0
  }

  return maxRight - minLeft
}

/**
 * Natural width of the actions row — stable when flex-grown / shrunk in compact mode.
 * Uses flex participants (contents-safe) with descendant-span fallback.
 */
export function measurePcTopNavigationActionsIntrinsicWidth(actions: HTMLElement): number {
  const participants = collectPcTopNavigationActionsFlexParticipants(actions)
  const gap = parseFlexGapPx(actions)

  if (participants.length === 0) {
    return measureHorizontalSpanFromDescendants(actions)
  }

  let total = 0
  for (let index = 0; index < participants.length; index += 1) {
    total += measureParticipantIntrinsicWidth(participants[index])
    if (index > 0) {
      total += gap
    }
  }

  const span = measureHorizontalSpanFromDescendants(actions)
  return Math.max(total, span)
}

/**
 * True when group buttons are clipped in the current (non-compact) layout.
 */
export function detectPcTopNavigationGroupsVisualOverflow(groups: HTMLElement): boolean {
  if (groups.scrollWidth > groups.clientWidth + 1) {
    return true
  }

  const groupChildren = Array.from(groups.children) as HTMLElement[]
  if (groupChildren.length === 0) {
    return false
  }

  const containerRect = groups.getBoundingClientRect()
  let maxRight = Number.NEGATIVE_INFINITY
  for (const child of groupChildren) {
    if (!isElementVisibleForMeasurement(child)) {
      continue
    }
    const rect = child.getBoundingClientRect()
    maxRight = Math.max(maxRight, rect.right)
  }

  return maxRight > containerRect.right + 1
}

/**
 * Whether the PC top nav should use compact (hamburger + drawer) layout.
 * Compares groups' natural width to space they would occupy in a non-compact bar (no hamburger).
 * Hysteresis avoids flicker when widths are near the threshold.
 */
export function resolvePcTopNavigationCompactMode(
  input: PcTopNavigationCompactOverflowInput,
): boolean {
  const hysteresis = input.hysteresisPx ?? 2
  const availableForGroups = Math.max(
    0,
    input.barWidth - input.actionsIntrinsicWidth - input.barGap,
  )

  if (input.currentlyCompact) {
    return input.groupsScrollWidth > availableForGroups - hysteresis
  }

  if (input.groupsVisualOverflow) {
    return true
  }

  return input.groupsScrollWidth > availableForGroups + hysteresis
}

const DEFAULT_OVERFLOW_MENU_VIEWPORT_PADDING_PX = 8
const OVERFLOW_MENU_BELOW_BUTTON_GAP_PX = 4
const OVERFLOW_MENU_MIN_MAX_HEIGHT_PX = 120

export type PcTopNavigationOverflowMenuPositionInput = {
  /** Left edge of the "더보기" button (viewport coordinates) */
  anchorLeft: number
  /** Bottom edge of the "더보기" button (viewport coordinates) */
  anchorBottom: number
  /** Rendered width of `.pc-top-navigation__overflow-menu` */
  menuWidth: number
  viewportWidth: number
  viewportHeight: number
  viewportPadding?: number
}

/**
 * Keeps the overflow dropdown within the viewport with symmetric horizontal padding.
 * Anchors to the button's left when the menu fits; shifts left when it would overflow right.
 */
export function clampPcTopNavigationOverflowMenuLeft(input: {
  anchorLeft: number
  menuWidth: number
  viewportWidth: number
  viewportPadding?: number
}): number {
  const padding = input.viewportPadding ?? DEFAULT_OVERFLOW_MENU_VIEWPORT_PADDING_PX
  const menuWidth = Math.max(0, input.menuWidth)
  if (menuWidth <= 0) {
    return input.anchorLeft
  }

  let left = input.anchorLeft
  const rightEdge = left + menuWidth
  const maxRight = input.viewportWidth - padding
  if (rightEdge > maxRight) {
    left = Math.max(padding, maxRight - menuWidth)
  }
  if (left < padding) {
    left = padding
  }
  return left
}

export function resolvePcTopNavigationOverflowMenuPosition(
  input: PcTopNavigationOverflowMenuPositionInput,
): { top: number; left: number; maxHeight: number } {
  const padding = input.viewportPadding ?? DEFAULT_OVERFLOW_MENU_VIEWPORT_PADDING_PX
  const left = clampPcTopNavigationOverflowMenuLeft({
    anchorLeft: input.anchorLeft,
    menuWidth: input.menuWidth,
    viewportWidth: input.viewportWidth,
    viewportPadding: padding,
  })
  const top = input.anchorBottom + OVERFLOW_MENU_BELOW_BUTTON_GAP_PX
  const maxHeight = Math.max(
    OVERFLOW_MENU_MIN_MAX_HEIGHT_PX,
    input.viewportHeight - top - padding,
  )
  return { top, left, maxHeight }
}
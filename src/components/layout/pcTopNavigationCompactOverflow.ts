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
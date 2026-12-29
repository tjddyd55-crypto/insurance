import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import {
  measureElementHorizontalIntrinsicWidth,
  measurePcTopNavigationActionsIntrinsicWidth,
  resolvePcTopNavigationVisibleGroupCount,
} from './pcTopNavigationCompactOverflow'

const DEFAULT_BAR_GAP_PX = 12
const DEFAULT_GROUPS_GAP_PX = 4

type Options = {
  /** Re-run measurement when menu structure changes (groups count, badges, etc.) */
  measureKey: string
  totalGroups: number
  moreMeasureRef: RefObject<HTMLElement | null>
  onVisibleGroupCountChange?: (next: number, previous: number) => void
}

export function usePcTopNavigationOverflow({
  measureKey,
  totalGroups,
  moreMeasureRef,
  onVisibleGroupCountChange,
}: Options) {
  const barRef = useRef<HTMLDivElement | null>(null)
  const groupsRef = useRef<HTMLDivElement | null>(null)
  const actionsRef = useRef<HTMLDivElement | null>(null)
  const navRef = useRef<HTMLElement | null>(null)
  const visibleCountRef = useRef(totalGroups)

  const [visibleGroupCount, setVisibleGroupCount] = useState(totalGroups)

  useEffect(() => {
    visibleCountRef.current = visibleGroupCount
  }, [visibleGroupCount])

  const measure = useCallback(() => {
    const bar = barRef.current
    const groups = groupsRef.current
    const actions = actionsRef.current
    const moreMeasure = moreMeasureRef.current
    if (!bar || !groups || !actions || !moreMeasure) {
      return
    }

    const barStyle = getComputedStyle(bar)
    const barGap = Number.parseFloat(barStyle.columnGap || barStyle.gap || '0')
    const barGapPx = Number.isFinite(barGap) ? barGap : DEFAULT_BAR_GAP_PX

    const groupsStyle = getComputedStyle(groups)
    const groupsGap = Number.parseFloat(groupsStyle.columnGap || groupsStyle.gap || '0')
    const groupsGapPx = Number.isFinite(groupsGap) ? groupsGap : DEFAULT_GROUPS_GAP_PX

    const groupButtons = groups.querySelectorAll<HTMLElement>(
      'button.pc-top-navigation__group:not(.pc-top-navigation__more-measure)',
    )
    const groupWidths: number[] = []
    for (const button of groupButtons) {
      if (button.classList.contains('pc-top-navigation__more')) {
        continue
      }
      groupWidths.push(measureElementHorizontalIntrinsicWidth(button))
    }

    if (groupWidths.length !== totalGroups) {
      return
    }

    const moreButtonWidth = measureElementHorizontalIntrinsicWidth(moreMeasure)
    const actionsIntrinsicWidth = measurePcTopNavigationActionsIntrinsicWidth(actions)

    const previousVisible = visibleCountRef.current
    const nextVisible = resolvePcTopNavigationVisibleGroupCount({
      barWidth: bar.clientWidth,
      actionsIntrinsicWidth,
      barGap: barGapPx,
      groupWidths,
      groupsGap: groupsGapPx,
      moreButtonWidth,
      previousVisibleCount: previousVisible,
    })

    if (previousVisible !== nextVisible) {
      onVisibleGroupCountChange?.(nextVisible, previousVisible)
    }

    visibleCountRef.current = nextVisible
    setVisibleGroupCount(nextVisible)
  }, [moreMeasureRef, onVisibleGroupCountChange, totalGroups])

  useEffect(() => {
    measure()
  }, [measure, measureKey])

  useEffect(() => {
    const bar = barRef.current
    const groups = groupsRef.current
    const actions = actionsRef.current
    const nav = navRef.current
    if (!bar || !groups || !actions) {
      return
    }

    const targets = [bar, groups, actions, nav].filter(Boolean) as Element[]
    let frame = 0

    const schedule = () => {
      if (frame) {
        cancelAnimationFrame(frame)
      }
      frame = requestAnimationFrame(() => {
        frame = 0
        measure()
      })
    }

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(schedule)
        : null

    for (const target of targets) {
      observer?.observe(target)
    }

    window.addEventListener('resize', schedule)

    if (typeof document !== 'undefined' && 'fonts' in document) {
      void document.fonts.ready.then(schedule)
    }

    return () => {
      if (frame) {
        cancelAnimationFrame(frame)
      }
      observer?.disconnect()
      window.removeEventListener('resize', schedule)
    }
  }, [measure, measureKey])

  return {
    barRef,
    groupsRef,
    actionsRef,
    navRef,
    visibleGroupCount,
    remeasure: measure,
  }
}
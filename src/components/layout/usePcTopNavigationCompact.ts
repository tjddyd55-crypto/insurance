import { useCallback, useEffect, useRef, useState } from 'react'
import {
  detectPcTopNavigationGroupsVisualOverflow,
  measurePcTopNavigationActionsIntrinsicWidth,
  resolvePcTopNavigationCompactMode,
} from './pcTopNavigationCompactOverflow'

/** Gap between groups and actions in a non-compact bar (matches pc-top-navigation__bar). */
const NON_COMPACT_BAR_GAP_PX = 12

type Options = {
  /** Re-run measurement when menu structure changes (groups count, badges, etc.) */
  measureKey: string
}

export function usePcTopNavigationCompact({ measureKey }: Options) {
  const barRef = useRef<HTMLDivElement | null>(null)
  const groupsRef = useRef<HTMLDivElement | null>(null)
  const actionsRef = useRef<HTMLDivElement | null>(null)
  const navRef = useRef<HTMLElement | null>(null)
  const compactRef = useRef(false)

  const [isCompact, setIsCompact] = useState(false)
  const [chromeBottomPx, setChromeBottomPx] = useState(44)

  const measure = useCallback(() => {
    const bar = barRef.current
    const groups = groupsRef.current
    const actions = actionsRef.current
    const nav = navRef.current
    if (!bar || !groups || !actions) {
      return
    }

    const barGapForGroups = compactRef.current
      ? NON_COMPACT_BAR_GAP_PX
      : (() => {
          const style = getComputedStyle(bar)
          const gap = Number.parseFloat(style.columnGap || style.gap || '0')
          return Number.isFinite(gap) ? gap : NON_COMPACT_BAR_GAP_PX
        })()

    const actionsIntrinsicWidth = measurePcTopNavigationActionsIntrinsicWidth(actions)
    const groupsVisualOverflow = compactRef.current
      ? false
      : detectPcTopNavigationGroupsVisualOverflow(groups)

    const nextCompact = resolvePcTopNavigationCompactMode({
      barWidth: bar.clientWidth,
      actionsIntrinsicWidth,
      groupsScrollWidth: groups.scrollWidth,
      barGap: barGapForGroups,
      currentlyCompact: compactRef.current,
      groupsVisualOverflow,
    })

    compactRef.current = nextCompact
    setIsCompact(nextCompact)

    if (nav) {
      const bottom = nav.getBoundingClientRect().bottom
      if (Number.isFinite(bottom) && bottom > 0) {
        setChromeBottomPx(bottom)
      }
    }
  }, [])

  useEffect(() => {
    compactRef.current = isCompact
  }, [isCompact])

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
    isCompact,
    chromeBottomPx,
    remeasure: measure,
  }
}
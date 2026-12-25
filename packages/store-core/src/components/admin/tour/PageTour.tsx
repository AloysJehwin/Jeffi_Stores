'use client'

// i18n-keys: admin.tours.*
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import Popover from '@/components/ui/Popover'
import { FormButton } from '@/components/admin/kit/form'
import { arrowStep } from '@/lib/shared/reading-direction'
import { useHasScopes } from '@/contexts/AdminScopesContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { ALL_TOURS, TOUR_SCOPES, shouldAutoStart, tourForPath, visibleSteps, type AdminTour, type TourProgress, type TourStep } from '@/lib/admin/tours'
import {
  TOUR_RESET_EVENT,
  TOUR_START_EVENT,
  fetchTourMeta,
  findTarget,
  saveTourStatus,
  waitForTargets,
  type TourMeta,
} from './tour-client'

const PAD = 6
const AUTO_SETTLE_MS = 400
const MAX_WAIT_MS = 2000
// A page still loading on its own (slow network, first visit) shows its tour once its parts arrive.
const FIRST_TARGET_MS = 8000
const PHONE_QUERY = '(max-width: 639px)'

interface Session {
  tour: AdminTour
  steps: TourStep[]
  index: number
}
interface Box {
  top: number
  left: number
  width: number
  height: number
}

const isPhone = () => typeof window !== 'undefined' && window.matchMedia?.(PHONE_QUERY).matches === true
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
const sameBox = (a: Box | null, b: Box | null) => a === b || (!!a && !!b && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height)

function focusables(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLElement>('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')]
}

/** Spotlight, popover (bottom sheet on phones) and the controls for the current page's tour. Mounted once in AdminShell. */
export default function PageTour() {
  const t = useTranslations('admin.tours')
  const pathname = usePathname() || ''
  const scopes = useHasScopes(TOUR_SCOPES)
  const india = useStoreIsIndia()
  const [session, setSession] = useState<Session | null>(null)
  const [box, setBox] = useState<Box | null>(null)
  const [phone, setPhone] = useState(false)
  const meta = useRef<Promise<TourMeta | null> | null>(null)
  const progress = useRef<TourProgress>({})
  const autoDone = useRef(new Set<string>())
  const opener = useRef<HTMLElement | null>(null)
  const dialog = useRef<HTMLDivElement | null>(null)
  const titleId = useId()
  const bodyId = useId()

  const tour = useMemo(() => {
    const found = tourForPath(pathname)
    return found && (!found.scope || scopes[found.scope]) ? found : null
  }, [pathname, scopes])

  const loadMeta = useCallback(() => {
    if (!meta.current) {
      meta.current = fetchTourMeta().then(m => {
        if (m) progress.current = m.progress
        return m
      })
    }
    return meta.current
  }, [])

  const open = useCallback(
    async (target: AdminTour, mode: { auto: boolean }, signal?: { cancelled: boolean }): Promise<boolean> => {
      const names = target.steps.flatMap(s => (s.target ? [s.target] : []))
      const found = await waitForTargets(names, { minMs: mode.auto ? AUTO_SETTLE_MS : 0, maxMs: MAX_WAIT_MS, firstMs: mode.auto ? FIRST_TARGET_MS : undefined, signal })
      if (signal?.cancelled) return false
      const small = isPhone()
      const steps = visibleSteps(target.steps, found, small, india)
      // A page that never rendered its parts (still loading) gets no tour of its own accord this time.
      if (!steps.length || (mode.auto && !steps.some(s => s.target))) return false
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setPhone(small)
      setSession({ tour: target, steps, index: 0 })
      return true
    },
    [india]
  )

  // A page opened or navigated to: start its tour when the rule allows.
  useEffect(() => {
    setSession(null)
    if (!tour || autoDone.current.has(tour.id)) return
    const signal = { cancelled: false }
    let waiting = false
    void loadMeta().then(m => {
      if (signal.cancelled || !m || !shouldAutoStart(tour, progress.current, m.autoStart)) return
      autoDone.current.add(tour.id)
      waiting = true
      // Not shown (its parts never loaded): the next visit tries again.
      void open(tour, { auto: true }, signal).then(opened => {
        waiting = false
        if (!opened && !signal.cancelled) autoDone.current.delete(tour.id)
      })
    })
    return () => {
      signal.cancelled = true
      // Left while still waiting for the page's parts: coming back tries again.
      if (waiting) autoDone.current.delete(tour.id)
    }
  }, [tour, loadMeta, open])

  // The Page tour button, and Restart all tours.
  useEffect(() => {
    const start = () => {
      if (tour) void open(tour, { auto: false })
    }
    const reset = () => {
      progress.current = {}
      autoDone.current.clear()
      meta.current = null
    }
    window.addEventListener(TOUR_START_EVENT, start)
    window.addEventListener(TOUR_RESET_EVENT, reset)
    return () => {
      window.removeEventListener(TOUR_START_EVENT, start)
      window.removeEventListener(TOUR_RESET_EVENT, reset)
    }
  }, [tour, open])

  const step = session?.steps[session.index] ?? null
  const last = !!session && session.index === session.steps.length - 1

  const close = useCallback(
    (status: 'completed' | 'dismissed', tourId = session?.tour.id, version = session?.tour.version) => {
      if (tourId && version) {
        progress.current = { ...progress.current, [tourId]: { version, status } }
        void saveTourStatus(tourId, version, status)
      }
      setSession(null)
    },
    [session]
  )
  const dontShow = () => {
    progress.current = { ...progress.current, [ALL_TOURS]: { version: 1, status: 'dismissed' } }
    void saveTourStatus(ALL_TOURS, 1, 'dismissed')
    close('dismissed')
  }
  const go = useCallback((delta: number) => {
    setSession(s => (s ? { ...s, index: Math.min(Math.max(s.index + delta, 0), s.steps.length - 1) } : s))
  }, [])
  const next = () => (last ? close('completed') : go(1))

  // Scroll the target into view (it can sit inside <main>, the scroll container) and follow it while it moves.
  const targetName = step?.target
  useEffect(() => {
    if (!session) {
      setBox(null)
      return
    }
    let frame = 0
    let el: HTMLElement | null = null
    const smooth = !reducedMotion()
    const place = (cur: HTMLElement) => {
      cur.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: smooth ? 'smooth' : 'auto' })
    }
    if (targetName) {
      el = findTarget(targetName)
      if (el) place(el)
    }
    const measure = () => {
      if (targetName && (!el || !el.isConnected)) el = findTarget(targetName)
      let next: Box | null = null
      if (el) {
        const r = el.getBoundingClientRect()
        next = { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 }
      }
      setBox(prev => (sameBox(prev, next) ? prev : next))
      frame = requestAnimationFrame(measure)
    }
    measure()
    return () => cancelAnimationFrame(frame)
  }, [session, targetName])

  // Focus into the popover on each step, back to where it was on close.
  useEffect(() => {
    if (!session) return
    const primary = dialog.current?.querySelector<HTMLElement>('[data-tour-primary]')
    ;(primary ?? dialog.current)?.focus({ preventScroll: true })
  }, [session?.index, !!session]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (session) return
    const back = opener.current
    opener.current = null
    if (back?.isConnected) back.focus({ preventScroll: true })
  }, [session])

  useEffect(() => {
    if (!session) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close('dismissed')
      } else if (arrowStep(e.key, dialog.current ?? document.documentElement) === 1 && !e.altKey && !e.metaKey && !e.ctrlKey) {
        e.preventDefault()
        if (session.index < session.steps.length - 1) go(1)
      } else if (arrowStep(e.key, dialog.current ?? document.documentElement) === -1 && !e.altKey && !e.metaKey && !e.ctrlKey) {
        e.preventDefault()
        go(-1)
      } else if (e.key === 'Tab' && dialog.current) {
        const items = focusables(dialog.current)
        if (!items.length) return
        const first = items[0]
        const lastEl = items[items.length - 1]
        if (!dialog.current.contains(document.activeElement)) {
          e.preventDefault()
          first.focus()
        } else if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          lastEl.focus()
        } else if (!e.shiftKey && document.activeElement === lastEl) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [session, close, go])

  const anchor = useMemo(() => (box && !phone ? { getBoundingClientRect: () => liveBox(targetName, box) } : null), [box, phone, targetName])

  if (!session || !step) return null
  const count = session.steps.length
  const title = t(step.title)
  const body = t(step.body)
  const anchored = !!step.target && !!box

  const card = (
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      tabIndex={-1}
      className="pointer-events-auto flex w-[22rem] max-w-[calc(100vw-1rem)] flex-col gap-3 rounded-xl border border-border-default bg-surface-elevated p-4 text-start shadow-xl outline-none max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none"
    >
      <div className="space-y-1">
        <p className="text-[11px] font-medium uppercase tracking-wide text-foreground-muted">{t('ui.stepOf', { current: session.index + 1, total: count })}</p>
        <h2 id={titleId} className="text-base font-semibold text-foreground">{title}</h2>
        <p id={bodyId} className="text-sm text-foreground-secondary">{body}</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 text-xs">
          <button type="button" onClick={() => close('dismissed')} className="inline-flex min-h-[24px] min-w-[24px] items-center rounded text-foreground-muted underline-offset-2 hover:text-foreground hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
            {t('ui.skip')}
          </button>
          <button type="button" onClick={dontShow} className="inline-flex min-h-[24px] min-w-[24px] items-center rounded text-foreground-muted underline-offset-2 hover:text-foreground hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
            {t('ui.dontShow')}
          </button>
        </div>
        <div className="flex items-center gap-2">
          {session.index > 0 && (
            <FormButton type="button" variant="secondary" onClick={() => go(-1)}>
              {t('ui.back')}
            </FormButton>
          )}
          <FormButton type="button" data-tour-primary="" onClick={next}>
            {last ? t('ui.done') : t('ui.next')}
          </FormButton>
        </div>
      </div>
    </div>
  )

  return (
    <>
      <div className="sr-only" aria-live="polite" role="status">
        {t('ui.stepOf', { current: session.index + 1, total: count })}: {title}
      </div>
      {/* Blocks the page behind the tour; clicks on it do nothing. */}
      <div className={`fixed inset-0 z-[9990] ${anchored ? '' : 'bg-black/50'}`} aria-hidden="true" />
      {anchored && box && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-[9991] rounded-lg ring-2 ring-accent-500 transition-[top,left,width,height] duration-200 motion-reduce:transition-none"
          style={{ top: box.top, left: box.left, width: box.width, height: box.height, boxShadow: '0 0 0 9999px rgba(0,0,0,0.55)' }}
        />
      )}
      {phone || !anchored ? (
        <div className={`pointer-events-none fixed inset-x-0 z-[9995] flex px-2 ${phone ? 'bottom-0 px-0' : 'inset-y-0 items-center justify-center'}`}>{card}</div>
      ) : (
        <Popover open anchor={anchor} placement={step.placement && step.placement !== 'auto' ? step.placement : 'bottom'} offset={14} zIndex={9995} style={{ pointerEvents: 'auto' }}>
          {card}
        </Popover>
      )}
    </>
  )
}

// The popover follows the live element, so it tracks scrolling; the measured box is the fallback.
function liveBox(name: string | undefined, fallback: Box) {
  const el = name ? findTarget(name) : null
  if (!el) return fallback
  const r = el.getBoundingClientRect()
  return { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 }
}

'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { motion, useInView, useReducedMotion } from 'motion/react'
import { useTranslations } from 'next-intl'
import clsx from 'clsx'
import { Check, Pause, Play } from 'lucide-react'
import { CountUp } from '@controller/app/(ecom)/ecom/_ui/motion'
import { AppDemoShell, TONE, useSampleDate, type DemoStep } from './kit'

// Self-playing demos: each step runs a few "beats", holds, then moves on, only while on screen.
// Under reduced motion every step shows its finished state and nothing advances.

export const EASE = [0.2, 0.7, 0.2, 1] as const
export const CARD = 'min-w-0 rounded-2xl bg-surface-elevated px-3 py-2.5'
// a cut-off label keeps its full text on hover
const tip = (x: ReactNode) => (typeof x === 'string' ? x : undefined)
const BEAT = 650
const HOLD = 2400

/** `beats[i]` is how many beats step i has; no view may wait for a higher one, or reduced motion never shows it. */
export function useFilm(steps: DemoStep[], beats: number[]) {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { amount: 0.25 })
  const still = !!useReducedMotion()
  const [at, setAt] = useState({ idx: 0, beat: 0 })
  const [auto, setAuto] = useState(true)
  const last = beats[at.idx] ?? 0
  const count = steps.length

  useEffect(() => {
    if (still || !inView) return
    const more = at.beat < last
    if (!more && !auto) return
    const timer = window.setTimeout(
      () => setAt(a => (more ? { ...a, beat: a.beat + 1 } : { idx: (a.idx + 1) % count, beat: 0 })),
      more ? BEAT : HOLD
    )
    return () => window.clearTimeout(timer)
  }, [at, last, auto, inView, still, count])

  return {
    ref,
    steps,
    step: steps[at.idx].id,
    beat: still ? last : at.beat,
    still,
    live: inView && !still,
    auto,
    progress: (at.idx + at.beat / (last + 1)) / count,
    // a click on the stepper hands control to the reader
    go: (id: string) => {
      setAuto(false)
      setAt({ idx: Math.max(0, steps.findIndex(s => s.id === id)), beat: 0 })
    },
    finish: () => setAt(a => ({ ...a, beat: beats[a.idx] ?? 0 })),
    toggle: () => {
      if (!auto && at.beat >= last) setAt({ idx: (at.idx + 1) % count, beat: 0 })
      setAuto(!auto)
    },
  }
}

/** Pause or play, and how far the walkthrough is: the same under every demo. */
export function PlayBar({ running, label, onToggle, progress }: { running: boolean; label: string; onToggle: () => void; progress: number }) {
  return (
    <div className="mt-3 flex min-w-0 items-center gap-3">
      <button type="button" onClick={onToggle} className="inline-flex min-h-11 max-md:min-h-control min-w-0 items-center gap-2 rounded-full bg-surface-elevated px-4 text-sm font-semibold text-foreground">
        {running ? <Pause aria-hidden className="h-4 w-4 shrink-0 ecom-accent-text" /> : <Play aria-hidden className="h-4 w-4 shrink-0 ecom-accent-text" />}
        <span className="truncate" title={label}>{label}</span>
      </button>
      <div aria-hidden className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-elevated">
        <motion.div
          className="h-full rounded-full"
          style={{ background: 'var(--org-coral)' }}
          initial={false}
          animate={{ width: `${progress * 100}%` }}
          transition={{ duration: BEAT / 1000, ease: 'linear' }}
        />
      </div>
    </div>
  )
}

export function Film({ film, caption, children }: { film: ReturnType<typeof useFilm>; caption: string; children: ReactNode }) {
  const t = useTranslations('controller.ecom')
  return (
    <div ref={film.ref} className="w-full min-w-0">
      <AppDemoShell steps={film.steps} step={film.step} onStep={film.go} caption={caption}>
        {/* one fixed height on phones too, so the page never jumps while the film plays */}
        <div className="flex h-[23rem] min-w-0 flex-col gap-3 overflow-hidden text-foreground sm:h-full">{children}</div>
      </AppDemoShell>
      {!film.still && (
        <PlayBar running={film.auto} label={film.auto ? t('apps.demos.motionB.pause') : t('apps.demos.motionB.play')} onToggle={film.toggle} progress={film.progress} />
      )}
    </div>
  )
}

/** Holds its space and arrives when `show` turns true. */
export function Rise({ show = true, x = 0, y = 12, delay = 0, className, children }: { show?: boolean; x?: number; y?: number; delay?: number; className?: string; children: ReactNode }) {
  const reduce = useReducedMotion()
  const hidden = { opacity: 0, x, y }
  return (
    <motion.div className={className} initial={reduce ? false : hidden} animate={show ? { opacity: 1, x: 0, y: 0 } : hidden} transition={{ duration: 0.45, delay, ease: EASE }}>
      {children}
    </motion.div>
  )
}

/** Counts from zero to `value` once `on`. */
export function Num({ on, value, format = 'inr', decimals = 0 }: { on: boolean; value: number; format?: 'inr' | 'number' | 'percent'; decimals?: number }) {
  return <CountUp value={on ? value : 0} format={format} decimals={decimals} duration={0.9} />
}

export function Mini({ label, value, accent }: { label: ReactNode; value: ReactNode; accent?: boolean }) {
  return (
    <div className="min-w-0 rounded-2xl org-mist px-3 py-2">
      <div className="truncate text-[11px] text-foreground-muted" title={tip(label)}>{label}</div>
      <div className={clsx('truncate font-display text-lg font-black tabular-nums sm:text-xl', accent ? 'ecom-accent-text' : 'text-foreground')}>{value}</div>
    </div>
  )
}

export function Row({ label, value, strong }: { label: ReactNode; value: ReactNode; strong?: boolean }) {
  return (
    <div className={clsx('flex items-baseline justify-between gap-3 text-sm', strong && 'border-t border-border-default pt-1.5 font-bold')}>
      <span className={clsx('min-w-0 break-words', !strong && 'text-foreground-secondary')}>{label}</span>
      <span className="shrink-0 tabular-nums">{value}</span>
    </div>
  )
}

export function Meter({ label, value, pct, on, delay = 0, gold }: { label: ReactNode; value: ReactNode; pct: number; on: boolean; delay?: number; gold?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
        <span className="min-w-0 truncate" title={tip(label)}>{label}</span>
        <span className="shrink-0 tabular-nums text-foreground-secondary">{value}</span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full org-mist">
        <motion.div
          className="h-full rounded-full"
          style={{ background: gold ? 'var(--org-coral)' : 'var(--org-accent)' }}
          initial={reduce ? false : { width: '0%' }}
          animate={{ width: on ? `${pct}%` : '0%' }}
          transition={{ duration: 0.8, delay, ease: EASE }}
        />
      </div>
    </div>
  )
}

const LINE = { accent: 'var(--org-accent)', amber: 'var(--org-coral)' }

/** Lines that draw themselves left to right; the first gets a soft wash. Same height at any width. */
export function LineChart({ series, on, labels }: { series: { values: number[]; tone: keyof typeof LINE }[]; on: boolean; labels?: string[] }) {
  const reduce = useReducedMotion()
  const W = 320
  const H = 110
  const PAD = 6
  const max = Math.max(...series.flatMap(s => s.values)) * 1.08
  const at = (v: number, i: number, n: number) => [PAD + (i * (W - PAD * 2)) / (n - 1), H - PAD - (v / max) * (H - PAD * 2)]
  const path = (values: number[]) => values.map((v, i) => `${i ? 'L' : 'M'}${at(v, i, values.length).map(p => p.toFixed(1)).join(' ')}`).join(' ')
  const hidden = { clipPath: 'inset(0% 100% 0% 0%)' }
  return (
    <div className="min-w-0 shrink-0">
      <motion.div
        aria-hidden
        className="relative h-24 sm:h-40"
        initial={reduce ? false : hidden}
        animate={on ? { clipPath: 'inset(0% 0% 0% 0%)' } : hidden}
        transition={{ duration: 1.3, ease: EASE }}
      >
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-full w-full">
          {[0.25, 0.5, 0.75].map(f => <line key={f} x1={PAD} x2={W - PAD} y1={H * f} y2={H * f} stroke="var(--color-border)" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
          <path d={`${path(series[0].values)} L${W - PAD} ${H - PAD} L${PAD} ${H - PAD} Z`} fill="var(--org-accent)" opacity={0.1} />
          {series.map(s => (
            <path key={s.tone} d={path(s.values)} fill="none" stroke={LINE[s.tone]} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        {/* the end dots are HTML, so the stretched drawing can't squash them */}
        {series.map(s => {
          const [x, y] = at(s.values[s.values.length - 1], s.values.length - 1, s.values.length)
          return <span key={s.tone} className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%`, background: LINE[s.tone] }} />
        })}
      </motion.div>
      {labels && (
        <div aria-hidden className="mt-1 flex justify-between text-[10px] text-foreground-muted">
          {labels.map((l, i) => <span key={i}>{l}</span>)}
        </div>
      )}
    </div>
  )
}

export function Legend({ items }: { items: { label: string; tone: keyof typeof LINE }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground-secondary">
      {items.map(i => (
        <span key={i.tone} className="inline-flex min-w-0 max-w-full items-center gap-1.5">
          <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: LINE[i.tone] }} />
          <span className="min-w-0 break-words">{i.label}</span>
        </span>
      ))}
    </div>
  )
}

export function SplitBar({ on, parts }: { on: boolean; parts: { pct: number; tone: keyof typeof LINE }[] }) {
  const reduce = useReducedMotion()
  return (
    <div aria-hidden className="flex h-3 shrink-0 gap-0.5 overflow-hidden rounded-full org-mist">
      {parts.map(p => (
        <motion.div key={p.tone} style={{ background: LINE[p.tone] }} initial={reduce ? false : { width: '0%' }} animate={{ width: on ? `${p.pct}%` : '0%' }} transition={{ duration: 0.8, ease: EASE }} />
      ))}
    </div>
  )
}

/** Monday to Sunday of a sample week. */
export function Week({ day }: { day: (index: number) => { className: string; below?: ReactNode } }) {
  const sampleDate = useSampleDate()
  return (
    <div className="grid shrink-0 grid-cols-7 gap-1">
      {Array.from({ length: 7 }, (_, i) => {
        const { className, below } = day(i)
        return (
          <div key={i} className={clsx('flex min-h-20 min-w-0 flex-col items-center gap-1.5 rounded-xl py-2 text-[11px] font-semibold', className)}>
            <span>{sampleDate(10, 7 + i, { weekday: 'narrow' })}</span>
            {below}
          </div>
        )
      })}
    </div>
  )
}

/** A button the film presses by itself; a reader's click jumps to the same result. */
export function Press({ pressed, done, label, doneLabel, onClick }: { pressed: boolean; done: boolean; label: ReactNode; doneLabel: ReactNode; onClick: () => void }) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      animate={{ scale: pressed && !done ? 0.95 : 1 }}
      transition={{ duration: 0.2 }}
      className={clsx(
        // w-fit, not self-start: it must not stretch in a column nor leave the centre line in a row
        'inline-flex min-h-control w-fit min-w-0 max-w-full items-center justify-center gap-2 rounded-full px-5 py-2 text-sm font-semibold md:min-h-0',
        done ? 'org-mint org-mint-text' : 'ecom-accent-bg text-white'
      )}
    >
      {done && <Check aria-hidden className="h-4 w-4 shrink-0" />}
      <span className="truncate" title={tip(done ? doneLabel : label)}>{done ? doneLabel : label}</span>
    </motion.button>
  )
}

export function TickRow({ state, children }: { state: 'todo' | 'busy' | 'done'; children: ReactNode }) {
  return (
    <div className={clsx(CARD, 'flex items-center gap-3 text-xs sm:text-sm')}>
      <span className={clsx('grid h-7 w-7 shrink-0 place-items-center rounded-full', state === 'done' ? 'org-mint org-mint-text' : state === 'busy' ? 'org-blush' : 'org-mist')}>
        {state === 'done' ? <Check aria-hidden className="h-4 w-4" /> : state === 'busy' ? <span aria-hidden className="ecom-live-dot" /> : null}
      </span>
      <span className={clsx('min-w-0 break-words', state === 'todo' && 'text-foreground-muted')}>{children}</span>
    </div>
  )
}

export function Seal({ show, label }: { show: boolean; label: string }) {
  const reduce = useReducedMotion()
  const away = { opacity: 0, scale: 1.7, rotate: -12 }
  return (
    <motion.div
      className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full border-4 border-double text-center ecom-accent-border ecom-accent-text sm:h-24 sm:w-24"
      initial={reduce ? false : away}
      animate={show ? { opacity: 1, scale: 1, rotate: -12 } : away}
      transition={{ duration: 0.4, ease: EASE }}
    >
      <span className="min-w-0 break-words px-1 text-[10px] font-black leading-tight sm:text-xs">{label}</span>
    </motion.div>
  )
}

/** The kit's tag, cut to one line when its label is long. `side`: it sits beside text that needs room too. */
export function Chip({ tone = 'neutral', side, children }: { tone?: keyof typeof TONE; side?: boolean; children: string }) {
  return (
    <span className={clsx('inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold', side ? 'max-w-[45%] shrink-0' : 'min-w-0 max-w-full', TONE[tone])}>
      <span className="truncate" title={children}>{children}</span>
    </span>
  )
}

/** Types a line out, keeping the whole line's space so nothing jumps. `chars` is for emails and codes. */
export function Typed({ text, on, chars }: { text: string; on: boolean; chars?: boolean }) {
  const reduce = useReducedMotion()
  const parts = chars ? Array.from(text) : text.split(/(\s+)/)
  const total = parts.length
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!on) {
      setN(0)
      return
    }
    if (n >= total) return
    const timer = window.setTimeout(() => setN(n + (chars ? 1 : 2)), chars ? 35 : 90)
    return () => window.clearTimeout(timer)
  }, [on, n, total, chars])
  const shown = reduce ? total : on ? n : 0
  return (
    <>
      {parts.slice(0, shown).join('')}
      <span className="opacity-0">{parts.slice(shown).join('')}</span>
    </>
  )
}

const FACES = ['org-accent-bg', 'org-amber-soft text-foreground', 'org-blush org-accent-text', 'org-mint org-mint-text']

export function Avatar({ name, tone = 0 }: { name: string; tone?: number }) {
  const initials = name.split(' ').map(w => Array.from(w)[0]).slice(0, 2).join('')
  return <span aria-hidden className={clsx('grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-bold', FACES[tone % FACES.length])}>{initials}</span>
}

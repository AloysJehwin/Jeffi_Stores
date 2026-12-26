'use client'

import { Children, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { AnimatePresence, motion, useInView, useReducedMotion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { Check, Pause, Play, Sparkles, Star } from 'lucide-react'
import clsx from 'clsx'
import { CountUp } from '@controller/app/(ecom)/ecom/_ui/motion'
import { AppDemoShell, type DemoStep } from './kit'

// Film kit for the catalogue, sales and fulfilment demos: each stepper step is a scene that plays its beats, holds, then
// hands over to the next. It waits while off-screen; under reduced motion every scene is shown finished.

export const EASE = [0.2, 0.7, 0.2, 1] as const
const BEAT_MS = 600
const HOLD_MS = 2200
const plain = (node: ReactNode) => Children.toArray(node).filter(c => typeof c === 'string' || typeof c === 'number').join('')

export function Film({ steps, beats, caption, children }: {
  steps: DemoStep[]
  beats: number[]
  caption: string | ((step: string) => string)
  children: (step: string, beat: number) => ReactNode
}) {
  const t = useTranslations('controller.ecom')
  const reduce = !!useReducedMotion()
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { amount: 0.3 })
  const [pos, setPos] = useState(() => ({ at: reduce ? steps.length - 1 : 0, beat: 0 }))
  const [mode, setMode] = useState<'loop' | 'scene' | 'paused'>('loop')

  const count = steps.length
  const step = steps[pos.at].id
  const max = beats[pos.at]
  const beat = reduce ? max : pos.beat
  const ended = beat >= max
  const running = !reduce && mode !== 'paused' && !(mode === 'scene' && ended)

  useEffect(() => {
    if (!running || !inView) return
    const id = setTimeout(
      () => setPos(p => (ended ? { at: (p.at + 1) % count, beat: 0 } : { at: p.at, beat: p.beat + 1 })),
      ended ? HOLD_MS : BEAT_MS,
    )
    return () => clearTimeout(id)
  }, [running, inView, ended, pos, count])

  // A step picked by hand plays once and stays.
  const pick = (id: string) => {
    setPos({ at: Math.max(0, steps.findIndex(s => s.id === id)), beat: 0 })
    setMode('scene')
  }
  const toggle = () => {
    setMode(running ? 'paused' : 'loop')
    if (!running && ended) setPos(p => ({ at: (p.at + 1) % count, beat: 0 }))
  }

  return (
    <div ref={ref} className="w-full min-w-0">
      <AppDemoShell steps={steps} step={step} onStep={pick} caption={typeof caption === 'function' ? caption(step) : caption}>
        <div className="relative h-[400px] min-w-0 overflow-hidden sm:h-full">{children(step, beat)}</div>
      </AppDemoShell>
      {!reduce && (
        <div className="mt-1 flex items-center justify-center gap-3">
          <button type="button" onClick={toggle} className="inline-flex min-h-11 max-md:min-h-control min-w-0 max-w-full items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-foreground-secondary">
            {running ? <Pause className="h-3.5 w-3.5 shrink-0" aria-hidden /> : <Play className="h-3.5 w-3.5 shrink-0" aria-hidden />}
            <span className="truncate" title={running ? t('apps.demos.motionA.pause') : t('apps.demos.motionA.play')}>
              {running ? t('apps.demos.motionA.pause') : t('apps.demos.motionA.play')}
            </span>
          </button>
          <span aria-hidden className="h-1 w-24 shrink-0 overflow-hidden rounded-full org-sand">
            <span className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${(beat / max) * 100}%`, background: 'var(--org-gold)' }} />
          </span>
        </div>
      )}
    </div>
  )
}

// ── movement ──
/** Holds its place from the start and arrives when its beat does. */
export function Show({ when, children, className, x = 0, y = 12, delay = 0 }: { when: boolean; children: ReactNode; className?: string; x?: number; y?: number; delay?: number }) {
  const reduce = useReducedMotion()
  const away = { opacity: 0, x, y }
  return (
    <motion.div
      className={clsx('min-w-0', !className?.includes('max-w-') && 'max-w-full', className)}
      initial={reduce ? false : away}
      animate={when ? { opacity: 1, x: 0, y: 0 } : away}
      transition={reduce ? { duration: 0 } : { duration: 0.45, delay, ease: EASE }}
      aria-hidden={when ? undefined : true}
    >
      {children}
    </motion.div>
  )
}

export function Stamp({ when, children, className, tilt = -6 }: { when: boolean; children: ReactNode; className?: string; tilt?: number }) {
  const reduce = useReducedMotion()
  const away = { opacity: 0, scale: 1.7, rotate: tilt * 2 }
  return (
    <motion.span
      className={clsx('inline-block max-w-full', className)}
      initial={reduce ? false : away}
      animate={when ? { opacity: 1, scale: 1, rotate: tilt } : away}
      transition={{ duration: reduce ? 0 : 0.35, ease: EASE }}
      aria-hidden={when ? undefined : true}
    >
      {children}
    </motion.span>
  )
}

type Segmenter = { segment(text: string): Iterable<{ segment: string }> }

// Whole letters, so Indic vowel signs are never typed apart from their consonant.
function letters(text: string) {
  const Seg = (Intl as unknown as { Segmenter?: new () => Segmenter }).Segmenter
  return Seg ? Array.from(new Seg().segment(text), s => s.segment) : Array.from(text)
}

export function Typed({ text, run, ms = 24 }: { text: string; run: boolean; ms?: number }) {
  const reduce = useReducedMotion()
  const all = useMemo(() => letters(text), [text])
  const [n, setN] = useState(reduce ? all.length : 0)
  useEffect(() => {
    setN(reduce ? all.length : 0)
    if (reduce || !run) return
    let i = 0
    const id = setInterval(() => {
      i += 1
      setN(i)
      if (i >= all.length) clearInterval(id)
    }, ms)
    return () => clearInterval(id)
  }, [run, all, ms, reduce])
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {all.slice(0, n).join('')}
        <span className="opacity-0">{all.slice(n).join('')}</span>
      </span>
    </>
  )
}

/** A line that draws itself to `to` (0–1). */
export function Thread({ to, axis = 'x', color = 'var(--org-burgundy)', delay = 0, className }: { to: number; axis?: 'x' | 'y'; color?: string; delay?: number; className?: string }) {
  const reduce = useReducedMotion()
  const scale = (v: number) => (axis === 'x' ? { scaleX: v } : { scaleY: v })
  return (
    <motion.span
      aria-hidden
      className={clsx('block', axis === 'x' ? 'origin-left rtl:origin-right' : 'origin-top', className)}
      style={{ background: color }}
      initial={reduce ? false : scale(0)}
      animate={scale(to)}
      transition={{ duration: reduce ? 0 : 0.45, delay: reduce ? 0 : delay, ease: EASE }}
    />
  )
}

export function Bar({ pct, color = 'var(--org-burgundy)', className }: { pct: number; color?: string; className?: string }) {
  const reduce = useReducedMotion()
  return (
    <span className={clsx('block h-2 overflow-hidden rounded-full org-sand', className)}>
      <motion.span
        className="block h-full rounded-full"
        style={{ background: color }}
        initial={reduce ? false : { width: '0%' }}
        animate={{ width: `${pct}%` }}
        transition={{ duration: reduce ? 0 : 0.7, ease: EASE }}
      />
    </span>
  )
}

/** A row that breathes burgundy while it needs attention. */
export function Alarm({ on, children, className }: { on: boolean; children: ReactNode; className?: string }) {
  const reduce = useReducedMotion()
  return (
    <div className={clsx('relative rounded-2xl', className)}>
      {children}
      <motion.span
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-[inherit]"
        style={{ boxShadow: 'inset 0 0 0 2px var(--org-burgundy), inset 0 0 22px color-mix(in srgb, var(--org-burgundy) 22%, transparent)' }}
        initial={false}
        animate={{ opacity: !on ? 0 : reduce ? 1 : [0.25, 1, 0.25] }}
        transition={on && !reduce ? { duration: 1.4, repeat: Infinity } : { duration: 0.2 }}
      />
    </div>
  )
}

export function Laser({ on }: { on: boolean }) {
  const reduce = useReducedMotion()
  if (reduce || !on) return null
  return (
    <motion.span
      aria-hidden
      className="pointer-events-none absolute inset-x-2 z-10 h-0.5 rounded-full"
      style={{ background: 'var(--org-burgundy-bright)', boxShadow: '0 0 12px 2px color-mix(in srgb, var(--org-burgundy-bright) 50%, transparent)' }}
      initial={{ top: '8%' }}
      animate={{ top: ['8%', '90%', '8%'] }}
      transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
    />
  )
}

export function Sparkle({ when, className }: { when: boolean; className?: string }) {
  const reduce = useReducedMotion()
  const away = { opacity: 0, scale: 0.2 }
  return (
    <motion.span
      aria-hidden
      className={clsx('pointer-events-none inline-block shrink-0 org-gold-text', className)}
      initial={reduce ? false : away}
      animate={when ? { opacity: 1, scale: reduce ? 1 : [0.2, 1.35, 1] } : away}
      transition={{ duration: reduce ? 0 : 0.55, ease: EASE }}
    >
      <Sparkles className="h-full w-full" />
    </motion.span>
  )
}

// ── pieces ──
const CHIP = {
  ok: 'org-sage org-sage-text',
  warn: 'org-gold-soft org-brown',
  bad: 'org-burgundy-bg',
  rose: 'org-rose org-burgundy-text',
  neutral: 'org-sand text-foreground-secondary',
} as const
export type Tone = keyof typeof CHIP

export function Chip({ tone = 'neutral', icon: Icon, children }: { tone?: Tone; icon?: ComponentType<{ className?: string }>; children: ReactNode }) {
  return (
    <span className={clsx('inline-flex min-w-0 max-w-full items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold sm:text-xs', CHIP[tone])}>
      {Icon && <Icon className="h-3 w-3 shrink-0" />}
      <span className="truncate" title={plain(children)}>{children}</span>
    </span>
  )
}

/** A chip that flips over to its new label. */
export function Status({ tone, label }: { tone: Tone; label: string }) {
  const reduce = useReducedMotion()
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span key={label} className="inline-flex min-w-0 max-w-full" initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: reduce ? 0 : 0.18 }}>
        <Chip tone={tone}>{label}</Chip>
      </motion.span>
    </AnimatePresence>
  )
}

/** A button the film presses by itself: it dips on every `tick`, then reads as done. */
export function Press({ label, done, doneLabel, tick = 0, icon: Icon, round }: { label: string; done?: boolean; doneLabel?: string; tick?: number; icon?: ComponentType<{ className?: string }>; round?: boolean }) {
  const reduce = useReducedMotion()
  const key = done ? 'done' : tick
  const text = done ? (doneLabel ?? label) : label
  return (
    <motion.span
      key={key}
      initial={reduce || key === 0 ? false : { scale: 0.9 }}
      animate={{ scale: 1 }}
      transition={{ duration: 0.3, ease: EASE }}
      className={clsx('inline-flex items-center justify-center gap-1.5 rounded-full font-semibold', round ? 'h-10 w-10 shrink-0 text-lg' : 'min-w-0 max-w-full px-4 py-2 text-xs sm:text-sm', done ? 'org-sage org-sage-text' : 'ecom-accent-bg text-white')}
    >
      {done ? <Check className="h-3.5 w-3.5 shrink-0" /> : Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}
      <span className="truncate" title={text}>{text}</span>
    </motion.span>
  )
}

export function Tick({ on = true }: { on?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <motion.span
      key={String(on)}
      className={clsx('relative grid h-6 w-6 shrink-0 place-items-center rounded-full', on ? 'org-burgundy-bg' : 'org-sand')}
      initial={reduce || !on ? false : { scale: 0.4 }}
      animate={{ scale: 1 }}
      transition={{ duration: 0.3, ease: EASE }}
    >
      {on && <Check className="h-3.5 w-3.5" />}
    </motion.span>
  )
}

export function Head({ title, right }: { title: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h3 className="min-w-0 break-words font-display text-base font-black leading-tight text-foreground sm:text-lg">{title}</h3>
      {right}
    </div>
  )
}

export function Row({ lead, title, sub, right }: { lead?: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-2xl bg-surface-elevated px-3 py-2">
      {lead}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-foreground" title={plain(title) || undefined}>{title}</span>
        {sub && <span className="block truncate text-xs text-foreground-muted" title={plain(sub) || undefined}>{sub}</span>}
      </span>
      {right && <span className="flex max-w-[45%] shrink-0 flex-col items-end gap-1">{right}</span>}
    </div>
  )
}

export function Cell({ label, hint, wrap, children }: { label: string; hint?: string; wrap?: boolean; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl bg-surface-elevated px-3 py-2">
      <span className="flex justify-between gap-2 text-[11px] font-medium text-foreground-muted">
        <span className="min-w-0 truncate" title={label}>{label}</span>
        {hint && <span className="max-w-[50%] shrink-0 truncate" title={hint}>{hint}</span>}
      </span>
      <span className={clsx('block min-w-0 text-sm font-semibold text-foreground', wrap ? 'break-words leading-snug' : 'truncate')} title={wrap ? undefined : plain(children) || undefined}>{children}</span>
    </div>
  )
}

export function Figure({ label, value, format, accent, className }: { label: string; value: number; format?: 'inr' | 'number'; accent?: boolean; className?: string }) {
  return (
    <div className={clsx('min-w-0 rounded-2xl org-sand p-2.5 sm:p-4', className)}>
      <span className="block break-words text-[10px] font-medium uppercase leading-tight tracking-wide text-foreground-muted sm:text-[11px]">{label}</span>
      <CountUp value={value} format={format} className={clsx('mt-1 block font-display text-base font-black sm:text-xl xl:text-2xl', accent ? 'ecom-accent-text' : 'text-foreground')} />
    </div>
  )
}

export function Stars({ n, className = 'h-4 w-4' }: { n: number; className?: string }) {
  const reduce = useReducedMotion()
  return (
    <span className="inline-flex shrink-0 gap-0.5" role="img" aria-label={`${n}/5`}>
      {[1, 2, 3, 4, 5].map(i => (
        <motion.span key={i} className="inline-flex" initial={false} animate={{ scale: i <= n && !reduce ? [0.6, 1.3, 1] : 1 }} transition={{ duration: 0.4 }}>
          <Star className={className} style={{ color: i <= n ? 'var(--org-gold-deep)' : 'var(--org-sand-deep)', fill: i <= n ? 'var(--org-gold)' : 'transparent' }} />
        </motion.span>
      ))}
    </span>
  )
}

export function Timeline({ items, done }: { items: { label: string; meta?: string }[]; done: number }) {
  return (
    <ol>
      {items.map((it, i) => (
        <li key={it.label} className="relative flex gap-3 pb-2.5 last:pb-0">
          {i < items.length - 1 && (
            <span aria-hidden className="absolute bottom-0 start-[11px] top-6 w-0.5 overflow-hidden org-sand">
              <Thread axis="y" to={i < done - 1 ? 1 : 0} className="h-full w-full" />
            </span>
          )}
          <Tick on={i < done} />
          <span className={clsx('min-w-0 flex-1', i >= done && 'opacity-50')}>
            <span className="block break-words text-sm font-semibold leading-6 text-foreground">{it.label}</span>
            {it.meta && <span className="block truncate text-xs leading-4 text-foreground-muted">{it.meta}</span>}
          </span>
        </li>
      ))}
    </ol>
  )
}

const BARS = [2, 1, 1, 3, 1, 2, 2, 1, 3, 1, 1, 2, 1, 4, 1, 1, 2, 3, 1, 1, 2, 1, 3, 2, 1, 1, 2, 1, 3, 1]

export function Barcode({ className, unit = 2, color = 'var(--color-foreground)' }: { className?: string; unit?: number; color?: string }) {
  return (
    <span aria-hidden className={clsx('flex items-stretch justify-center overflow-hidden', className)} style={{ gap: unit }}>
      {BARS.map((w, i) => <span key={i} className="shrink-0" style={{ width: w * unit, background: color }} />)}
    </span>
  )
}

/** Paper feeding out of a printer slot, one line per beat. */
export function Printout({ lines, shown }: { lines: ReactNode[]; shown: number }) {
  const reduce = useReducedMotion()
  const left = 100 - Math.min(1, shown / lines.length) * 100
  return (
    <div className="mx-auto flex w-full max-w-72 flex-col items-center">
      <span aria-hidden className="relative z-10 h-3 w-full rounded-full" style={{ background: 'var(--org-band)' }} />
      <motion.div
        className="-mt-1.5 w-[90%] space-y-1.5 break-words rounded-b-xl bg-surface-elevated px-4 py-4 font-mono text-[11px] text-foreground"
        initial={reduce ? false : { clipPath: 'inset(0% 0% 100% 0%)' }}
        animate={{ clipPath: `inset(0% 0% ${left}% 0%)` }}
        transition={{ duration: reduce ? 0 : 0.5, ease: 'linear' }}
      >
        {lines.map((line, i) => <div key={i} className={i < shown ? undefined : 'opacity-0'}>{line}</div>)}
      </motion.div>
    </div>
  )
}

// ── sample goods ──
export type ItemKey = 'headphones' | 'monitors' | 'earbuds' | 'lamp' | 'mugSet' | 'throw' | 'tray' | 'napkins' | 'rug' | 'plate'
export type CatKey = 'electronics' | 'audio' | 'lighting' | 'textiles' | 'headphones' | 'speakers' | 'earbuds'

export function useSample() {
  const t = useTranslations('controller.ecom')
  return {
    item: (key: ItemKey) => t(`apps.demos.motionA.items.${key}`),
    cat: (key: CatKey) => t(`apps.demos.motionA.cats.${key}`),
  }
}

const INK = 'var(--color-foreground)'
const WINE = 'var(--org-burgundy)'
const GOLD = 'var(--org-gold)'
const BLUSH = 'var(--org-rose-deep)'
const PAPER = 'var(--color-surface-elevated)'

const ART: Record<ItemKey | 'parcel', ReactNode> = {
  headphones: <><path d="M10 28v-4a14 14 0 0 1 28 0v4" fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" /><rect x="7" y="26" width="9" height="14" rx="4" fill={WINE} /><rect x="32" y="26" width="9" height="14" rx="4" fill={WINE} /></>,
  monitors: <><rect x="8" y="9" width="14" height="30" rx="3" fill={WINE} /><rect x="26" y="9" width="14" height="30" rx="3" fill={WINE} /><circle cx="15" cy="30" r="4.5" fill={GOLD} /><circle cx="33" cy="30" r="4.5" fill={GOLD} /><circle cx="15" cy="17" r="2.5" fill={PAPER} /><circle cx="33" cy="17" r="2.5" fill={PAPER} /></>,
  earbuds: <><circle cx="15" cy="17" r="7" fill={WINE} /><rect x="17" y="19" width="5" height="20" rx="2.5" fill={WINE} /><circle cx="33" cy="17" r="7" fill={WINE} /><rect x="26" y="19" width="5" height="20" rx="2.5" fill={WINE} /><circle cx="15" cy="17" r="2.5" fill={GOLD} /><circle cx="33" cy="17" r="2.5" fill={GOLD} /></>,
  lamp: <><path d="M17 9h14l7 17H10z" fill={GOLD} /><path d="M24 26v12" stroke={INK} strokeWidth="3" /><path d="M15 40h18" stroke={WINE} strokeWidth="4" strokeLinecap="round" /></>,
  mugSet: <><path d="M11 14h22v18a7 7 0 0 1-7 7h-8a7 7 0 0 1-7-7z" fill={WINE} /><path d="M33 20h2a5.5 5.5 0 0 1 0 11h-2" fill="none" stroke={WINE} strokeWidth="3" /><path d="M11 23h22" stroke={GOLD} strokeWidth="2.5" /></>,
  throw: <><rect x="8" y="11" width="32" height="24" rx="4" fill={BLUSH} /><path d="M8 19h32M8 26h32" stroke={WINE} strokeWidth="2.5" /><path d="M12 35v5M18 35v5M24 35v5M30 35v5M36 35v5" stroke={WINE} strokeWidth="2" strokeLinecap="round" /></>,
  tray: <><path d="M6 19h36l-4 16H10z" fill={GOLD} /><path d="M6 19h36" stroke={WINE} strokeWidth="4" strokeLinecap="round" /><path d="M18 25h12" stroke={PAPER} strokeWidth="3" strokeLinecap="round" /></>,
  napkins: <><rect x="9" y="19" width="30" height="19" rx="3" fill={BLUSH} /><rect x="12" y="13" width="30" height="19" rx="3" fill={WINE} /><path d="M16 18h22" stroke={GOLD} strokeWidth="2" /></>,
  rug: <><rect x="9" y="12" width="30" height="24" rx="2" fill={GOLD} /><rect x="15" y="18" width="18" height="12" fill={WINE} /><path d="M5 15h4M5 21h4M5 27h4M5 33h4M39 15h4M39 21h4M39 27h4M39 33h4" stroke={INK} strokeWidth="2" strokeLinecap="round" /></>,
  plate: <><circle cx="24" cy="24" r="17" fill={BLUSH} /><circle cx="24" cy="24" r="10" fill={PAPER} /><circle cx="24" cy="24" r="17" fill="none" stroke={WINE} strokeWidth="2.5" /></>,
  parcel: <><rect x="7" y="13" width="34" height="27" rx="4" fill={GOLD} /><path d="M7 22h34" stroke={WINE} strokeWidth="2" /><rect x="20" y="13" width="8" height="27" fill={WINE} /></>,
}

export function Art({ kind, className }: { kind: ItemKey | 'parcel'; className?: string }) {
  return <svg viewBox="0 0 48 48" className={className} aria-hidden>{ART[kind]}</svg>
}

export function Tile({ kind }: { kind: ItemKey | 'parcel' }) {
  return (
    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl org-rose">
      <Art kind={kind} className="h-8 w-8" />
    </span>
  )
}

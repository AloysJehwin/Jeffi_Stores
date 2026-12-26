import type { ReactNode } from 'react'
import { CountUp, Zari } from '../../_ui/motion'

const TINT = 'rgb(243 228 204 / 0.16)'
const RULE = 'rgb(201 162 78 / 0.3)'
export const heroFigure = 'font-display text-3xl font-black tabular-nums [overflow-wrap:anywhere] min-[400px]:text-4xl sm:text-5xl'

/** The money pages' one focal point: burgundy silk with a gold zari edge. */
export default function MoneyHero({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <section className={`org-band-burgundy relative isolate overflow-hidden rounded-[2rem] p-6 max-md:p-4 sm:p-8 ${className}`}>
      <Zari className="absolute inset-x-0 top-0 !h-0.5" />
      <span aria-hidden className="ecom-float-slow pointer-events-none absolute -end-12 -top-16 -z-10 h-48 w-48 rounded-full border-2" style={{ borderColor: RULE }} />
      <span aria-hidden className="ecom-float pointer-events-none absolute -bottom-20 end-20 -z-10 h-36 w-36 rounded-full" style={{ background: 'rgb(201 162 78 / 0.09)' }} />
      {children}
    </section>
  )
}

export function HeroLabel({ as: Tag = 'p', children }: { as?: 'p' | 'h2'; children: ReactNode }) {
  return <Tag className="text-xs font-bold uppercase tracking-[0.18em]" style={{ color: 'var(--org-gold)' }}>{children}</Tag>
}

/** Rupees that count to their value; paise always show unless `whole` and there are none. */
export function Money({ value, whole = false }: { value: number; whole?: boolean }) {
  const v = Math.abs(value)
  return <bdi>{value < 0 && '−'}<CountUp value={v} format="inr" decimals={whole && Math.round(v * 100) % 100 === 0 ? 0 : 2} /></bdi>
}

export function HeroStats({ children }: { children: ReactNode }) {
  return <dl className="mt-6 grid grid-cols-2 gap-4 border-t pt-4 sm:grid-cols-3" style={{ borderColor: RULE }}>{children}</dl>
}

export function HeroStat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="break-words text-[11px] font-semibold uppercase tracking-widest opacity-70">{label}</dt>
      <dd className="mt-1 font-display text-base font-black tabular-nums [overflow-wrap:anywhere] min-[400px]:text-lg sm:text-2xl">{children}</dd>
    </div>
  )
}

const bar = (className: string) => <span className={`block animate-pulse rounded-xl motion-reduce:animate-none ${className}`} style={{ background: TINT }} />

/** The hero before its figures: real labels, pulsing values. */
export function HeroLoading({ label, stats = [] }: { label: string; stats?: string[] }) {
  return (
    <MoneyHero>
      <HeroLabel>{label}</HeroLabel>
      {bar('mt-3 h-11 w-52 max-w-full')}
      {stats.length > 0 && (
        <HeroStats>
          {stats.map(s => <HeroStat key={s} label={s}>{bar('h-6 w-24 max-w-full')}</HeroStat>)}
        </HeroStats>
      )}
    </MoneyHero>
  )
}

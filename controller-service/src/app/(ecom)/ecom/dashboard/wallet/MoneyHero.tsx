import type { ReactNode } from 'react'
import { CountUp } from '../../_ui/motion'

const TINT = 'var(--color-border)'
const RULE = 'var(--color-border)'
export const heroFigure = 'font-display text-3xl font-black tabular-nums [overflow-wrap:anywhere] min-[400px]:text-4xl sm:text-6xl'

/** The money pages' one focal point: a pale card with the page's glow. */
export default function MoneyHero({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <section className={`org-glow relative isolate overflow-hidden rounded-2xl max-md:rounded-xl p-6 max-md:p-4 sm:p-8 ${className}`}>
      {children}
    </section>
  )
}

export function HeroLabel({ as: Tag = 'p', children }: { as?: 'p' | 'h2'; children: ReactNode }) {
  return <Tag className="text-base" style={{ color: 'var(--color-foreground-muted)' }}>{children}</Tag>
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
      <dt className="break-words text-sm text-foreground-muted">{label}</dt>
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

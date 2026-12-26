'use client'

import { useRef, useState, type ReactNode } from 'react'
import { motion, useInView, useReducedMotion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { Empty } from '@/components/admin/channels/ui'

// The admin Traffic charts with the same props, drawing themselves the first time they are seen. The part that watches
// the screen is its own component, so a chart that starts empty still draws when its numbers arrive.

const EASE = [0.2, 0.7, 0.2, 1] as const

/** True once on screen; at once under reduced motion. */
function useDrawn<E extends Element>() {
  const ref = useRef<E>(null)
  const seen = useInView(ref, { once: true })
  const reduce = useReducedMotion()
  return { ref, reduce, drawn: seen || !!reduce }
}

/** A track filled to `share` percent. */
export function Fill({ share, color, className = '' }: { share: number; color: string; className?: string }) {
  const { ref, reduce, drawn } = useDrawn<HTMLDivElement>()
  return (
    <div ref={ref} className={`overflow-hidden rounded-full bg-surface-secondary ${className}`}>
      <motion.div
        className="h-full rounded-full transition-[width] duration-500"
        style={{ width: `${share}%`, backgroundColor: color, originX: 0 }}
        initial={reduce ? false : { scaleX: 0 }}
        animate={{ scaleX: drawn ? 1 : 0 }}
        transition={{ duration: 0.8, ease: EASE }}
      />
    </div>
  )
}

export function GrowHBars({ rows, color = 'var(--chart-bar)', empty }: { rows: { key: string; label: ReactNode; title?: string; value: number; right?: ReactNode }[]; color?: string; empty?: string }) {
  if (!rows.length) return <Empty msg={empty} />
  const max = Math.max(1, ...rows.map(r => r.value))
  return (
    <div className="space-y-2">
      {rows.map(r => (
        <div key={r.key}>
          <div className="mb-0.5 flex items-center justify-between gap-2 text-xs">
            <span className="min-w-0 truncate font-medium text-foreground" title={r.title ?? (typeof r.label === 'string' ? r.label : undefined)}>{r.label}</span>
            <span className="max-w-[65%] shrink-0 truncate tabular-nums text-foreground-muted" title={typeof r.right === 'string' ? r.right : undefined}>{r.right ?? formatNumber(r.value)}</span>
          </div>
          <Fill share={Math.round((r.value / max) * 100)} color={color} className="h-1.5" />
        </div>
      ))}
    </div>
  )
}

type Series = { key: string; label: string; color: string }
type BarsProps = { rows: Record<string, any>[]; series: Series[]; label: (r: Record<string, any>) => string; height?: number; stacked?: boolean }

/** Grouped or stacked bars per bucket that grow from the baseline, with a hover tooltip. */
export function GrowBars(props: BarsProps) {
  const t = useTranslations('admin.marketing')
  const { rows, series } = props
  if (!rows.length || rows.every(r => series.every(s => !r[s.key]))) return <Empty msg={t('traffic.shared.noActivity')} />
  return <Bars {...props} />
}

function Bars({ rows, series, label, height = 160, stacked }: BarsProps) {
  const { ref, reduce, drawn } = useDrawn<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...rows.map(r => (stacked ? series.reduce((a, s) => a + (r[s.key] || 0), 0) : Math.max(...series.map(s => r[s.key] || 0)))))
  const every = Math.ceil(rows.length / 12)
  // A long range has no room between columns: the gaps alone would outgrow a phone.
  const dense = rows.length > 40
  const gap = dense ? 'gap-px' : 'gap-1'
  const grow = (i: number) => ({
    initial: reduce ? (false as const) : { scaleY: 0 },
    animate: { scaleY: drawn ? 1 : 0 },
    transition: { duration: 0.7, delay: reduce ? 0 : Math.min(i * 0.02, 0.6), ease: EASE },
  })
  return (
    <div dir="ltr" className="space-y-2">
      <div ref={ref} className={`flex items-end ${gap}`} style={{ height }}>
        {rows.map((r, i) => (
          <div key={i} className={`relative flex h-full min-w-0 flex-1 items-end justify-center ${dense ? '' : 'gap-0.5'}`} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            {hover === i && (
              <div className={`pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap ${i < rows.length / 3 ? 'start-0' : i >= (rows.length * 2) / 3 ? 'end-0' : 'left-1/2 -translate-x-1/2'} rounded-xl border border-border-default bg-surface-elevated px-2.5 py-1.5 text-[10px] text-foreground shadow-lg`}>
                <div className="font-semibold">{label(r)}</div>
                {series.map(s => (
                  <div key={s.key}>
                    {s.label}: {formatNumber(r[s.key] || 0)}
                  </div>
                ))}
              </div>
            )}
            {stacked ? (
              <motion.div className="flex h-full w-3/4 flex-col-reverse" style={{ originY: 1 }} {...grow(i)}>
                {series.map(s => (
                  <div key={s.key} style={{ height: `${((r[s.key] || 0) / max) * 100}%`, backgroundColor: s.color }} />
                ))}
              </motion.div>
            ) : (
              series.map(s => (
                <motion.div
                  key={s.key}
                  className="rounded-t transition-[height] duration-500"
                  style={{ width: `${70 / series.length}%`, height: `${Math.max((r[s.key] || 0) > 0 ? 2 : 0, ((r[s.key] || 0) / max) * 100)}%`, backgroundColor: s.color, originY: 1 }}
                  {...grow(i)}
                />
              ))
            )}
          </div>
        ))}
      </div>
      {/* With labels skipped, each spills into the blank cells beside it. */}
      <div className={`flex ${gap}`}>
        {rows.map((r, i) => (
          <div key={i} title={every === 1 ? label(r) : undefined} className={`min-w-0 flex-1 text-center text-[9px] text-foreground-muted ${every === 1 ? 'truncate' : 'whitespace-nowrap'}`}>
            {i % every === 0 ? label(r) : ''}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-4 text-xs text-foreground-muted">
        {series.map(s => (
          <span key={s.key} className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm" style={{ backgroundColor: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
    </div>
  )
}

type Segment = { label: string; value: number; color: string }
type RingProps = { segments: Segment[]; size?: number }

/** A donut whose arcs are drawn round, with its legend. */
export function GrowDonut(props: RingProps) {
  const t = useTranslations('admin.marketing')
  if (!props.segments.some(s => s.value > 0)) return <Empty msg={t('traffic.shared.noSessions')} />
  return <Ring {...props} />
}

function Ring({ segments, size = 120 }: RingProps) {
  const { ref, reduce, drawn } = useDrawn<HTMLDivElement>()
  const total = segments.reduce((s, x) => s + x.value, 0)
  const r = 40
  const circ = 2 * Math.PI * r
  const none = `0 ${circ}`
  let offset = 0
  return (
    <div ref={ref} className="flex flex-col items-center gap-3">
      <svg width={size} height={size} viewBox="0 0 100 100" className="-rotate-90">
        <circle cx={50} cy={50} r={r} fill="none" stroke="var(--color-surface-secondary)" strokeWidth={14} />
        {segments.map((seg, i) => {
          const dash = (seg.value / total) * circ
          const el = (
            <motion.circle
              key={seg.label}
              cx={50}
              cy={50}
              r={r}
              fill="none"
              stroke={seg.color}
              strokeWidth={14}
              strokeDashoffset={-offset}
              initial={reduce ? false : { strokeDasharray: none }}
              animate={{ strokeDasharray: drawn ? `${dash} ${circ - dash}` : none }}
              transition={{ duration: 0.8, delay: reduce ? 0 : i * 0.07, ease: EASE }}
            />
          )
          offset += dash
          return el
        })}
      </svg>
      <div className="w-full space-y-1.5">
        {segments.map(seg => (
          <div key={seg.label} className="flex items-center justify-between gap-2 text-xs">
            <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: seg.color }} />
              <span className="truncate" title={seg.label}>{seg.label}</span>
            </span>
            <span className="shrink-0 whitespace-nowrap tabular-nums text-foreground-muted">
              {formatNumber(seg.value)} ({Math.round((seg.value / total) * 100)}%)
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

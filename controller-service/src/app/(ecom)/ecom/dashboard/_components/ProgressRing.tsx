'use client'

import type { ReactNode } from 'react'
import { motion, useReducedMotion } from 'motion/react'

/** A ring that fills to done / total. `children` replace the percentage in the middle. */
export default function ProgressRing({ done, total, label, size = 72, stroke = 7, color = 'var(--org-burgundy)', children }: {
  done: number
  total: number
  label: string
  size?: number
  stroke?: number
  color?: string
  children?: ReactNode
}) {
  const reduce = useReducedMotion()
  const ratio = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0
  const pct = Math.round(ratio * 100)
  const c = size / 2
  const r = (size - stroke) / 2
  return (
    <span role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
        <circle cx={c} cy={c} r={r} fill="none" stroke="var(--org-sand)" strokeWidth={stroke} />
        {ratio > 0 && (
          <motion.circle
            cx={c} cy={c} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
            initial={reduce ? false : { pathLength: 0 }}
            animate={{ pathLength: ratio }}
            transition={{ duration: 0.8, ease: [0.2, 0.7, 0.2, 1] }}
          />
        )}
      </svg>
      <span className="absolute inset-0 grid place-items-center font-display text-sm font-black tabular-nums text-foreground">{children ?? `${pct}%`}</span>
    </span>
  )
}

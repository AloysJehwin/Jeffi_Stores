'use client'

import { motion, useReducedMotion } from 'motion/react'

/** A labelled bar that fills to `pct` (0–100). */
export default function Meter({ label, detail, pct }: { label: string; detail: string; pct: number }) {
  const reduce = useReducedMotion()
  const value = Math.min(100, Math.max(0, Math.round(pct)))
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span className="min-w-0 break-words font-medium text-foreground">{label}</span>
        <span className="ml-auto text-right text-xs tabular-nums text-foreground-muted">{detail}</span>
      </div>
      <div role="meter" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} aria-valuetext={detail} className="org-sand mt-2 h-2 overflow-hidden rounded-full">
        <motion.div
          className="h-full rounded-full"
          style={{ background: 'linear-gradient(90deg, var(--org-burgundy-deep), var(--org-burgundy-bright))' }}
          initial={{ width: 0 }}
          animate={{ width: `${value}%` }}
          transition={reduce ? { duration: 0 } : { duration: 0.8, ease: [0.2, 0.7, 0.2, 1] }}
        />
      </div>
    </div>
  )
}

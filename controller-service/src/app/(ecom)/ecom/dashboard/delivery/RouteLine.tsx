'use client'

import { motion, useReducedMotion } from 'motion/react'
import { Home, Truck, Warehouse } from 'lucide-react'

// viewBox 320 wide: the three stops sit over the centres of the three label columns.
const PATH = 'M53 36 C 88 6, 125 6, 160 36 S 232 66, 267 36'
const STOPS = [
  { x: 53, Icon: Warehouse },
  { x: 160, Icon: Truck },
  { x: 267, Icon: Home },
]

/** The parcel's way: warehouse → courier → doorstep. The line draws itself, and stops short while shipping can't start. */
export default function RouteLine({ open, labels }: { open: boolean; labels: [string, string, string] }) {
  const reduce = useReducedMotion()
  return (
    <div className="org-frame rounded-2xl max-md:rounded-xl px-2 py-3">
      <svg viewBox="0 0 320 72" className="mx-auto block h-auto w-full max-w-xl" aria-hidden>
        <path d={PATH} fill="none" stroke="var(--org-sand-deep)" strokeWidth="2" strokeDasharray="4 6" strokeLinecap="round" />
        <motion.path
          d={PATH}
          fill="none"
          stroke="var(--org-burgundy)"
          strokeWidth="2.5"
          strokeLinecap="round"
          initial={reduce ? false : { pathLength: 0 }}
          animate={{ pathLength: open ? 1 : 0.08 }}
          transition={{ duration: 1.6, ease: [0.2, 0.7, 0.2, 1] }}
        />
        {open && !reduce && (
          <circle r="4" fill="var(--org-gold)">
            <animateMotion dur="4s" repeatCount="indefinite" path={PATH} />
          </circle>
        )}
        {STOPS.map(({ x, Icon }, i) => (
          <g key={x}>
            <circle cx={x} cy={36} r={17} fill="var(--color-surface-elevated)" stroke={open || i === 0 ? 'var(--org-gold)' : 'var(--org-sand-deep)'} strokeWidth="2" />
            <Icon x={x - 9} y={27} width={18} height={18} color="var(--org-burgundy)" />
          </g>
        ))}
      </svg>
      <ol className="mx-auto grid max-w-xl grid-cols-3 text-center text-xs font-medium text-foreground-secondary">
        {labels.map(l => (
          <li key={l} className="min-w-0 break-words px-1">{l}</li>
        ))}
      </ol>
    </div>
  )
}

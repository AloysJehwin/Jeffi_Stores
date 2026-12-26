'use client'

import { useEffect, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { Check, Copy, type LucideIcon } from 'lucide-react'

/** True for a moment after `flash()`: what an action that leaves no other trace confirms itself with. */
export function useFlash(ms = 1600) {
  const [on, setOn] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const flash = () => {
    if (timer.current) clearTimeout(timer.current)
    setOn(true)
    timer.current = setTimeout(() => setOn(false), ms)
  }
  return [on, flash] as const
}

/** The action's icon, swapped for a tick that springs in once it is done. */
export function TickSwap({ done, icon: Icon }: { done: boolean; icon: LucideIcon }) {
  const reduce = useReducedMotion()
  return (
    <motion.span key={done ? 'done' : 'idle'} aria-hidden className="inline-grid shrink-0 place-items-center"
      initial={reduce || !done ? false : { scale: 0.3, rotate: -30, opacity: 0 }}
      animate={{ scale: 1, rotate: 0, opacity: 1 }}
      transition={{ duration: 0.4, ease: [0.2, 0.7, 0.2, 1] }}>
      {done ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
    </motion.span>
  )
}

export default function CopyButton({ value, label, copiedLabel, iconOnly = false, className = '' }: {
  value: string; label: string; copiedLabel: string; iconOnly?: boolean; className?: string
}) {
  const [done, flash] = useFlash()
  return (
    <button type="button" onClick={() => { navigator.clipboard?.writeText(value).then(flash, () => {}) }}
      aria-label={iconOnly ? label : undefined} title={iconOnly ? label : undefined}
      className={`inline-flex min-h-11 max-md:min-h-control max-w-full items-center justify-center gap-1.5 rounded-full text-xs font-semibold ecom-focus ${iconOnly ? 'min-w-11 max-md:min-w-control' : 'px-4'} ${className}`}>
      <TickSwap done={done} icon={Copy} />
      {iconOnly
        ? <span aria-live="polite" className="sr-only">{done ? copiedLabel : ''}</span>
        : <span aria-live="polite" className="truncate">{done ? copiedLabel : label}</span>}
    </button>
  )
}

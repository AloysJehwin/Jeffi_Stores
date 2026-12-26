'use client'

import { useEffect, useId, useState } from 'react'
import Link from 'next/link'
import { motion, useReducedMotion } from 'motion/react'
import { useListLinkBusy } from '@/components/admin/kit/list-busy'

/** Filters as ?show= links; the burgundy pill slides to the one pressed without waiting for the page. */
export default function FilterChips({ label, base, active, options }: {
  label: string
  base: string
  active: string
  /** The first option is the unfiltered one. */
  options: { value: string; label: string }[]
}) {
  const reduce = useReducedMotion()
  const id = useId()
  const [picked, setPicked] = useState(active)
  const onList = useListLinkBusy()
  useEffect(() => setPicked(active), [active])
  return (
    <nav aria-label={label} className="ecom-scroll-x org-sand flex w-fit max-w-full gap-1 overflow-x-auto rounded-full p-1">
      {options.map((o, i) => {
        const on = o.value === picked
        return (
          <Link
            key={o.value}
            href={i === 0 ? base : `${base}?show=${o.value}`}
            scroll={false}
            aria-current={o.value === active ? 'true' : undefined}
            title={o.label}
            onClick={e => {
              setPicked(o.value)
              if (o.value !== active) onList(e)
            }}
            className={`ecom-focus relative isolate inline-flex min-h-control max-w-full shrink-0 items-center whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-colors md:min-h-9 ${on ? 'text-white' : 'text-foreground-secondary hover:text-foreground'}`}
          >
            {on && <motion.span aria-hidden layoutId={`${id}-chip`} transition={reduce ? { duration: 0 } : { duration: 0.35, ease: [0.2, 0.7, 0.2, 1] }} className="org-burgundy-bg absolute inset-0 -z-10 rounded-full" />}
            <span className="min-w-0 truncate">{o.label}</span>
          </Link>
        )
      })}
    </nav>
  )
}

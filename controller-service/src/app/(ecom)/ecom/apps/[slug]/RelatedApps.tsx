'use client'

import { useEffect, useRef, useState } from 'react'
import Link from '../../EcomLink'
import { useReducedMotion } from 'motion/react'
import { Marquee } from '@controller/app/(ecom)/ecom/_ui/motion'
import { Medallion, type MedallionTone } from '../AppIcon'

export interface RelatedApp {
  slug: string
  icon: string
  tone: MedallionTone
  name: string
  blurb: string
}

/** Neighbouring apps drifting past; a plain scroll row when motion is off. */
export default function RelatedApps({ apps }: { apps: RelatedApp[] }) {
  const reduce = useReducedMotion()
  const [still, setStill] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => { setStill(!!reduce) }, [reduce])
  // The marquee's second copy is aria-hidden, so its links leave the tab order.
  useEffect(() => {
    box.current?.querySelectorAll<HTMLAnchorElement>('[aria-hidden="true"] a').forEach(a => { a.tabIndex = -1 })
  }, [apps, still])

  const cards = apps.map(a => (
    <Link key={a.slug} href={`/apps/${a.slug}`} className="mr-4 flex w-72 shrink-0 items-center gap-4 rounded-[1.5rem] border border-border-default bg-surface-elevated p-4 transition-colors hover:border-[var(--org-gold)]">
      <Medallion name={a.icon} tone={a.tone} />
      <span className="min-w-0">
        <span title={a.name} className="block truncate font-display text-base font-black text-foreground">{a.name}</span>
        <span title={a.blurb} className="mt-0.5 line-clamp-2 break-words text-sm text-foreground-secondary">{a.blurb}</span>
      </span>
    </Link>
  ))

  return (
    <div ref={box} className="[&:focus-within_.ecom-marquee]:[animation-play-state:paused]">
      {still
        ? <div className="flex overflow-x-auto px-4 py-1 sm:px-6 lg:px-12">{cards}</div>
        : <Marquee className="py-1" seconds={apps.length * 6}>{cards}</Marquee>}
    </div>
  )
}

'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { LookNote, useOwnCard, valueSize, valueStyle } from '@controller/components/controller/own-card'
import { StaggerItem } from '../../../_ui/motion'

/** One service on the overview (ServiceCards): where it stands and the way to its pages. `title` names it in its area. */
export default function ServiceTile({
  title,
  icon,
  state,
  value,
  detail,
  href,
  cta,
}: {
  title: string
  icon: ReactNode
  state?: { label: string; className: string }
  value?: ReactNode
  detail?: ReactNode
  href: string
  cta: string
}) {
  const { look, attrs } = useOwnCard()
  return (
    <StaggerItem className="min-w-0">
      <Link {...attrs} href={look?.href ?? href} className="ecom-lift ecom-focus group flex h-full min-w-0 flex-col rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated p-5 max-md:p-4">
        <span className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2.5">
            {icon}
            <span className="min-w-0 break-words text-sm font-semibold text-foreground">
              {title}
              <LookNote look={look} />
            </span>
          </span>
          {state && (
            <span title={state.label} className={`inline-flex max-w-full rounded-full px-2.5 py-0.5 text-[11px] font-medium ${state.className}`}>
              <span className="truncate">{state.label}</span>
            </span>
          )}
        </span>
        {value !== undefined && (
          <span className={`mt-3 block min-w-0 break-words font-display ${valueSize(look, 'text-xl', 'text-lg', 'text-2xl')} font-black tabular-nums text-foreground`} style={valueStyle(look)}>
            {value}
          </span>
        )}
        {detail && !look?.hideSub && <span className="mt-1 block break-words text-sm text-foreground-secondary">{detail}</span>}
        {look?.after}
        <span className="ecom-accent-text mt-auto flex items-center gap-1 pt-4 text-sm font-semibold">
          {cta}
          <ArrowRight className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-1 rtl:group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden />
        </span>
      </Link>
    </StaggerItem>
  )
}

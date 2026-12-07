import type { ReactNode } from 'react'
import type { ShowcaseStatus } from '@/lib/showcase/types'

const TONE: Record<ShowcaseStatus, string> = {
  live: 'org-sage org-sage-text',
  paused: 'org-peach text-foreground',
  draft: 'org-sand text-foreground-secondary',
}

/** A site's status in a pill; a live one pulses. */
export default function StatusChip({ status, children }: { status: ShowcaseStatus; children: ReactNode }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${TONE[status]}`}>
      {status === 'live' && <span aria-hidden className="ecom-live-dot" />}
      {children}
    </span>
  )
}

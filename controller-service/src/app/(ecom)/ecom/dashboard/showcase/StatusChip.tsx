import type { ShowcaseStatus } from '@/lib/showcase/types'

const TONE: Record<ShowcaseStatus, string> = {
  live: 'org-sage org-sage-text',
  paused: 'org-peach text-foreground',
  draft: 'org-sand text-foreground-secondary',
}

/** A site's status in a pill; a live one pulses. */
export default function StatusChip({ status, children }: { status: ShowcaseStatus; children: string }) {
  return (
    <span title={children} className={`inline-block max-w-full shrink-0 truncate rounded-full px-2.5 py-1 text-xs font-semibold ${TONE[status]}`}>
      {status === 'live' && <span aria-hidden className="ecom-live-dot mr-1.5" />}
      {children}
    </span>
  )
}

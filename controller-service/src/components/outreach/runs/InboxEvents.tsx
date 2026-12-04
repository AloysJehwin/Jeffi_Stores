'use client'

import { Badge, when } from '@/components/admin/kit/core'
import type { RunExtras } from '@controller/lib/outreach/workflows/runs'

const TONE: Record<string, 'green' | 'amber' | 'red' | 'muted'> = { delivered: 'green', pending: 'amber', unmatched: 'muted', expired: 'red' }

/** The events that reached this run through the inbox (replies, call ends, webhooks, sub-workflow results) and what became of each. */
export default function InboxEvents({ events }: { events: RunExtras['events'] }) {
  if (!events.length) return <p className="text-sm text-foreground-muted">No events reached this run.</p>
  return (
    <ul className="divide-y divide-border-default/60" aria-label="Inbox events">
      {events.map(e => (
        <li key={e.id} className="flex flex-wrap items-center gap-2 py-1.5 text-sm">
          <span className="font-mono text-xs text-foreground">{e.kind}</span>
          <Badge tone={TONE[e.status] ?? 'muted'}>{e.status}</Badge>
          <span className="text-xs text-foreground-muted">{when(e.created_at)}{e.attempts > 1 ? ` · ${e.attempts} attempts` : ''}</span>
          <code className="min-w-0 max-w-full flex-1 truncate text-[11px] text-foreground-secondary" title={JSON.stringify(e.data)}>{JSON.stringify(e.data)}</code>
        </li>
      ))}
    </ul>
  )
}

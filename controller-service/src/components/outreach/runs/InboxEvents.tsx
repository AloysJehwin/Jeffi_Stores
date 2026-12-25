'use client'

import { useTranslations } from 'next-intl'
import { Badge } from '@/components/admin/kit/core'
import type { RunExtras } from '@controller/lib/outreach/workflows/runs'
import { useRunText } from './run-text'

const TONE: Record<string, 'green' | 'amber' | 'red' | 'muted'> = { delivered: 'green', pending: 'amber', unmatched: 'muted', expired: 'red' }

/** The events that reached this run through the inbox (replies, call ends, webhooks, sub-workflow results) and what became of each. */
export default function InboxEvents({ events }: { events: RunExtras['events'] }) {
  const tr = useTranslations('controller.workflows.runs')
  const rt = useRunText()
  if (!events.length) return <p className="text-sm text-foreground-muted">{tr('events.empty')}</p>
  return (
    <ul className="divide-y divide-border-default/60" aria-label={tr('events.aria')}>
      {events.map(e => (
        <li key={e.id} className="flex flex-wrap items-center gap-2 py-1.5 text-sm">
          <span className="min-w-0 break-all font-mono text-xs text-foreground">{e.kind}</span>
          <Badge tone={TONE[e.status] ?? 'muted'}>{rt.eventStatus(e.status)}</Badge>
          <span className="text-xs text-foreground-muted">{e.attempts > 1 ? tr('events.attempts', { when: rt.when(e.created_at), count: e.attempts }) : rt.when(e.created_at)}</span>
          <code dir="ltr" className="min-w-0 max-w-full flex-1 basis-40 truncate text-[11px] text-foreground-secondary" title={JSON.stringify(e.data)}>{JSON.stringify(e.data)}</code>
        </li>
      ))}
    </ul>
  )
}

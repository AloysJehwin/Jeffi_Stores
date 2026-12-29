'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { Bot, Paperclip, Phone, Workflow } from 'lucide-react'
import { Badge } from '@/components/admin/kit/core'
import { humanize } from '@/components/admin/kit/status'
import type { TeamWaMessage } from '@controller/lib/team-whatsapp/types'
import Translated from './Translated'

const CLOCK: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit', hour12: true }

/** A message's time of day on the staff console's clock: both kinds of Support row use it. */
export function useClock(): (iso: string) => string {
  const f = createFormatters(useLocale())
  return iso => f.date(iso, CLOCK)
}

// i18n-keys: controller.console.teamWa.msgStatus.*
// i18n-keys: controller.console.teamWa.sender.*

/** One entry of a lead's timeline: an AI call, a system line, or a message tagged with who sent it. `mark` (the channel
 *  in Support's All view) goes first on its line; `translation`, the lead's words in the member's language. */
export default function TeamWaMessageRow({ m, me, mark, translation }: { m: TeamWaMessage; me: string | null; mark?: ReactNode; translation?: string }) {
  const t = useTranslations('controller.console')
  const f = createFormatters(useLocale())

  if (m.kind === 'call') {
    const flags = Object.entries(m.call?.flags ?? {}).filter(([, v]) => v != null && v !== false && v !== '')
    return (
      <div data-history-key={m.id} className="flex justify-center">
        <div className="w-full max-w-md min-w-0 rounded-xl border border-border-default bg-surface-elevated px-3 py-2 text-xs">
          <p className="flex flex-wrap items-center gap-1.5 font-medium text-foreground">
            {mark}
            <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden /> {t('teamWa.thread.aiCall')}
            <span className="font-normal text-foreground-muted">
              {[f.date(m.createdAt, CLOCK), m.call?.durationS != null ? t('teamWa.contact.duration', { seconds: m.call.durationS }) : null, m.call?.outcome ? humanize(m.call.outcome) : null].filter(Boolean).join(' · ')}
            </span>
          </p>
          {m.body && <p dir="auto" className="mt-1 whitespace-pre-wrap break-words text-foreground-secondary">{m.body}</p>}
          {flags.length > 0 && (
            <p className="mt-1 flex flex-wrap gap-1">
              {flags.map(([k, v]) => (
                <Badge key={k} tone="blue">{v === true ? humanize(k) : `${humanize(k)}: ${String(v)}`}</Badge>
              ))}
            </p>
          )}
          {m.call?.href && (
            <Link href={m.call.href} className="mt-1 inline-block font-medium text-primary-600 hover:underline dark:text-primary-400">
              {t('teamWa.thread.transcript')}
            </Link>
          )}
        </div>
      </div>
    )
  }
  if (m.kind === 'system') {
    return (
      <p data-history-key={m.id} className="break-words text-center text-[11px] text-foreground-muted">
        {m.body}
      </p>
    )
  }

  const note = m.kind === 'note'
  const mine = m.direction === 'out'
  const bubble = note
    ? 'bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/50 text-foreground rounded-ee-md'
    : mine && m.sender !== 'team'
      ? 'bg-surface-elevated border border-primary-500/30 text-foreground rounded-ee-md'
      : mine
        ? 'bg-primary-100 dark:bg-primary-900/40 text-foreground rounded-ee-md'
        : 'bg-surface-elevated border border-border-default text-foreground rounded-es-md'

  // Who sent an outgoing message: a team member, the AI, or a workflow (with its run).
  let sender: ReactNode = null
  if (mine && m.sender === 'team') sender = <span>{m.authorId && m.authorId === me ? t('support.you') : m.authorName ?? t('support.conversation.team')}</span>
  else if (mine && (m.sender === 'workflow' || m.sender === 'ai')) {
    const Icon = m.sender === 'ai' ? Bot : Workflow
    const label = m.workflowName ? t(`teamWa.sender.${m.sender}Named`, { name: m.workflowName }) : t(`teamWa.sender.${m.sender}`)
    sender = (
      <span className="inline-flex min-w-0 items-center gap-1">
        <Icon className="h-3 w-3 shrink-0" aria-hidden />
        {m.runHref ? <Link href={m.runHref} className="truncate hover:underline">{label}</Link> : <span className="truncate">{label}</span>}
      </span>
    )
  } else if (mine) sender = <span>{t('teamWa.sender.system')}</span>

  return (
    <div data-history-key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <div className={`min-w-0 max-w-[85%] rounded-2xl px-3 py-1.5 text-sm ${bubble}`}>
        {note && <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-foreground-muted">{t('support.conversation.internalNote')}</p>}
        {m.media && (m.media.kind === 'image' || m.media.kind === 'sticker') && m.media.url ? (
          <a href={m.media.url} target="_blank" rel="noreferrer" className="mb-1 block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={m.media.url} alt={m.media.name ?? t('teamWa.thread.image')} className="max-h-64 max-w-full rounded-lg object-contain" />
          </a>
        ) : m.media ? (
          <a href={m.media.url ?? undefined} target="_blank" rel="noreferrer" className="mb-1 flex items-center gap-1 text-xs text-foreground-secondary hover:underline">
            <Paperclip className="h-3 w-3 shrink-0" /> <span className="min-w-0 break-all">{m.media.name ?? t('support.conversation.attachment')}</span>
          </a>
        ) : null}
        {m.body && <Translated text={m.body} translation={translation} className="whitespace-pre-wrap break-words" />}
        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-foreground-muted">
          {mark}
          {sender}
          <span title={m.createdAt}>{f.date(m.createdAt, CLOCK)}</span>
          {m.kind === 'template' && <Badge tone="blue">{t('teamWa.thread.template')}</Badge>}
          {mine && !note && m.status && m.status !== 'failed' && <span>{t(`teamWa.msgStatus.${m.status}`)}</span>}
        </p>
        {mine && !note && m.status === 'failed' && (
          <div role="alert" className="mt-1.5 break-words rounded-lg border border-red-500/30 bg-red-500/5 px-2 py-1.5 text-xs text-red-600 dark:text-red-400">
            <p className="font-medium">{t('support.conversation.couldNotSend')}</p>
            {m.error && <p>{m.error}</p>}
          </div>
        )}
      </div>
    </div>
  )
}

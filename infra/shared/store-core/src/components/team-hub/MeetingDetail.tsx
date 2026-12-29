'use client'

import { useState } from 'react'
import { CalendarCheck, CalendarX, ExternalLink, Mail, MessageSquare, Video } from 'lucide-react'
import { api, useActionToast } from '@/components/admin/kit'
import type { ChannelRow, MeetingRow } from './hooks'
import EmailForm from './EmailForm'
import { isLive } from './MeetingsList'
import PaneHeader from './PaneHeader'
import { MemberAvatar } from './TeamAvatar'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { meetingWhen, type DirectoryMember } from './shared'
import Ltr from '@/components/ui/Ltr'

export interface MeetingDetailProps {
  apiBase: string
  meeting: MeetingRow
  me: string
  members: DirectoryMember[]
  /** The member's Gmail is linked (gmail.send): offer to email the details. */
  gmail?: boolean
  channel?: ChannelRow | null
  onBack: () => void
  onCancelled: () => void
  onOpenChat: (channelId: string) => void
}

const RESPONSE: Record<string, { label: string; cls: string }> = {
  accepted: { label: 'Going', cls: 'text-emerald-600 dark:text-emerald-400' },
  declined: { label: 'Declined', cls: 'text-red-600 dark:text-red-400' },
  tentative: { label: 'Maybe', cls: 'text-amber-600 dark:text-amber-400' },
}

/** The guests and a plain-text summary: title, time, Meet and Calendar links, notes. */
export function detailsEmail(m: MeetingRow, timeZone?: string): { to: string; subject: string; body: string } {
  const lines = [m.title, meetingWhen(m.startsAt, m.endsAt, timeZone), m.meetUrl ? `Join: ${m.meetUrl}` : '', m.htmlLink ? `Calendar: ${m.htmlLink}` : '', m.description ?? '']
  return { to: m.attendees.map(a => a.email).join(', '), subject: m.title, body: lines.filter(Boolean).join('\n') }
}

/** The centre pane for one meeting: when, who, the Meet link and the way back to its conversation. */
export default function MeetingDetail({ apiBase, meeting: m, me, members, gmail = false, channel, onBack, onCancelled, onOpenChat }: MeetingDetailProps) {
  const timeZone = useStoreConfig().region?.timeZone
  const toast = useActionToast()
  const [busy, setBusy] = useState(false)
  const [emailing, setEmailing] = useState(false)
  const live = isLive(m)
  const done = +new Date(m.endsAt) <= Date.now()
  const byEmail = new Map(members.map(x => [x.email.toLowerCase(), x]))
  const byId = new Map(members.map(x => [x.adminId, x]))

  const cancel = async () => {
    setBusy(true)
    const r = await api(`${apiBase}/meetings/${m.id}`, { method: 'DELETE' })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error ?? 'Could not cancel')
    toast.success('Meeting cancelled')
    onCancelled()
  }

  return (
    <section aria-label={m.title} className="flex h-full min-h-0 flex-col bg-surface-secondary">
      <div className="lg:hidden">
        <PaneHeader title="Meeting" onBack={onBack} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-8">
        <article className="mx-auto max-w-xl space-y-5 rounded-2xl border border-border-default bg-surface-elevated p-5 shadow-sm sm:p-6">
          <header className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {live && <span className="rounded-full bg-emerald-500 px-2 py-0.5 text-[11px] font-semibold text-white">Happening now</span>}
              {done && <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-[11px] font-medium text-foreground-muted">Ended</span>}
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${m.synced ? 'bg-primary-500/10 text-primary-700 dark:text-primary-300' : 'bg-surface-secondary text-foreground-muted'}`}>{m.synced ? 'On Google Calendar' : 'Saved here'}</span>
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground [overflow-wrap:anywhere]">{m.title}</h1>
            <p className="text-sm text-foreground-secondary">{meetingWhen(m.startsAt, m.endsAt, timeZone)}</p>
            <p className="text-xs text-foreground-muted">Organised by {m.createdBy === me ? 'you' : m.organiserName ?? 'someone'}</p>
          </header>
          <div className="flex flex-wrap gap-2">
            {m.meetUrl && !done && (
              <a href={m.meetUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 max-md:h-control items-center gap-1.5 rounded-lg bg-primary-500 px-4 text-sm font-semibold text-white hover:bg-primary-600">
                <Video className="h-4 w-4" aria-hidden /> Join
              </a>
            )}
            {m.htmlLink && (
              <a href={m.htmlLink} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 max-md:h-control items-center gap-1.5 rounded-lg border border-border-default px-3 text-sm font-medium text-foreground hover:bg-surface-secondary">
                <CalendarCheck className="h-4 w-4" aria-hidden /> Open in Calendar <ExternalLink className="h-3 w-3 text-foreground-muted" aria-hidden />
              </a>
            )}
            {gmail && (
              <button type="button" aria-pressed={emailing} onClick={() => setEmailing(e => !e)} className="inline-flex h-9 max-md:h-control items-center gap-1.5 rounded-lg border border-border-default px-3 text-sm font-medium text-foreground hover:bg-surface-secondary">
                <Mail className="h-4 w-4" aria-hidden /> Email details
              </button>
            )}
            {m.channelId && (
              <button type="button" onClick={() => onOpenChat(m.channelId!)} className="inline-flex h-9 max-md:h-control items-center gap-1.5 rounded-lg border border-border-default px-3 text-sm font-medium text-foreground hover:bg-surface-secondary">
                <MessageSquare className="h-4 w-4" aria-hidden /> {channel ? channel.name : 'Open conversation'}
              </button>
            )}
          </div>
          {emailing && (
            <div className="border-t border-border-default pt-4">
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-foreground-secondary">Email from your Gmail</h2>
              <EmailForm apiBase={apiBase} initial={detailsEmail(m, timeZone)} onDone={() => setEmailing(false)} />
            </div>
          )}
          {m.description && <p className="whitespace-pre-wrap border-t border-border-default pt-4 text-sm text-foreground-secondary [overflow-wrap:anywhere]">{m.description}</p>}
          <div className="border-t border-border-default pt-4">
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-foreground-secondary">Invited · {m.attendees.length}</h2>
            <ul className="space-y-1">
              {m.attendees.map(a => {
                const who = (a.adminId ? byId.get(a.adminId) : undefined) ?? byEmail.get(a.email.toLowerCase())
                const r = RESPONSE[a.response] ?? { label: 'Awaiting reply', cls: 'text-foreground-muted' }
                return (
                  <li key={a.email} className="flex items-center gap-2.5 py-1">
                    <MemberAvatar name={who?.name ?? a.email} id={who?.adminId ?? a.email} online={who?.online} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-foreground">{who?.name ?? a.email}</span>
                      {who && <span className="block truncate text-[11px] text-foreground-muted"><Ltr>{a.email}</Ltr></span>}
                    </span>
                    <span className={`shrink-0 text-xs font-medium ${r.cls}`}>{r.label}</span>
                  </li>
                )
              })}
              {!m.attendees.length && <li className="text-xs text-foreground-muted">Only you.</li>}
            </ul>
          </div>
          {m.createdBy === me && !done && (
            <div className="border-t border-border-default pt-4">
              <button type="button" disabled={busy} aria-label={`Cancel ${m.title}`} onClick={() => void cancel()} className="inline-flex h-9 max-md:h-control items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-red-600 hover:bg-red-500/10 disabled:opacity-50 dark:text-red-400">
                <CalendarX className="h-4 w-4" aria-hidden /> Cancel meeting
              </button>
            </div>
          )}
        </article>
      </div>
    </section>
  )
}

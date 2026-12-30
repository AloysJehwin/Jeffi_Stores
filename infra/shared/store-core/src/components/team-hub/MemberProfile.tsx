'use client'

import { CalendarPlus, Mail, MessageCircle } from 'lucide-react'
import type { MeetingRow } from './hooks'
import PaneHeader from './PaneHeader'
import { storeRoleLabel } from '@/lib/auth/scopes'
import { MemberAvatar } from './TeamAvatar'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { meetingWhen, seenLabel, type DirectoryMember } from './shared'
import Ltr from '@/components/ui/Ltr'

export interface MemberProfileProps {
  member: DirectoryMember
  me: string
  meetings: MeetingRow[]
  onBack: () => void
  onMessage: (adminId: string) => void
  onSchedule: (member: DirectoryMember) => void
  onOpenMeeting: (id: string) => void
}

const roleLabel = (r: string) => (r === 'owner' ? 'Owner' : storeRoleLabel(r).replace(/^\w/, c => c.toUpperCase()))

function Action({ icon, label, onClick, href }: { icon: React.ReactNode; label: string; onClick?: () => void; href?: string }) {
  const cls = 'flex w-24 flex-col items-center gap-1.5 rounded-xl py-2 max-md:min-h-control text-xs font-medium text-primary-700 hover:bg-surface-secondary dark:text-primary-300'
  const inner = (
    <>
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary-500/10">{icon}</span>
      {label}
    </>
  )
  return href ? <a href={href} className={cls}>{inner}</a> : <button type="button" onClick={onClick} className={cls}>{inner}</button>
}

/** The centre pane for one teammate: presence, how to reach them, and the meetings you share. */
export default function MemberProfile({ member: m, me, meetings, onBack, onMessage, onSchedule, onOpenMeeting }: MemberProfileProps) {
  const timeZone = useStoreConfig().region?.timeZone
  const self = m.adminId === me
  const shared = meetings
    .filter(x => +new Date(x.endsAt) > Date.now() && (x.createdBy === m.adminId || x.attendees.some(a => a.adminId === m.adminId || a.email.toLowerCase() === m.email.toLowerCase())))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))

  return (
    <section aria-label={m.name} className="flex h-full min-h-0 flex-col bg-surface-secondary">
      <div className="lg:hidden">
        <PaneHeader title="Member" onBack={onBack} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-8">
        <article className="mx-auto max-w-md overflow-hidden rounded-2xl border border-border-default bg-surface-elevated shadow-sm">
          <div className="flex flex-col items-center gap-1 px-6 pb-5 pt-8 text-center">
            <MemberAvatar name={m.name} id={m.adminId} online={m.online} size="lg" />
            <h1 className="mt-3 text-xl font-semibold tracking-tight text-foreground [overflow-wrap:anywhere]">
              {m.name}
              {self && <span className="ms-1.5 text-sm font-normal text-foreground-muted">(you)</span>}
            </h1>
            <p className="text-sm text-foreground-muted [overflow-wrap:anywhere]"><Ltr>{m.email}</Ltr></p>
            <div className="mt-2 flex items-center gap-2 text-xs">
              <span className="rounded-full bg-surface-secondary px-2 py-0.5 font-medium text-foreground-secondary">{roleLabel(m.role)}</span>
              <span className={m.online ? 'font-medium text-emerald-600 dark:text-emerald-400' : 'text-foreground-muted'}>{seenLabel(m, timeZone)}</span>
            </div>
            {!self && (
              <div className="mt-4 flex justify-center gap-1">
                <Action icon={<MessageCircle className="h-5 w-5" />} label="Message" onClick={() => onMessage(m.adminId)} />
                <Action icon={<CalendarPlus className="h-5 w-5" />} label="Meeting" onClick={() => onSchedule(m)} />
                <Action icon={<Mail className="h-5 w-5" />} label="Email" href={`mailto:${m.email}`} />
              </div>
            )}
          </div>
          <div className="border-t border-border-default px-5 py-4">
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-foreground-secondary">{self ? 'Your upcoming meetings' : 'Upcoming meetings together'}</h2>
            {shared.length ? (
              <ul className="space-y-0.5">
                {shared.map(x => (
                  <li key={x.id}>
                    <button type="button" onClick={() => onOpenMeeting(x.id)} className="w-full rounded-lg px-2 py-1.5 max-md:min-h-control text-start hover:bg-surface-secondary">
                      <span className="block truncate text-sm font-medium text-foreground">{x.title}</span>
                      <span className="block text-xs text-foreground-muted">{meetingWhen(x.startsAt, x.endsAt, timeZone)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-foreground-muted">Nothing scheduled.</p>
            )}
          </div>
        </article>
      </div>
    </section>
  )
}

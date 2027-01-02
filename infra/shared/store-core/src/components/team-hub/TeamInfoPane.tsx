'use client'

import type { ReactNode } from 'react'
import { CalendarPlus, Mail, Search, Video } from 'lucide-react'
import { Sk } from '@/components/admin/kit/skeleton'
import ClearChat from './ClearChat'
import EmailForm from './EmailForm'
import ForwardPane from './ForwardPane'
import { useTeamFeatures, type ChannelRow, type MeetingRow } from './hooks'
import InfoTabs from './InfoTabs'
import MeetingForm from './MeetingForm'
import type { ThreadMessage } from './MessageBubble'
import PaneHeader from './PaneHeader'
import SearchPane from './SearchPane'
import TaskPane from './TaskPane'
import { ChannelAvatar, MemberAvatar } from './TeamAvatar'
import ThreadPanel from './ThreadPanel'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { meetingWhen, seenLabel, type DirectoryMember, type TeamBase } from './shared'

export type InfoMode = 'details' | 'email' | 'meeting' | 'thread' | 'forward' | 'task' | 'search'

export interface TeamInfoPaneProps extends TeamBase {
  channelId: string
  channel: ChannelRow | null
  me: string
  members: DirectoryMember[]
  mode: InfoMode
  threadRoot: ThreadMessage | null
  meetings: MeetingRow[]
  googleCalendar: boolean
  onMode: (mode: InfoMode) => void
  onClose: () => void
  onMeetingCreated: () => void
  onOpenMeeting: (id: string) => void
  /** The message being forwarded or made into a task. */
  message?: ThreadMessage | null
  /** Every chat of the viewer: the forward targets. */
  channels?: ChannelRow[]
  /** Open a conversation at a message (search results, pins). */
  onJump?: (channelId: string, messageId: string) => void
  onForwarded?: (channelIds: string[]) => void
}

function Block({ title, count, action, children }: { title: string; count?: number; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-b border-border-default px-4 py-3">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="flex-1 text-xs font-semibold uppercase tracking-wide text-foreground-secondary">
          {title}
          {!!count && <span className="ms-1.5 rounded-full bg-surface-secondary px-1.5 text-[10px] text-foreground-muted">{count}</span>}
        </h3>
        {action}
      </div>
      {children}
    </section>
  )
}

function Action({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-20 flex-col items-center gap-1.5 rounded-xl py-2 max-md:min-h-control text-xs font-medium text-primary-700 hover:bg-surface-secondary dark:text-primary-300">
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-500/10">{icon}</span>
      {label}
    </button>
  )
}

/** The right pane of a conversation: who is in it, its meetings, Email this, scheduling, and threads. */
export default function TeamInfoPane(p: TeamInfoPaneProps) {
  const timeZone = useStoreConfig().region?.timeZone
  const { channel, channelId, me, members, mode, onMode, onClose } = p
  const features = useTeamFeatures()
  const byId = new Map(members.map(m => [m.adminId, m]))
  const jump = p.onJump ?? (() => {})

  if (mode === 'forward' && p.message) {
    return <ForwardPane apiBase={p.apiBase} message={p.message} channels={p.channels ?? []} people={members} me={me} onBack={() => onMode('details')} onClose={onClose} onDone={ids => { p.onForwarded?.(ids); onMode('details') }} />
  }

  if (mode === 'task' && p.message) {
    return <TaskPane apiBase={p.apiBase} channelId={channelId} message={p.message} members={channel?.members ?? []} me={me} onBack={() => onMode('details')} onClose={onClose} onCreated={() => onMode('details')} />
  }

  if (mode === 'search') {
    return <SearchPane apiBase={p.apiBase} channelId={channelId} onJump={jump} onBack={() => onMode('details')} onClose={onClose} />
  }

  if (mode === 'thread' && p.threadRoot) {
    return <ThreadPanel apiBase={p.apiBase} events={p.events} channelId={channelId} root={p.threadRoot} me={me} members={members} onClose={onClose} />
  }

  if (mode === 'email') {
    return (
      <div className="flex h-full min-h-0 flex-col bg-surface">
        <PaneHeader title="Email this conversation" subtitle="Sent from your Gmail" onBack={() => onMode('details')} onClose={onClose} />
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <EmailForm apiBase={p.apiBase} channelId={channelId} onDone={() => onMode('details')} />
        </div>
      </div>
    )
  }

  if (mode === 'meeting') {
    return (
      <div className="flex h-full min-h-0 flex-col bg-surface">
        <PaneHeader title="Schedule a meeting" subtitle={channel ? `With ${channel.kind === 'dm' ? channel.name : 'everyone in this group'}` : undefined} onBack={() => onMode('details')} onClose={onClose} />
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <MeetingForm
            apiBase={p.apiBase}
            channelId={channelId}
            googleConnected={p.googleCalendar}
            inviteHint="Everyone in this conversation is invited. Add others below."
            onCancel={() => onMode('details')}
            onCreated={() => {
              p.onMeetingCreated()
              onMode('details')
            }}
          />
        </div>
      </div>
    )
  }

  if (!channel) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-surface" aria-busy="true">
        <PaneHeader title="Info" onClose={onClose} />
        <div className="flex flex-col items-center gap-2 border-b border-border-default px-4 py-6">
          <Sk className="h-20 w-20 rounded-full" />
          <Sk className="mt-2 h-4 w-32" />
          <Sk className="h-3 w-44" />
        </div>
      </div>
    )
  }

  const people = (channel.members ?? []).map(m => byId.get(m.adminId) ?? { adminId: m.adminId, name: m.name, email: '', role: '', online: false, lastSeenAt: null })
  const other = channel.kind === 'dm' ? people.find(m => m.adminId !== me) : undefined
  const upcoming = p.meetings.filter(m => m.channelId === channelId && +new Date(m.endsAt) > Date.now()).sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  const online = people.filter(m => m.online).length

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <PaneHeader title={channel.kind === 'group' ? 'Group info' : 'Contact info'} onClose={onClose} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col items-center gap-1 border-b border-border-default px-4 py-5 text-center">
          <ChannelAvatar channel={channel} me={me} online={id => !!byId.get(id)?.online} size="lg" />
          <p className="mt-2 max-w-full text-lg font-semibold text-foreground [overflow-wrap:anywhere]">{channel.name}</p>
          <p className="text-sm text-foreground-muted">
            {other ? [other.email, seenLabel(other, timeZone)].filter(Boolean).join(' · ') : `Group · ${people.length} ${people.length === 1 ? 'member' : 'members'}${online ? ` · ${online} online` : ''}`}
          </p>
          {channel.topic && <p className="mt-1 max-w-full text-xs text-foreground-secondary [overflow-wrap:anywhere]">{channel.topic}</p>}
          <div className="mt-3 flex gap-2">
            {features.search && <Action icon={<Search className="h-[18px] w-[18px]" />} label="Search" onClick={() => onMode('search')} />}
            <Action icon={<Mail className="h-[18px] w-[18px]" />} label="Email" onClick={() => onMode('email')} />
            <Action icon={<CalendarPlus className="h-[18px] w-[18px]" />} label="Meeting" onClick={() => onMode('meeting')} />
          </div>
        </div>
        <InfoTabs key={channelId} apiBase={p.apiBase} events={p.events} channelId={channelId} onJump={jump} />
        <Block title="Upcoming meetings" count={upcoming.length} action={<button type="button" onClick={() => onMode('meeting')} className="text-xs font-medium text-primary-600 hover:underline dark:text-primary-400">Schedule</button>}>
          {upcoming.length ? (
            <ul className="space-y-1">
              {upcoming.map(m => (
                <li key={m.id} className="flex items-center gap-2">
                  <button type="button" onClick={() => p.onOpenMeeting(m.id)} className="min-w-0 flex-1 rounded-lg px-1 py-1 max-md:min-h-control text-start hover:bg-surface-secondary">
                    <span className="block truncate text-sm font-medium text-foreground">{m.title}</span>
                    <span className="block text-xs text-foreground-muted">{meetingWhen(m.startsAt, m.endsAt, timeZone)}</span>
                  </button>
                  {m.meetUrl && (
                    <a href={m.meetUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-7 max-md:h-control items-center gap-1 rounded-lg bg-primary-500 px-2.5 text-[11px] font-semibold text-white hover:bg-primary-600">
                      <Video className="h-3.5 w-3.5" aria-hidden /> Join
                    </a>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-foreground-muted">Nothing scheduled with this conversation.</p>
          )}
        </Block>
        {channel.kind === 'group' && (
          <Block title="Members" count={people.length}>
            <ul className="space-y-0.5">
              {people.map(m => (
                <li key={m.adminId} className="flex items-center gap-2.5 py-1">
                  <MemberAvatar name={m.name} id={m.adminId} online={m.online} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-foreground">{m.adminId === me ? `${m.name} (you)` : m.name}</span>
                    <span className={`block truncate text-[11px] ${m.online ? 'text-emerald-600 dark:text-emerald-400' : 'text-foreground-muted'}`}>{seenLabel(m, timeZone)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Block>
        )}
        <ClearChat key={channelId} apiBase={p.apiBase} channelId={channelId} name={channel.name} canClearAll={features.moderate || (channel.kind === 'group' && channel.role === 'owner')} />
      </div>
    </div>
  )
}

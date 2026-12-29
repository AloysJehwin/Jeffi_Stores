'use client'

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { CalendarDays, CalendarPlus, Contact, MessageCircle, MessageSquarePlus, MessagesSquare, Users } from 'lucide-react'
import { api, useActionToast } from '@/components/admin/kit'
import { ChatAppShell, ChatEmptyState, ChatListHeader } from '@/components/admin/chat-app/ChatAppShell'
import ChannelList, { type ComposeMode } from './ChannelList'
import { ALL_FEATURES, TeamFeaturesContext, useTeamChannels, useTeamMeetings, useTeamMembers, type ChannelRow, type TeamHubFeatures } from './hooks'
import MeetingDetail from './MeetingDetail'
import MeetingForm from './MeetingForm'
import MeetingsList from './MeetingsList'
import MemberProfile from './MemberProfile'
import type { ThreadMessage } from './MessageBubble'
import MessageThread from './MessageThread'
import PaneHeader from './PaneHeader'
import PeopleList from './PeopleList'
import { RecordCardsProvider } from './RecordCards'
import { MemberAvatar } from './TeamAvatar'
import TeamInfoPane, { type InfoMode } from './TeamInfoPane'
import type { DirectoryMember, MemberLite, TeamBase, TeamView } from './shared'

export interface TeamHubAppProps extends TeamBase {
  view: TeamView
  channelId: string | null
  /** Moves the URL: `?tab=` and `?channel=`. */
  onNavigate: (view: TeamView, channelId?: string | null) => void
  /** Extra list-header buttons from the host (insights). */
  actions?: ReactNode
  /** Which parts to show; the admin turns all on (default), the controller turns them off. */
  features?: Partial<TeamHubFeatures>
  /** The tabs to offer; a review session gets Meetings only (no staff chats or directory). */
  views?: TeamView[]
}

const WIDE = '(min-width: 1400px)'
const isWide = () => typeof window !== 'undefined' && !!window.matchMedia?.(WIDE).matches

const headBtn = (on = false) =>
  `flex h-8 w-8 max-md:size-control shrink-0 items-center justify-center rounded-full ${on ? 'bg-primary-500 text-white' : 'bg-primary-500/10 text-primary-700 hover:bg-primary-500/20 dark:text-primary-300'}`

const VIEWS: { id: TeamView; label: string; icon: typeof MessageCircle }[] = [
  { id: 'chat', label: 'Chats', icon: MessageCircle },
  { id: 'meetings', label: 'Meetings', icon: CalendarDays },
  { id: 'members', label: 'People', icon: Contact },
]

/** Team hub as a chat app: chats, meetings and people in the list pane, the open item in the centre, details on the right. */
export default function TeamHubApp({ apiBase, events, view, channelId, onNavigate, actions, features, views }: TeamHubAppProps) {
  const toast = useActionToast()
  const feat = useMemo<TeamHubFeatures>(() => ({ ...ALL_FEATURES, ...features }), [features])
  const shown = VIEWS.filter(v => !views || views.includes(v.id))
  const team = useTeamMembers(apiBase, events)
  const chats = useTeamChannels(apiBase, events, shown.some(v => v.id === 'chat'))
  const [infoOpen, setInfoOpen] = useState(false)
  const [infoMode, setInfoMode] = useState<InfoMode>('details')
  const [threadRoot, setThreadRoot] = useState<ThreadMessage | null>(null)
  const [compose, setCompose] = useState<ComposeMode>('closed')
  const [meetingId, setMeetingId] = useState<string | null>(null)
  const [newMeeting, setNewMeeting] = useState<MemberLite[] | null>(null)
  const [memberId, setMemberId] = useState<string | null>(null)
  const [fetched, setFetched] = useState<ChannelRow | null>(null)
  // The message a forward or task pane is about, and the one a search or pin asked to jump to.
  const [acting, setActing] = useState<ThreadMessage | null>(null)
  const [focus, setFocus] = useState<{ channelId: string; messageId: string } | null>(null)
  const meet = useTeamMeetings(apiBase, events, view !== 'chat' || infoOpen)

  useEffect(() => {
    if (isWide()) setInfoOpen(true)
  }, [])

  // A thread belongs to one conversation; switching drops it.
  useEffect(() => {
    setThreadRoot(null)
    setInfoMode(m => (m === 'search' ? m : 'details'))
    if (channelId) chats.clearUnread(channelId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId])

  const listed = chats.rows.find(c => c.id === channelId) ?? null
  // A deep link to a conversation the list hasn't shown yet (just made, or past the first page).
  useEffect(() => {
    if (!channelId || listed || !chats.loaded) return
    let live = true
    void api<{ channel: ChannelRow }>(`${apiBase}/channels/${channelId}`).then(r => {
      if (live && r.ok) setFetched(r.data.channel)
    })
    return () => {
      live = false
    }
  }, [apiBase, channelId, listed, chats.loaded])
  const channel = listed ?? (fetched?.id === channelId ? fetched : null)

  const me = team.members.find(m => m.adminId === team.me)
  const online = team.members.filter(m => m.online && m.adminId !== team.me).length
  const unread = chats.rows.filter(c => c.unread > 0).length
  const inChannel: MemberLite[] = useMemo(() => {
    const ids = new Set(channel?.members?.map(m => m.adminId) ?? [])
    return ids.size ? team.members.filter(m => ids.has(m.adminId)) : team.members
  }, [channel, team.members])

  const openChat = useCallback(
    (id: string) => {
      setCompose('closed')
      void chats.reload()
      onNavigate('chat', id)
    },
    [chats, onNavigate]
  )

  const openDm = async (memberId: string) => {
    const r = await api<{ channelId: string }>(`${apiBase}/channels`, { method: 'POST', json: { kind: 'dm', memberId } })
    if (!r.ok) return toast.error(r.data.error ?? 'Could not open the chat')
    openChat(r.data.channelId)
  }

  const go = (v: TeamView) => {
    setCompose('closed')
    if (v !== view) onNavigate(v, v === 'chat' ? channelId : null)
  }

  const panel = (mode: InfoMode) => {
    setInfoMode(mode)
    setInfoOpen(true)
  }

  // Open a chat at a message; on a phone the info pane covers the chat, so it closes.
  const jump = (id: string, messageId: string) => {
    setFocus({ channelId: id, messageId })
    if (typeof window !== 'undefined' && !window.matchMedia?.('(min-width: 1024px)').matches) setInfoOpen(false)
    if (id !== channelId) onNavigate('chat', id)
  }

  const header = (
    <ChatListHeader
      avatar={me ? <MemberAvatar name={me.name} id={me.adminId} online size="sm" /> : undefined}
      title="Team hub"
      subtitle={team.loaded ? `${online} ${online === 1 ? 'teammate' : 'teammates'} online` : undefined}
      primary={
        view === 'chat' ? (
          <button type="button" data-tour="teamHub.newMessage" aria-label="New message" title="New message" aria-pressed={compose === 'dm'} onClick={() => setCompose(c => (c === 'dm' ? 'closed' : 'dm'))} className={headBtn(compose === 'dm')}>
            <MessageSquarePlus className="h-4 w-4" />
          </button>
        ) : view === 'meetings' ? (
          <button type="button" aria-label="New meeting" title="New meeting" aria-pressed={!!newMeeting} onClick={() => setNewMeeting(n => (n ? null : []))} className={headBtn(!!newMeeting)}>
            <CalendarPlus className="h-4 w-4" />
          </button>
        ) : undefined
      }
      actions={
        <>
          {actions}
          {view === 'chat' && (
            <button type="button" data-tour="teamHub.newGroup" aria-label="New group" title="New group" aria-pressed={compose === 'group'} onClick={() => setCompose(c => (c === 'group' ? 'closed' : 'group'))} className={headBtn(compose === 'group')}>
              <Users className="h-4 w-4" />
            </button>
          )}
        </>
      }
    />
  )

  const tabs = shown.length > 1 && (
    <div role="tablist" aria-label="Team hub" data-tour="teamHub.tabs" className="flex shrink-0 gap-1 border-b border-border-default px-2 py-1.5">
      {shown.map(v => {
        const on = v.id === view
        const Icon = v.icon
        return (
          <button key={v.id} type="button" role="tab" aria-selected={on} onClick={() => go(v.id)} className={`relative flex h-control flex-1 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors ${on ? 'bg-surface-secondary text-foreground' : 'text-foreground-muted hover:bg-surface-secondary/60 hover:text-foreground'}`}>
            <Icon className="h-3.5 w-3.5" aria-hidden />
            {v.label}
            {v.id === 'chat' && unread > 0 && <span aria-label={`${unread} unread conversations`} className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary-500 px-1 text-[10px] font-bold tabular-nums text-white">{unread}</span>}
          </button>
        )
      })}
    </div>
  )

  let list: ReactNode
  let centre: ReactNode = null
  let empty: ReactNode
  let open = false
  let info: ReactNode

  if (view === 'meetings') {
    const selected = meet.meetings.find(m => m.id === meetingId) ?? null
    list = <MeetingsList apiBase={apiBase} meetings={meet.meetings} calendar={meet.calendar} google={meet.google} configured={meet.configured} loaded={meet.loaded} activeId={meetingId} onSelect={id => { setNewMeeting(null); setMeetingId(id) }} onReload={() => void meet.reload()} />
    empty = <ChatEmptyState icon={<CalendarDays className="h-7 w-7" />} title="Meetings" body="Pick a meeting to see who is coming, or schedule a new one with the + button." />
    open = !!newMeeting || !!selected
    centre = newMeeting ? (
      <section aria-label="New meeting" className="flex h-full min-h-0 flex-col bg-surface-secondary">
        <PaneHeader title="New meeting" subtitle={meet.google.calendar ? 'Invites go out from your Google Calendar' : 'Saved here until you connect Google'} onBack={() => setNewMeeting(null)} />
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-8">
          <div className="mx-auto max-w-xl rounded-2xl border border-border-default bg-surface-elevated p-5 shadow-sm sm:p-6">
            <MeetingForm
              key={newMeeting.map(m => m.adminId).join()}
              apiBase={apiBase}
              googleConnected={meet.google.calendar}
              invite={newMeeting}
              onCancel={() => setNewMeeting(null)}
              onCreated={() => {
                setNewMeeting(null)
                void meet.reload()
              }}
            />
          </div>
        </div>
      </section>
    ) : selected ? (
      <MeetingDetail
        apiBase={apiBase}
        meeting={selected}
        me={team.me}
        members={team.members}
        gmail={meet.google.gmail}
        channel={chats.rows.find(c => c.id === selected.channelId)}
        onBack={() => setMeetingId(null)}
        onCancelled={() => {
          setMeetingId(null)
          void meet.reload()
        }}
        onOpenChat={openChat}
      />
    ) : null
  } else if (view === 'members') {
    const selected = team.members.find(m => m.adminId === memberId) ?? null
    list = <PeopleList members={team.members} me={team.me} loaded={team.loaded} activeId={memberId} onSelect={setMemberId} onMessage={id => void openDm(id)} />
    empty = <ChatEmptyState icon={<Users className="h-7 w-7" />} title="People" body="Pick a teammate to see when they were last online, message them or set up a meeting." />
    open = !!selected
    centre = selected && (
      <MemberProfile
        member={selected}
        me={team.me}
        meetings={meet.meetings}
        onBack={() => setMemberId(null)}
        onMessage={id => void openDm(id)}
        onSchedule={(m: DirectoryMember) => {
          setMeetingId(null)
          setNewMeeting([m])
          onNavigate('meetings')
        }}
        onOpenMeeting={id => {
          setNewMeeting(null)
          setMeetingId(id)
          onNavigate('meetings')
        }}
      />
    )
  } else {
    list = <ChannelList apiBase={apiBase} rows={chats.rows} loaded={chats.loaded} activeId={channelId} me={team.me} people={team.members} compose={compose} onCompose={setCompose} onSelect={id => onNavigate('chat', id)} onCreated={openChat} onOpenMessage={jump} />
    empty = <ChatEmptyState icon={<MessagesSquare className="h-7 w-7" />} title="Team hub" body="Pick a conversation, or start a new one." />
    open = !!channelId
    centre = channelId && (
      <MessageThread
        key={channelId}
        apiBase={apiBase}
        events={events}
        channelId={channelId}
        channel={channel}
        me={team.me}
        members={inChannel}
        infoOpen={infoOpen}
        onBack={() => onNavigate('chat', null)}
        onToggleInfo={() => {
          if (!infoOpen) setInfoMode('details')
          setInfoOpen(o => !o)
        }}
        onPanel={panel}
        onSent={() => void chats.reload()}
        focusId={focus?.channelId === channelId ? focus.messageId : null}
        onFocused={() => setFocus(null)}
        onForward={m => {
          setActing(m)
          panel('forward')
        }}
        onTask={m => {
          setActing(m)
          panel('task')
        }}
        onOpenThread={root => {
          setThreadRoot(root)
          panel('thread')
        }}
      />
    )
    info = channelId && (
      <TeamInfoPane
        apiBase={apiBase}
        events={events}
        channelId={channelId}
        channel={channel}
        me={team.me}
        members={team.members}
        mode={infoMode}
        threadRoot={threadRoot}
        message={acting}
        channels={chats.rows}
        onJump={jump}
        onForwarded={() => void chats.reload()}
        meetings={meet.meetings}
        googleCalendar={meet.google.calendar}
        onMode={m => {
          if (m !== 'thread') setThreadRoot(null)
          setInfoMode(m)
        }}
        onClose={() => {
          setInfoOpen(false)
          setThreadRoot(null)
          setInfoMode('details')
        }}
        onMeetingCreated={() => void meet.reload()}
        onOpenMeeting={id => {
          setMeetingId(id)
          onNavigate('meetings')
        }}
      />
    )
  }

  return (
    <TeamFeaturesContext.Provider value={feat}>
    <RecordCardsProvider apiBase={apiBase} enabled={feat.records}>
    <ChatAppShell
      list={
        <>
          {header}
          {tabs}
          {list}
        </>
      }
      thread={centre}
      empty={empty}
      info={info || undefined}
      open={open}
      infoOpen={infoOpen && view === 'chat'}
    />
    </RecordCardsProvider>
    </TeamFeaturesContext.Provider>
  )
}

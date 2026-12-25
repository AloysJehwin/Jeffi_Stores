'use client'

import { useEffect, useMemo, useState } from 'react'
import { BellOff, Check, MessagesSquare, Search, X } from 'lucide-react'
import { api, useActionToast } from '@/components/admin/kit'
import { useTeamFeatures, type ChannelRow } from './hooks'
import { Marked } from './SearchPane'
import { ChannelAvatar, MemberAvatar } from './TeamAvatar'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { chipCls, firstName, rowTime, seenLabel, softField, type DirectoryMember } from './shared'
import { ChannelListSkeleton } from './TeamHubSkeletons'

export type { ChannelRow } from './hooks'
export type ComposeMode = 'closed' | 'dm' | 'group'
type Filter = 'all' | 'unread' | 'dm' | 'group'
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'dm', label: 'Direct' },
  { id: 'group', label: 'Groups' },
]

export interface ChannelListProps {
  apiBase: string
  rows: ChannelRow[]
  loaded: boolean
  activeId: string | null
  me: string
  people: DirectoryMember[]
  compose: ComposeMode
  onCompose: (mode: ComposeMode) => void
  onSelect: (channelId: string) => void
  /** A DM or group was just made; the host reloads and opens it. */
  onCreated: (channelId: string) => void
  /** A message hit from the search: open its chat there. */
  onOpenMessage?: (channelId: string, messageId: string) => void
}

interface MessageHit {
  message: { id: string; authorName: string; body: string; createdAt: string; attachments?: { name: string }[] }
  channelId: string
  channelName: string
}

function preview(c: ChannelRow, myName: string) {
  const m = c.lastMessage
  if (!m) return 'No messages yet'
  const body = m.body.trim() || 'Attachment'
  if (m.authorName && m.authorName === myName) return `You: ${body}`
  return c.kind === 'group' && m.authorName ? `${firstName(m.authorName)}: ${body}` : body
}

/** Starts a DM, or gathers teammates for a group. Inline under the search, not a modal. */
function ComposePanel({ apiBase, mode, me, people, onCompose, onCreated }: Pick<ChannelListProps, 'apiBase' | 'me' | 'people' | 'onCompose' | 'onCreated'> & { mode: 'dm' | 'group' }) {
  const timeZone = useStoreConfig().region?.timeZone
  const toast = useActionToast()
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)
  const [name, setName] = useState('')
  const [chosen, setChosen] = useState<DirectoryMember[]>([])
  const [busy, setBusy] = useState(false)

  const matches = people
    .filter(p => p.adminId !== me && !chosen.some(c => c.adminId === p.adminId) && `${p.name} ${p.email}`.toLowerCase().includes(q.toLowerCase()))
    .slice(0, 8)

  const choose = async (p: DirectoryMember) => {
    if (mode === 'group') {
      setChosen(c => [...c, p])
      setQ('')
      setHi(0)
      return
    }
    setBusy(true)
    const r = await api<{ channelId: string }>(`${apiBase}/channels`, { method: 'POST', json: { kind: 'dm', memberId: p.adminId } })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error ?? 'Could not open the chat')
    onCreated(r.data.channelId)
  }

  const createGroup = async () => {
    setBusy(true)
    const r = await api<{ channelId: string }>(`${apiBase}/channels`, { method: 'POST', json: { kind: 'group', name, memberIds: chosen.map(c => c.adminId) } })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error ?? 'Could not create the group')
    onCreated(r.data.channelId)
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (matches.length) setHi(i => (i + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (matches[hi]) void choose(matches[hi])
    } else if (e.key === 'Escape') onCompose('closed')
    else if (e.key === 'Backspace' && !q && chosen.length) setChosen(c => c.slice(0, -1))
  }

  return (
    <div className="space-y-2 border-t border-border-default bg-surface-secondary/50 px-3 py-3">
      <div className="flex items-center gap-2">
        <div role="tablist" aria-label="Start" className="inline-flex flex-1 rounded-lg bg-surface-secondary p-0.5 text-xs font-medium">
          {(['dm', 'group'] as const).map(m => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => onCompose(m)} className={`h-7 max-md:h-control flex-1 rounded-md ${mode === m ? 'bg-surface-elevated text-foreground shadow-sm' : 'text-foreground-muted hover:text-foreground'}`}>
              {m === 'dm' ? 'Direct message' : 'Group'}
            </button>
          ))}
        </div>
        <button type="button" aria-label="Close" onClick={() => onCompose('closed')} className="flex h-7 max-md:h-control w-7 max-md:w-control items-center justify-center rounded-full text-foreground-muted hover:bg-surface-secondary">
          <X className="h-4 w-4" />
        </button>
      </div>
      {mode === 'group' && <input aria-label="Group name" className={`${softField} bg-surface`} placeholder="Group name" value={name} onChange={e => setName(e.target.value)} />}
      {chosen.length > 0 && (
        <ul className="flex flex-wrap gap-1.5 max-md:gap-y-2" aria-label="In the group">
          {chosen.map(c => (
            <li key={c.adminId}>
              <button type="button" aria-label={`Remove ${c.name}`} onClick={() => setChosen(x => x.filter(y => y.adminId !== c.adminId))} className="inline-flex h-7 max-md:relative max-md:hit-44 items-center gap-1.5 rounded-full bg-primary-500/10 ps-1 pe-2 text-xs font-medium text-primary-700 hover:bg-primary-500/20 dark:text-primary-300">
                <MemberAvatar name={c.name} id={c.adminId} size="xs" />
                {firstName(c.name)}
                <X className="h-3 w-3" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="relative">
        <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
        <input
          role="combobox"
          aria-expanded
          aria-controls="team-people"
          aria-label="Find a teammate"
          className={`${softField} bg-surface ps-9`}
          placeholder={mode === 'group' ? 'Add teammates' : 'Find a teammate'}
          value={q}
          autoFocus
          onChange={e => {
            setQ(e.target.value)
            setHi(0)
          }}
          onKeyDown={onKey}
        />
      </div>
      <ul id="team-people" role="listbox" aria-label="Teammates" className="max-h-56 overflow-y-auto rounded-lg bg-surface">
        {matches.map((p, i) => (
          <li key={p.adminId} role="option" aria-selected={i === hi}>
            <button type="button" disabled={busy} onClick={() => void choose(p)} onMouseEnter={() => setHi(i)} className={`flex w-full items-center gap-2.5 px-2.5 py-2 max-md:min-h-control text-start ${i === hi ? 'bg-surface-secondary' : ''}`}>
              <MemberAvatar name={p.name} id={p.adminId} online={p.online} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-foreground">{p.name}</span>
                <span className="block truncate text-[11px] text-foreground-muted">{seenLabel(p, timeZone)}</span>
              </span>
            </button>
          </li>
        ))}
        {!matches.length && <li className="px-3 py-2.5 text-xs text-foreground-muted">No one to add</li>}
      </ul>
      {mode === 'group' && (
        <button type="button" disabled={busy || !name.trim() || !chosen.length} onClick={() => void createGroup()} className="inline-flex h-9 max-md:h-control w-full items-center justify-center gap-1.5 rounded-lg bg-primary-500 text-sm font-semibold text-white hover:bg-primary-600 disabled:opacity-50">
          <Check className="h-4 w-4" aria-hidden /> Create group{chosen.length ? ` (${chosen.length + 1})` : ''}
        </button>
      )}
    </div>
  )
}

/** The Chats list: search, filters, the inline new-chat picker and the conversation rows. */
export default function ChannelList(props: ChannelListProps) {
  const timeZone = useStoreConfig().region?.timeZone
  const { rows, loaded, activeId, me, people, compose, onSelect } = props
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const online = useMemo(() => new Set(people.filter(p => p.online).map(p => p.adminId)), [people])
  const myName = people.find(p => p.adminId === me)?.name ?? ''
  const unread = rows.filter(c => c.unread > 0).length
  const features = useTeamFeatures()
  const [hits, setHits] = useState<MessageHit[]>([])
  const term = q.trim()

  // Beyond the chat names: messages that match, from two letters.
  useEffect(() => {
    if (!features.search || term.length < 2) {
      setHits([])
      return
    }
    let live = true
    const t = setTimeout(async () => {
      const r = await api<{ results: MessageHit[] }>(`${props.apiBase}/search?q=${encodeURIComponent(term)}`)
      if (live) setHits(r.ok ? r.data.results ?? [] : [])
    }, 300)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [props.apiBase, term, features.search])

  const shown = rows.filter(c => {
    if (filter === 'unread' && !c.unread && c.id !== activeId) return false
    if ((filter === 'dm' || filter === 'group') && c.kind !== filter) return false
    const s = q.trim().toLowerCase()
    return !s || c.name.toLowerCase().includes(s) || (c.lastMessage?.body ?? '').toLowerCase().includes(s)
  })

  return (
    <nav aria-label="Conversations" className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2 px-3 pb-2 pt-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search conversations" aria-label="Search conversations" className={`${softField} ps-9 pe-8 max-md:pe-11`} />
          {q && (
            <button type="button" aria-label="Clear search" onClick={() => setQ('')} className="absolute end-2 max-md:end-0 top-1/2 flex h-5 w-5 max-md:size-control -translate-y-1/2 items-center justify-center rounded-full text-foreground-muted hover:bg-border-default/60">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 pb-0.5" role="group" aria-label="Filter conversations">
          {FILTERS.map(f => (
            <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)} className={chipCls(filter === f.id)}>
              {f.label}
              {f.id === 'unread' && unread > 0 && <span className="ms-1.5 rounded-full bg-primary-500 px-1.5 text-[10px] font-bold tabular-nums text-white">{unread}</span>}
            </button>
          ))}
        </div>
      </div>
      {compose !== 'closed' && <ComposePanel {...props} mode={compose} />}
      <div className="min-h-0 flex-1 overflow-y-auto border-t border-border-default">
        {!loaded && <ChannelListSkeleton />}
        <ul>
          {shown.map(c => {
            const active = c.id === activeId
            const at = c.lastMessage?.createdAt ?? c.lastMessageAt
            return (
              <li key={c.id} className={`border-b border-border-default/40 ${active ? 'bg-surface-secondary' : 'hover:bg-surface-secondary'}`}>
                <button type="button" aria-current={active ? 'true' : undefined} onClick={() => onSelect(c.id)} className="flex w-full items-center gap-3 px-3 py-2.5 max-md:min-h-control text-start">
                  <ChannelAvatar channel={c} me={me} online={id => online.has(id)} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className={`min-w-0 truncate text-[15px] text-foreground ${c.unread ? 'font-semibold' : 'font-medium'}`}>{c.name}</span>
                      {c.muted && <BellOff className="h-3 w-3 shrink-0 self-center text-foreground-muted" aria-label="Muted" />}
                      {at && <span className={`ms-auto shrink-0 whitespace-nowrap text-xs ${c.unread ? 'font-medium text-primary-600 dark:text-primary-400' : 'text-foreground-muted'}`}>{rowTime(at, timeZone)}</span>}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5">
                      <span className={`min-w-0 flex-1 truncate text-[13px] ${c.unread ? 'text-foreground-secondary' : 'text-foreground-muted'}`}>{preview(c, myName)}</span>
                      {c.unread > 0 && (
                        <span aria-label={`${c.unread} unread`} className="flex h-5 min-w-5 shrink-0 items-center justify-center whitespace-nowrap rounded-full bg-primary-500 px-1.5 text-[11px] font-semibold text-white">
                          {c.unread > 99 ? '99+' : c.unread}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
          {loaded && !rows.length && (
            <li className="p-8 text-center text-sm text-foreground-muted">
              <MessagesSquare className="mx-auto mb-2 h-6 w-6 opacity-50" />
              No conversations yet. Start one with the + button.
            </li>
          )}
          {loaded && rows.length > 0 && !shown.length && !hits.length && <li className="p-6 text-center text-sm text-foreground-muted">No conversations match.</li>}
        </ul>
        {hits.length > 0 && (
          <section aria-label="Messages">
            <h3 className="border-b border-border-default/40 bg-surface-secondary/50 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-foreground-secondary">Messages</h3>
            <ul>
              {hits.map(h => (
                <li key={h.message.id} className="border-b border-border-default/40 hover:bg-surface-secondary">
                  <button type="button" onClick={() => props.onOpenMessage?.(h.channelId, h.message.id)} className="block w-full px-3 py-2 max-md:min-h-control text-start">
                    <span className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{h.channelName}</span>
                      <span className="shrink-0 whitespace-nowrap text-xs text-foreground-muted">{rowTime(h.message.createdAt, timeZone)}</span>
                    </span>
                    <span className="line-clamp-2 break-words text-[13px] text-foreground-muted">
                      {`${firstName(h.message.authorName)}: `}
                      <Marked text={h.message.body || h.message.attachments?.[0]?.name || 'Attachment'} q={term} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </nav>
  )
}

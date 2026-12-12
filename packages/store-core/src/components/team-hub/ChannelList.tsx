'use client'

import { useCallback, useEffect, useState } from 'react'
import { Plus, Users } from 'lucide-react'
import { api, btnGhost, btnPrimary, useActionToast } from '@/components/admin/kit'
import { fieldCls, initials, type TeamBase } from './shared'
import { ChannelListSkeleton } from './TeamHubSkeletons'

export interface ChannelRow {
  id: string
  kind: 'dm' | 'group'
  name: string
  unread: number
  lastMessage: { body: string; authorName: string; createdAt: string } | null
}

export interface ChannelListProps extends TeamBase {
  activeId: string | null
  onSelect: (channelId: string) => void
}

interface Person {
  adminId: string
  name: string
}

// Conversations with unread counts, and an inline picker (no modal) to start a DM or a group.
export default function ChannelList({ apiBase, events, activeId, onSelect }: ChannelListProps) {
  const toast = useActionToast()
  const [rows, setRows] = useState<ChannelRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [people, setPeople] = useState<Person[]>([])
  const [me, setMe] = useState('')
  const [mode, setMode] = useState<'closed' | 'dm' | 'group'>('closed')
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)
  const [name, setName] = useState('')
  const [chosen, setChosen] = useState<Person[]>([])

  const load = useCallback(async () => {
    try {
      const r = await api<{ channels: ChannelRow[] }>(`${apiBase}/channels`)
      if (r.ok) setRows(r.data.channels)
    } finally {
      setLoaded(true)
    }
  }, [apiBase])

  useEffect(() => {
    void load()
    return events(f => (f.type === 'message' || f.type === 'channel' || f.type === 'read' || f.type === 'message_deleted') && void load(), s => s === 'open' && void load())
  }, [events, load])

  useEffect(() => {
    if (mode === 'closed' || people.length) return
    void api<{ members: Person[]; me: string }>(`${apiBase}/members`).then(r => {
      if (!r.ok) return
      setPeople(r.data.members)
      setMe(r.data.me)
    })
  }, [mode, people.length, apiBase])

  const matches = people.filter(p => p.adminId !== me && !chosen.some(c => c.adminId === p.adminId) && p.name.toLowerCase().includes(q.toLowerCase())).slice(0, 8)
  const reset = () => {
    setMode('closed')
    setQ('')
    setName('')
    setChosen([])
    setHi(0)
  }

  const choose = async (p: Person) => {
    if (mode === 'group') {
      setChosen(c => [...c, p])
      setQ('')
      return
    }
    const r = await api<{ channelId: string }>(`${apiBase}/channels`, { method: 'POST', json: { kind: 'dm', memberId: p.adminId } })
    if (!r.ok) return toast.error(r.data.error ?? 'Could not open the chat')
    reset()
    await load()
    onSelect(r.data.channelId)
  }

  const createGroup = async () => {
    const r = await api<{ channelId: string }>(`${apiBase}/channels`, { method: 'POST', json: { kind: 'group', name, memberIds: chosen.map(c => c.adminId) } })
    if (!r.ok) return toast.error(r.data.error ?? 'Could not create the group')
    reset()
    await load()
    onSelect(r.data.channelId)
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (matches.length) setHi(i => (i + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (matches[hi]) void choose(matches[hi])
    } else if (e.key === 'Escape') reset()
  }

  return (
    <nav aria-label="Conversations" className="space-y-2">
      <div className="flex gap-2">
        <button type="button" className={`${btnGhost} flex-1`} onClick={() => (mode === 'dm' ? reset() : setMode('dm'))}>
          <Plus className="h-4 w-4" aria-hidden /> New message
        </button>
        <button type="button" className={btnGhost} aria-label="New group" onClick={() => (mode === 'group' ? reset() : setMode('group'))}>
          <Users className="h-4 w-4" aria-hidden />
        </button>
      </div>
      {mode !== 'closed' && (
        <div className="space-y-2 rounded-lg border border-border-default p-2">
          {mode === 'group' && <input aria-label="Group name" className={fieldCls} placeholder="Group name" value={name} onChange={e => setName(e.target.value)} />}
          {chosen.length > 0 && (
            <ul className="flex flex-wrap gap-1">
              {chosen.map(c => (
                <li key={c.adminId}>
                  <button type="button" className="rounded bg-surface-secondary px-1.5 py-0.5 text-xs" aria-label={`Remove ${c.name}`} onClick={() => setChosen(x => x.filter(y => y.adminId !== c.adminId))}>
                    {c.name} x
                  </button>
                </li>
              ))}
            </ul>
          )}
          <input role="combobox" aria-expanded aria-controls="team-people" aria-label="Find a teammate" className={fieldCls} placeholder="Find a teammate" value={q} autoFocus onChange={e => { setQ(e.target.value); setHi(0) }} onKeyDown={onKey} />
          <ul id="team-people" role="listbox" aria-label="Teammates" className="max-h-48 overflow-auto">
            {matches.map((p, i) => (
              <li key={p.adminId} role="option" aria-selected={i === hi}>
                <button type="button" className={`block w-full rounded px-2 py-1.5 text-left text-sm ${i === hi ? 'bg-surface-secondary' : ''}`} onClick={() => void choose(p)}>
                  {p.name}
                </button>
              </li>
            ))}
            {!matches.length && <li className="px-2 py-1.5 text-xs text-foreground-muted">No one to add</li>}
          </ul>
          {mode === 'group' && (
            <button type="button" className={`${btnPrimary} w-full`} disabled={!name.trim()} onClick={() => void createGroup()}>
              Create group
            </button>
          )}
        </div>
      )}
      {!loaded && <ChannelListSkeleton />}
      <ul className="space-y-0.5">
        {rows.map(c => (
          <li key={c.id}>
            <button type="button" aria-current={c.id === activeId ? 'true' : undefined} onClick={() => onSelect(c.id)} className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left ${c.id === activeId ? 'bg-surface-secondary' : 'hover:bg-surface-secondary'}`}>
              <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-500/15 text-xs font-medium">
                {c.kind === 'group' ? '#' : initials(c.name)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{c.name}</span>
                <span className="block truncate text-xs text-foreground-muted">{c.lastMessage ? `${c.lastMessage.authorName}: ${c.lastMessage.body}` : 'No messages yet'}</span>
              </span>
              {c.unread > 0 && (
                <span aria-label={`${c.unread} unread`} className="rounded-full bg-accent-500 px-1.5 py-0.5 text-[11px] font-medium text-white">
                  {c.unread > 99 ? '99+' : c.unread}
                </span>
              )}
            </button>
          </li>
        ))}
        {loaded && !rows.length && <li className="px-2 py-3 text-sm text-foreground-muted">No conversations yet. Start one above.</li>}
      </ul>
    </nav>
  )
}

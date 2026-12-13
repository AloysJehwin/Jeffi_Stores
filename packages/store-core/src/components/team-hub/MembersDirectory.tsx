'use client'

import { useCallback, useEffect, useState } from 'react'
import { api, btnGhost, useActionToast } from '@/components/admin/kit'
import { fieldCls, initials, type TeamBase } from './shared'
import { MemberRowsSkeleton } from './TeamHubSkeletons'

export interface DirectoryMember {
  adminId: string
  name: string
  email: string
  role: string
  online: boolean
  lastSeenAt: string | null
}

export interface MembersDirectoryProps extends TeamBase {
  /** Called with the DM channel id after "Message" opens one. */
  onOpenChat?: (channelId: string) => void
}

export default function MembersDirectory({ apiBase, events, onOpenChat }: MembersDirectoryProps) {
  const toast = useActionToast()
  const [members, setMembers] = useState<DirectoryMember[]>([])
  const [me, setMe] = useState('')
  const [q, setQ] = useState('')
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await api<{ members: DirectoryMember[]; me: string }>(`${apiBase}/members`)
      if (!r.ok) return toast.error(r.data.error ?? 'Could not load members')
      setMembers(r.data.members)
      setMe(r.data.me)
    } finally {
      setLoaded(true)
    }
  }, [apiBase, toast])

  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), 60_000)
    const off = events(f => {
      if (f.type === 'presence') setMembers(list => list.map(m => (m.adminId === f.adminId ? { ...m, online: !!f.online } : m)))
    }, s => s === 'open' && void load())
    return () => {
      clearInterval(timer)
      off()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, apiBase])

  const message = async (id: string) => {
    const r = await api<{ channelId: string }>(`${apiBase}/channels`, { method: 'POST', json: { kind: 'dm', memberId: id } })
    if (!r.ok) return toast.error(r.data.error ?? 'Could not open the chat')
    onOpenChat?.(r.data.channelId)
  }

  const shown = members.filter(m => `${m.name} ${m.email}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <div className="space-y-3">
      <input aria-label="Search members" className={fieldCls} placeholder="Search members" value={q} onChange={e => setQ(e.target.value)} />
      {!loaded ? <MemberRowsSkeleton /> : (
      <ul className="divide-y divide-border-default rounded-lg border border-border-default">
        {shown.map(m => (
          <li key={m.adminId} className="flex items-center gap-3 px-3 py-2">
            <span aria-hidden className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-500/15 text-xs font-medium">
              {initials(m.name)}
              <span className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-surface ${m.online ? 'bg-green-500' : 'bg-foreground-muted/40'}`} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{m.name}{m.adminId === me ? ' (you)' : ''}</span>
              <span className="block truncate text-xs text-foreground-muted">{m.email} - {m.online ? 'Online' : 'Offline'}</span>
            </span>
            {m.adminId !== me && (
              <button type="button" className={btnGhost} onClick={() => void message(m.adminId)}>
                Message
              </button>
            )}
          </li>
        ))}
        {!shown.length && <li className="px-3 py-4 text-sm text-foreground-muted">No members match.</li>}
      </ul>
      )}
    </div>
  )
}

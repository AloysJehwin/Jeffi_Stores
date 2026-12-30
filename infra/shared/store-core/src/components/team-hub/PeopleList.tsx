'use client'

import { useState } from 'react'
import { MessageCircle, Search, X } from 'lucide-react'
import { MemberAvatar } from './TeamAvatar'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { chipCls, seenLabel, softField, type DirectoryMember } from './shared'
import { MemberRowsSkeleton } from './TeamHubSkeletons'

export interface PeopleListProps {
  members: DirectoryMember[]
  me: string
  loaded: boolean
  activeId: string | null
  onSelect: (adminId: string) => void
  onMessage: (adminId: string) => void
}

/** The People view of the list pane: everyone on the team, online first. */
export default function PeopleList({ members, me, loaded, activeId, onSelect, onMessage }: PeopleListProps) {
  const timeZone = useStoreConfig().region?.timeZone
  const [q, setQ] = useState('')
  const [onlineOnly, setOnlineOnly] = useState(false)
  const online = members.filter(m => m.online).length
  const s = q.trim().toLowerCase()
  const shown = members
    .filter(m => (!onlineOnly || m.online) && (!s || `${m.name} ${m.email}`.toLowerCase().includes(s)))
    .sort((a, b) => Number(b.adminId === me) - Number(a.adminId === me) || Number(b.online) - Number(a.online) || a.name.localeCompare(b.name))

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2 px-3 pb-2 pt-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search members" aria-label="Search members" className={`${softField} ps-9 pe-8 max-md:pe-11`} />
          {q && (
            <button type="button" aria-label="Clear search" onClick={() => setQ('')} className="absolute end-2 max-md:end-0 top-1/2 flex h-5 w-5 max-md:size-control -translate-y-1/2 items-center justify-center rounded-full text-foreground-muted hover:bg-border-default/60">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <div className="flex gap-1.5" role="group" aria-label="Filter members">
          <button type="button" aria-pressed={!onlineOnly} onClick={() => setOnlineOnly(false)} className={chipCls(!onlineOnly)}>
            Everyone <span className="ms-1 tabular-nums opacity-70">{members.length}</span>
          </button>
          <button type="button" aria-pressed={onlineOnly} onClick={() => setOnlineOnly(true)} className={chipCls(onlineOnly)}>
            <span className="me-1.5 h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
            Online <span className="ms-1 tabular-nums opacity-70">{online}</span>
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto border-t border-border-default">
        {!loaded && <MemberRowsSkeleton />}
        <ul>
          {shown.map(m => {
            const self = m.adminId === me
            const active = m.adminId === activeId
            return (
              <li key={m.adminId} className={`group flex items-center border-b border-border-default/40 pe-2 ${active ? 'bg-surface-secondary' : 'hover:bg-surface-secondary'}`}>
                <button type="button" aria-current={active ? 'true' : undefined} onClick={() => onSelect(m.adminId)} className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 max-md:min-h-control text-start">
                  <MemberAvatar name={m.name} id={m.adminId} online={m.online} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium text-foreground">
                      {m.name}
                      {self && <span className="ms-1 text-xs font-normal text-foreground-muted">(you)</span>}
                    </span>
                    <span className={`block truncate text-[13px] ${m.online ? 'text-emerald-600 dark:text-emerald-400' : 'text-foreground-muted'}`}>{seenLabel(m, timeZone)}</span>
                  </span>
                </button>
                {!self && (
                  <button type="button" aria-label={`Message ${m.name}`} title="Message" onClick={() => onMessage(m.adminId)} className="flex h-9 max-md:h-control w-9 max-md:w-control shrink-0 items-center justify-center rounded-full text-primary-600 opacity-70 hover:bg-primary-500/10 group-hover:opacity-100 dark:text-primary-400">
                    <MessageCircle className="h-[18px] w-[18px]" />
                  </button>
                )}
              </li>
            )
          })}
          {loaded && !shown.length && <li className="p-6 text-center text-sm text-foreground-muted">No members match.</li>}
        </ul>
      </div>
    </div>
  )
}

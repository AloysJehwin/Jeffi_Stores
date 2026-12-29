'use client'

import { Fragment, useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { api } from '@/components/admin/kit'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { dayLabel, timeLabel } from '@/components/chat/format'
import type { TeamMessage } from '@/lib/team-hub/types'
import PaneHeader from './PaneHeader'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { softField } from './shared'

interface Result {
  message: TeamMessage
  channelId: string
  channelName: string
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The match in bold. */
export function Marked({ text, q }: { text: string; q: string }) {
  if (!q.trim()) return <>{text}</>
  const parts = text.split(new RegExp(`(${escapeRe(q.trim())})`, 'ig'))
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>{i % 2 ? <mark className="rounded bg-yellow-200/70 px-0.5 text-foreground dark:bg-yellow-500/30">{p}</mark> : p}</Fragment>
      ))}
    </>
  )
}

/** Search messages or files, in this chat or in all of them; a result jumps to its message. */
export default function SearchPane({ apiBase, channelId, onJump, onBack, onClose }: { apiBase: string; channelId: string; onJump: (channelId: string, messageId: string) => void; onBack: () => void; onClose: () => void }) {
  const timeZone = useStoreConfig().region?.timeZone
  const [q, setQ] = useState('')
  const [scope, setScope] = useState<'this' | 'all'>('this')
  const [type, setType] = useState<'messages' | 'files'>('messages')
  const [results, setResults] = useState<Result[] | null>(null)
  const [busy, setBusy] = useState(false)
  const term = q.trim()

  useEffect(() => {
    if (term.length < 2) {
      setResults(null)
      return
    }
    let live = true
    setBusy(true)
    const t = setTimeout(async () => {
      const r = await api<{ results: Result[] }>(`${apiBase}/search?q=${encodeURIComponent(term)}&type=${type}${scope === 'this' ? `&channel=${channelId}` : ''}`)
      if (!live) return
      setResults(r.ok ? r.data.results ?? [] : [])
      setBusy(false)
    }, 250)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [apiBase, term, type, scope, channelId])

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <PaneHeader title="Search" subtitle={scope === 'this' ? 'In this chat' : 'In all your chats'} onBack={onBack} onClose={onClose} />
      <div className="space-y-2.5 border-b border-border-default p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" aria-hidden />
          <input autoFocus aria-label="Search" placeholder="Search" value={q} onChange={e => setQ(e.target.value)} className={`${softField} ps-9`} />
        </div>
        <div className="flex flex-wrap gap-2">
          <SegmentedControl ariaLabel="Where to search" value={scope} onChange={setScope} options={[{ value: 'this', label: 'This chat' }, { value: 'all', label: 'All chats' }]} />
          <SegmentedControl ariaLabel="What to search" value={type} onChange={setType} options={[{ value: 'messages', label: 'Messages' }, { value: 'files', label: 'Files' }]} />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto" aria-live="polite" aria-busy={busy}>
        {results === null ? (
          <p className="p-6 text-center text-xs text-foreground-muted">{term.length === 1 ? 'Keep typing' : 'Type at least two letters.'}</p>
        ) : !results.length ? (
          <p className="p-6 text-center text-xs text-foreground-muted">{busy ? 'Searching' : 'Nothing found.'}</p>
        ) : (
          <ul aria-label="Search results">
            {results.map(r => {
              const names = type === 'files' ? (r.message.attachments ?? []).filter(a => a.name.toLowerCase().includes(term.toLowerCase())).map(a => a.name) : []
              return (
                <li key={r.message.id} className="border-b border-border-default/50">
                  <button type="button" onClick={() => onJump(r.channelId, r.message.id)} className="block w-full px-4 py-2.5 max-md:min-h-control text-start hover:bg-surface-secondary">
                    <span className="flex items-baseline gap-2 text-[11px] text-foreground-muted">
                      <span className="min-w-0 flex-1 truncate font-semibold text-foreground-secondary">{scope === 'all' ? `${r.channelName} · ${r.message.authorName}` : r.message.authorName}</span>
                      <span className="shrink-0">{`${dayLabel(r.message.createdAt, undefined, 'en', undefined, timeZone)}, ${timeLabel(r.message.createdAt, 'en', timeZone)}`}</span>
                    </span>
                    {type === 'files' ? (
                      names.map(n => (
                        <span key={n} className="block truncate text-sm text-foreground">
                          <Marked text={n} q={term} />
                        </span>
                      ))
                    ) : (
                      <span className="line-clamp-2 break-words text-sm text-foreground">
                        <Marked text={r.message.body} q={term} />
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}

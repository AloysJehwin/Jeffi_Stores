'use client'

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Pin, Play } from 'lucide-react'
import { api } from '@/components/admin/kit'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { Sk } from '@/components/admin/kit/skeleton'
import { timeLabel, dayLabel } from '@/components/chat/format'
import type { RecordRef, TeamAttachment } from '@/lib/team-hub/types'
import FileCard from './FileCard'
import { useTeamFeatures } from './hooks'
import MediaViewer from './MediaViewer'
import type { ThreadMessage } from './MessageBubble'
import { RecordCardView } from './RecordCards'
import { recordKey } from './records'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import type { TeamEvents } from './shared'
import TasksList from './TasksList'
import { clockTime } from './upload'

type Tab = 'media' | 'files' | 'records' | 'pinned' | 'tasks'

export interface InfoTabsProps {
  apiBase: string
  events: TeamEvents
  channelId: string
  /** Jump to a message in this conversation. */
  onJump?: (channelId: string, messageId: string) => void
}

interface Item<T> {
  messageId: string
  createdAt: string
  authorName: string
  attachment?: TeamAttachment
  ref?: RecordRef
  extra?: T
}

/** One GET that reloads when a matching realtime frame lands. */
function useLoaded<T>(url: string, events: TeamEvents, channelId: string, reloadOn: string[], pick: (data: any) => T[]) {
  const [rows, setRows] = useState<T[] | null>(null)
  const [error, setError] = useState(false)
  const load = useCallback(async () => {
    const r = await api<any>(url)
    if (r.ok) {
      setRows(pick(r.data))
      setError(false)
    } else setError(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url])
  useEffect(() => {
    setRows(null)
    void load()
    return events(
      f => f.channelId === channelId && reloadOn.includes(f.type) && void load(),
      s => s === 'open' && void load()
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, events, channelId, load])
  return { rows, error }
}

const Empty = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-xs text-foreground-muted">{children}</p>
const Loading = () => (
  <div className="space-y-2" aria-busy="true">
    <Sk className="h-12 w-full rounded-lg" />
    <Sk className="h-12 w-full rounded-lg" />
  </div>
)
const when = (iso: string, timeZone?: string) => `${dayLabel(iso, undefined, 'en', undefined, timeZone)}, ${timeLabel(iso, 'en', timeZone)}`

function MediaTab({ apiBase, events, channelId }: InfoTabsProps) {
  const { rows, error } = useLoaded<Item<never>>(`${apiBase}/channels/${channelId}/media?type=media`, events, channelId, ['message', 'message_deleted', 'cleared'], d => d.items ?? [])
  const [open, setOpen] = useState<number | null>(null)
  const list = useMemo(() => (rows ?? []).filter(r => r.attachment), [rows])
  if (!rows) return error ? <Empty>Could not load media.</Empty> : <Loading />
  if (!list.length) return <Empty>No photos or videos yet.</Empty>
  return (
    <>
      <ul className="grid grid-cols-3 gap-1" aria-label="Photos and videos">
        {list.map((r, i) => {
          const a = r.attachment!
          const video = a.kind === 'video'
          return (
            <li key={`${r.messageId}:${a.key}`}>
              <button type="button" aria-label={`Open ${a.name}`} onClick={() => setOpen(i)} className="relative block aspect-square w-full overflow-hidden rounded-md bg-surface-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-400">
                {video ? <video src={a.url ? `${a.url}#t=0.1` : undefined} preload="metadata" muted playsInline className="h-full w-full bg-black object-cover" /> : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={a.url} alt={a.name} loading="lazy" className="h-full w-full object-cover" />
                )}
                {video && (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/20 text-white">
                    <Play className="h-5 w-5" aria-hidden />
                    {a.duration ? <span className="absolute bottom-0.5 end-1 text-[10px] tabular-nums">{clockTime(a.duration)}</span> : null}
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
      {open !== null && <MediaViewer items={list.map(r => r.attachment!)} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />}
    </>
  )
}

function FilesTab({ apiBase, events, channelId }: InfoTabsProps) {
  const timeZone = useStoreConfig().region?.timeZone
  const { rows, error } = useLoaded<Item<never>>(`${apiBase}/channels/${channelId}/media?type=files`, events, channelId, ['message', 'message_deleted', 'cleared'], d => d.items ?? [])
  if (!rows) return error ? <Empty>Could not load files.</Empty> : <Loading />
  if (!rows.length) return <Empty>No files yet.</Empty>
  return (
    <ul className="space-y-2" aria-label="Files">
      {rows.filter(r => r.attachment).map(r => (
        <li key={`${r.messageId}:${r.attachment!.key}`}>
          <FileCard name={r.attachment!.name} size={r.attachment!.size} type={r.attachment!.type} url={r.attachment!.url} className="w-full" />
          <p className="mt-0.5 px-1 text-[10px] text-foreground-muted">{`${r.authorName} · ${when(r.createdAt, timeZone)}`}</p>
        </li>
      ))}
    </ul>
  )
}

function RecordsTab({ apiBase, events, channelId }: InfoTabsProps) {
  const timeZone = useStoreConfig().region?.timeZone
  const { rows, error } = useLoaded<Item<never>>(`${apiBase}/channels/${channelId}/media?type=records`, events, channelId, ['message', 'message_deleted', 'cleared'], d => d.items ?? [])
  if (!rows) return error ? <Empty>Could not load records.</Empty> : <Loading />
  const seen = new Set<string>()
  const uniq = rows.filter(r => r.ref && !seen.has(recordKey(r.ref)) && seen.add(recordKey(r.ref)))
  if (!uniq.length) return <Empty>No shared records yet.</Empty>
  return (
    <ul className="space-y-2" aria-label="Shared records">
      {uniq.map(r => (
        <li key={recordKey(r.ref!)}>
          <RecordCardView record={r.ref!} />
          <p className="mt-0.5 px-1 text-[10px] text-foreground-muted">{`${r.authorName} · ${when(r.createdAt, timeZone)}`}</p>
        </li>
      ))}
    </ul>
  )
}

function PinnedTab({ apiBase, events, channelId, onJump }: InfoTabsProps) {
  const timeZone = useStoreConfig().region?.timeZone
  const { rows, error } = useLoaded<ThreadMessage>(`${apiBase}/channels/${channelId}/pins`, events, channelId, ['pin', 'message_deleted', 'message_edited', 'cleared'], d => d.messages ?? [])
  if (!rows) return error ? <Empty>Could not load pinned messages.</Empty> : <Loading />
  if (!rows.length) return <Empty>Nothing pinned. Pin a message from its More menu.</Empty>
  return (
    <ul className="space-y-1" aria-label="Pinned messages">
      {rows.map(m => (
        <li key={m.id}>
          <button type="button" onClick={() => onJump?.(channelId, m.id)} className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 max-md:min-h-control text-start hover:bg-surface-secondary">
            <Pin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-500" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[11px] font-semibold text-foreground-secondary">{`${m.authorName} · ${when(m.createdAt, timeZone)}`}</span>
              <span className="line-clamp-2 break-words text-sm text-foreground">{m.body || (m.attachments?.[0] ? m.attachments[0].name : m.records?.length ? 'Shared a record' : 'Message')}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/** Media | Files | Records | Pinned | Tasks of the open conversation, each only when the host turned it on. */
export default function InfoTabs(p: InfoTabsProps) {
  const f = useTeamFeatures()
  const tabs = useMemo(
    () =>
      [
        f.media && { value: 'media' as Tab, label: 'Media' },
        f.media && { value: 'files' as Tab, label: 'Files' },
        f.records && { value: 'records' as Tab, label: 'Records' },
        f.pins && { value: 'pinned' as Tab, label: 'Pinned' },
        f.tasks && { value: 'tasks' as Tab, label: 'Tasks' },
      ].filter(Boolean) as { value: Tab; label: string }[],
    [f.media, f.records, f.pins, f.tasks]
  )
  const [tab, setTab] = useState<Tab | null>(null)
  if (!tabs.length) return null
  const active = tabs.some(t => t.value === tab) ? tab! : tabs[0].value
  return (
    <section className="px-4 py-3" aria-label="Shared in this conversation">
      <SegmentedControl ariaLabel="Shared in this conversation" options={tabs} value={active} onChange={setTab} className="mb-3 w-full" />
      <div aria-live="polite">
        {active === 'media' && <MediaTab {...p} />}
        {active === 'files' && <FilesTab {...p} />}
        {active === 'records' && <RecordsTab {...p} />}
        {active === 'pinned' && <PinnedTab {...p} />}
        {active === 'tasks' && <TasksList apiBase={p.apiBase} events={p.events} channelId={p.channelId} />}
      </div>
    </section>
  )
}

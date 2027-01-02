'use client'

import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import Popover from '@/components/ui/Popover'
import { Ban, Check, CornerUpRight, ListChecks, MessageSquare, MoreHorizontal, Pencil, Pin, PinOff, Trash2, X } from 'lucide-react'
import { fullTimeLabel, timeLabel } from '@/components/chat/format'
import type { AttachmentKind, RecordRef } from '@/lib/team-hub/types'
import { useTeamFeatures } from './hooks'
import MessageAttachments from './MessageAttachments'
import { RecordCardView } from './RecordCards'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import type { MemberLite } from './shared'

export interface ThreadAttachment {
  url: string
  name: string
  type: string
  size: number
  key?: string
  kind?: AttachmentKind
  duration?: number | null
  width?: number | null
  height?: number | null
}

export interface ThreadMessage {
  id: string
  channelId: string
  authorId: string | null
  authorName: string
  body: string
  threadRootId: string | null
  attachments: ThreadAttachment[]
  reactions: Record<string, string[]>
  editedAt: string | null
  deletedAt: string | null
  createdAt: string
  replyCount?: number
  records?: RecordRef[]
  forwarded?: { authorName: string } | null
  pinnedAt?: string | null
  pinnedBy?: string | null
}

// Emoji as escapes: the repo keeps literal emoji out of source.
export const QUICK = ['\u{1F44D}', '\u2705', '\u2764\uFE0F', '\u{1F389}']

const EMPTIED = { body: '', attachments: [], records: [], reactions: {}, pinnedAt: null, pinnedBy: null }

/** A message after it was deleted. */
export const emptied = (m: ThreadMessage): ThreadMessage => ({ ...m, ...EMPTIED, deletedAt: new Date().toISOString() })

/** The list after a chat's content was deleted: nothing left, or without one member's messages (one with replies keeps its place). */
export const afterClear = (list: ThreadMessage[], authorId: string | null): ThreadMessage[] => (authorId ? list.flatMap(m => (m.authorId !== authorId ? [m] : m.replyCount ? [emptied(m)] : [])) : [])

export function mergeById(list: ThreadMessage[], add: ThreadMessage[]): ThreadMessage[] {
  const map = new Map(list.map(m => [m.id, m]))
  for (const m of add) map.set(m.id, m)
  return [...map.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Links and @mentions of known teammates, the rest as plain text. */
function RichBody({ text, names }: { text: string; names: string[] }) {
  const alts = names.filter(Boolean).sort((a, b) => b.length - a.length).map(escapeRe)
  const re = new RegExp(`(https?://[^\\s<]+)${alts.length ? `|@(${alts.join('|')})` : ''}`, 'g')
  const out: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(re)) {
    const at = m.index ?? 0
    if (at > last) out.push(text.slice(last, at))
    if (m[1]) {
      out.push(
        <a key={at} href={m[1]} target="_blank" rel="noopener noreferrer" className="text-primary-700 underline [overflow-wrap:anywhere] dark:text-primary-300">
          {m[1]}
        </a>
      )
    } else {
      out.push(
        <span key={at} className="font-semibold text-primary-700 dark:text-primary-300">
          @{m[2]}
        </span>
      )
    }
    last = at + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return <p className="whitespace-pre-wrap break-words text-sm text-foreground [overflow-wrap:anywhere]">{out.map((x, i) => <Fragment key={i}>{x}</Fragment>)}</p>
}

export interface MessageBubbleProps {
  m: ThreadMessage
  me: string
  members: MemberLite[]
  /** First of a run from one author: shows the name (groups) and the bubble tail. */
  first: boolean
  showName: boolean
  onReact: (id: string, emoji: string) => void
  onThread?: (m: ThreadMessage) => void
  onEdit?: (id: string, body: string) => Promise<boolean>
  onDelete?: (id: string) => void
  onPin?: (m: ThreadMessage, pinned: boolean) => void
  onForward?: (m: ThreadMessage) => void
  onTask?: (m: ThreadMessage) => void
  /** Briefly ringed after a jump to this message. */
  highlight?: boolean
}

const tool = 'flex h-7 max-md:h-control w-7 max-md:w-control items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary [@media(hover:none)]:h-11 [@media(hover:none)]:w-11'
const item = 'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 max-md:min-h-control text-start text-sm text-foreground hover:bg-surface-secondary focus-visible:bg-surface-secondary focus-visible:outline-none'

/** The "More" menu of a message: pin, forward, make task, edit, delete. */
function MoreMenu({ items, end, onOpen }: { items: { label: string; aria: string; icon: ReactNode; danger?: boolean; run: () => void }[]; end: boolean; onOpen: (open: boolean) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLElement>(null)
  const set = (v: boolean) => {
    setOpen(v)
    onOpen(v)
  }
  useEffect(() => {
    if (!open) return
    panel.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      set(false)
      box.current?.querySelector<HTMLElement>('button')?.focus()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const all = [...(panel.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])]
      const i = all.indexOf(document.activeElement as HTMLElement)
      all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus()
    }
  }
  return (
    <div ref={box} className="relative" onKeyDown={onKey}>
      <button ref={btn} type="button" aria-label="More" title="More" aria-haspopup="menu" aria-expanded={open} className={tool} onClick={() => set(!open)}>
        <MoreHorizontal className="h-3.5 w-3.5" aria-hidden />
      </button>
      {open && (
        <Popover ref={panel} open anchor={btn} placement={end ? 'bottom-end' : 'bottom-start'} onDismiss={r => { set(false); if (r === 'escape') btn.current?.focus() }} role="menu" aria-label="Message actions" className="w-44 rounded-xl border border-border-default bg-surface-elevated p-1 shadow-xl">
          {items.map(i => (
            <button
              key={i.label}
              type="button"
              role="menuitem"
              aria-label={i.aria}
              className={`${item} ${i.danger ? 'text-red-600 dark:text-red-400' : ''}`}
              onClick={() => {
                set(false)
                i.run()
              }}
            >
              {i.icon}
              {i.label}
            </button>
          ))}
        </Popover>
      )}
    </div>
  )
}

export default function MessageBubble({ m, me, members, first, showName, onReact, onThread, onEdit, onDelete, onPin, onForward, onTask, highlight = false }: MessageBubbleProps) {
  const timeZone = useStoreConfig().region?.timeZone
  const mine = m.authorId === me
  const features = useTeamFeatures()
  const [menuOpen, setMenuOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(m.body)
  // Touch has no hover: a long press shows the action bar, a tap outside the bubble hides it.
  const [touched, setTouched] = useState(false)
  const press = useRef<ReturnType<typeof setTimeout> | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!touched) return
    const off = (e: TouchEvent) => {
      if (!box.current?.contains(e.target as Node)) setTouched(false)
    }
    document.addEventListener('touchstart', off)
    return () => document.removeEventListener('touchstart', off)
  }, [touched])
  const endPress = () => press.current && clearTimeout(press.current)
  const reactions = Object.entries(m.reactions).filter(([, who]) => who.length)
  const side = mine ? 'justify-end' : 'justify-start'
  const tail = first ? (mine ? 'rounded-se-md' : 'rounded-ss-md') : ''
  const surface = mine ? 'bg-primary-100 dark:bg-primary-900/40' : 'border border-border-default bg-surface-elevated'

  const save = async () => {
    if (!onEdit) return
    if (await onEdit(m.id, draft)) setEditing(false)
  }

  if (m.deletedAt) {
    return (
      <div data-message-id={m.id} data-history-key={m.id} className={`flex ${side} ${first ? 'mt-2' : 'mt-0.5'}`}>
        <div className={`max-w-[82%] rounded-2xl px-2.5 py-1.5 sm:max-w-[70%] ${mine ? 'bg-primary-100/60 dark:bg-primary-900/20' : 'border border-border-default bg-surface-elevated'} ${tail}`}>
          <p className="flex items-center gap-1.5 text-sm italic text-foreground-muted">
            <Ban className="h-3.5 w-3.5" aria-hidden /> This message was deleted
          </p>
          <p className="text-end text-[10px] tabular-nums text-foreground-muted" title={fullTimeLabel(m.createdAt, 'en', timeZone)}>{timeLabel(m.createdAt, 'en', timeZone)}</p>
        </div>
      </div>
    )
  }

  const replies = m.replyCount ?? 0
  const records = features.records ? m.records ?? [] : []
  const pinned = !!m.pinnedAt
  const menu = [
    ...(features.pins && onPin ? [{ label: pinned ? 'Unpin' : 'Pin', aria: pinned ? 'Unpin message' : 'Pin message', icon: pinned ? <PinOff className="h-4 w-4" aria-hidden /> : <Pin className="h-4 w-4" aria-hidden />, run: () => onPin(m, !pinned) }] : []),
    ...(features.forward && onForward ? [{ label: 'Forward', aria: 'Forward message', icon: <CornerUpRight className="h-4 w-4" aria-hidden />, run: () => onForward(m) }] : []),
    ...(features.tasks && onTask ? [{ label: 'Make task', aria: 'Make task', icon: <ListChecks className="h-4 w-4" aria-hidden />, run: () => onTask(m) }] : []),
    ...(mine && onEdit ? [{ label: 'Edit', aria: 'Edit message', icon: <Pencil className="h-4 w-4" aria-hidden />, run: () => { setDraft(m.body); setEditing(true) } }] : []),
    ...((mine || features.moderate) && onDelete ? [{ label: 'Delete', aria: 'Delete message', danger: true, icon: <Trash2 className="h-4 w-4" aria-hidden />, run: () => onDelete(m.id) }] : []),
  ]

  return (
    <div data-message-id={m.id} data-history-key={m.id} className={`group flex ${side} ${first ? 'mt-2' : 'mt-0.5'}`}>
      <div tabIndex={-1} className={`flex min-w-0 max-w-[82%] flex-col outline-none sm:max-w-[70%] ${mine ? 'items-end' : 'items-start'}`}>
      <div
        ref={box}
        className={`relative min-w-0 max-w-full ${reactions.length ? 'mb-3 max-md:mb-5' : ''}`}
        onTouchStart={() => {
          press.current = setTimeout(() => setTouched(true), 450)
        }}
        onTouchEnd={endPress}
        onTouchMove={endPress}
      >
        {/* Hidden, it sits over the message above: it takes no taps until shown. */}
        <div className={`absolute -top-8 z-10 flex items-center gap-0.5 rounded-full border border-border-default bg-surface-elevated px-1 py-0.5 shadow-md transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:-top-14 ${menuOpen || touched ? 'opacity-100' : 'pointer-events-none opacity-0 focus-within:pointer-events-auto group-hover:pointer-events-auto'} ${mine ? 'end-2' : 'start-2'}`}>
          {QUICK.map(e => (
            <button key={e} type="button" aria-label={`React ${e}`} className={`${tool} text-sm`} onClick={() => onReact(m.id, e)}>
              {e}
            </button>
          ))}
          {onThread && (
            <button type="button" aria-label="Reply in thread" title="Reply in thread" className={tool} onClick={() => onThread(m)}>
              <MessageSquare className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
          {menu.length > 0 && <MoreMenu items={menu} end={mine} onOpen={setMenuOpen} />}
        </div>
        <div className={`space-y-1 rounded-2xl px-2.5 py-1.5 transition-shadow ${surface} ${tail} ${highlight ? 'ring-2 ring-primary-400' : ''}`}>
          {showName && !mine && <p className="text-[11px] font-semibold text-primary-700 dark:text-primary-300">{m.authorName}</p>}
          {m.forwarded && (
            <p className="flex items-center gap-1 text-[11px] italic text-foreground-muted">
              <CornerUpRight className="h-3 w-3" aria-hidden />
              Forwarded{m.forwarded.authorName ? <span>{` from ${m.forwarded.authorName}`}</span> : null}
            </p>
          )}
          {m.attachments.length > 0 && <MessageAttachments attachments={m.attachments} />}
          {records.map(r => (
            <RecordCardView key={`${r.kind}:${r.id}`} record={r} className="w-72" />
          ))}
          {editing ? (
            <div className="flex items-center gap-1">
              <input
                aria-label="Edit message"
                autoFocus
                value={draft}
                onChange={e => setDraft(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') void save()
                  if (e.key === 'Escape') setEditing(false)
                }}
                className="h-control min-w-0 flex-1 rounded-lg border border-border-default bg-surface px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary-400"
              />
              <button type="button" aria-label="Save" className={tool} onClick={() => void save()}>
                <Check className="h-4 w-4" />
              </button>
              <button type="button" aria-label="Cancel" className={tool} onClick={() => setEditing(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : (
            m.body && <RichBody text={m.body} names={members.map(x => x.name)} />
          )}
          <div className="-mb-0.5 flex items-center justify-end gap-1">
            {pinned && <Pin className="h-2.5 w-2.5 text-foreground-muted" aria-label="Pinned" />}
            {m.editedAt && <span className="text-[10px] text-foreground-muted">edited</span>}
            <span title={fullTimeLabel(m.createdAt, 'en', timeZone)} className="text-[10px] tabular-nums text-foreground-muted">{timeLabel(m.createdAt, 'en', timeZone)}</span>
          </div>
        </div>
        {reactions.length > 0 && (
          <div className={`absolute -bottom-3 flex gap-1 max-md:gap-2.5 ${mine ? 'end-2' : 'start-2'}`}>
            {reactions.map(([emoji, who]) => (
              <button
                key={emoji}
                type="button"
                aria-pressed={who.includes(me)}
                aria-label={`${emoji} ${who.length}`}
                onClick={() => onReact(m.id, emoji)}
                className={`inline-flex h-6 max-md:relative max-md:hit-44 items-center gap-0.5 rounded-full border px-1.5 text-xs shadow-sm ${who.includes(me) ? 'border-primary-400 bg-primary-50 dark:bg-primary-900/40' : 'border-border-default bg-surface-elevated'}`}
              >
                {emoji}
                {who.length > 1 && <span className="text-[10px] tabular-nums text-foreground-secondary">{who.length}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
      {onThread && replies > 0 && (
        <button type="button" onClick={() => onThread(m)} className="mt-1 flex items-center gap-1 px-1 text-xs font-medium text-primary-600 hover:underline dark:text-primary-400">
          <MessageSquare className="h-3 w-3" aria-hidden />
          <span>{`${replies} ${replies === 1 ? 'reply' : 'replies'}`}</span>
        </button>
      )}
      </div>
    </div>
  )
}

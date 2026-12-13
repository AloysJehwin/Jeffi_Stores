'use client'

import { Fragment, useState, type ReactNode } from 'react'
import { Ban, Check, FileText, MessageSquare, Pencil, Trash2, X } from 'lucide-react'
import { fileSize, fullTimeLabel, timeLabel } from '@/components/chat/format'
import type { MemberLite } from './shared'

export interface ThreadMessage {
  id: string
  channelId: string
  authorId: string | null
  authorName: string
  body: string
  threadRootId: string | null
  attachments: { url: string; name: string; type: string; size: number }[]
  reactions: Record<string, string[]>
  editedAt: string | null
  deletedAt: string | null
  createdAt: string
  replyCount?: number
}

// Emoji as escapes: the repo keeps literal emoji out of source.
export const QUICK = ['\u{1F44D}', '\u2705', '\u2764\uFE0F', '\u{1F389}']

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
}

const tool = 'flex h-7 w-7 items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-secondary'

export default function MessageBubble({ m, me, members, first, showName, onReact, onThread, onEdit, onDelete }: MessageBubbleProps) {
  const mine = m.authorId === me
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(m.body)
  const reactions = Object.entries(m.reactions).filter(([, who]) => who.length)
  const side = mine ? 'justify-end' : 'justify-start'
  const tail = first ? (mine ? 'rounded-tr-md' : 'rounded-tl-md') : ''
  const surface = mine ? 'bg-primary-100 dark:bg-primary-900/40' : 'border border-border-default bg-surface-elevated'

  const save = async () => {
    if (!onEdit) return
    if (await onEdit(m.id, draft)) setEditing(false)
  }

  if (m.deletedAt) {
    return (
      <div className={`flex ${side} ${first ? 'mt-2' : 'mt-0.5'}`}>
        <div className={`max-w-[82%] rounded-2xl px-2.5 py-1.5 sm:max-w-[70%] ${mine ? 'bg-primary-100/60 dark:bg-primary-900/20' : 'border border-border-default bg-surface-elevated'} ${tail}`}>
          <p className="flex items-center gap-1.5 text-sm italic text-foreground-muted">
            <Ban className="h-3.5 w-3.5" aria-hidden /> This message was deleted
          </p>
          <p className="text-right text-[10px] tabular-nums text-foreground-muted" title={fullTimeLabel(m.createdAt)}>{timeLabel(m.createdAt)}</p>
        </div>
      </div>
    )
  }

  const images = m.attachments.filter(a => a.type.startsWith('image/'))
  const files = m.attachments.filter(a => !a.type.startsWith('image/'))
  const replies = m.replyCount ?? 0

  return (
    <div className={`group flex ${side} ${first ? 'mt-2' : 'mt-0.5'}`}>
      <div tabIndex={-1} className={`flex min-w-0 max-w-[82%] flex-col outline-none sm:max-w-[70%] ${mine ? 'items-end' : 'items-start'}`}>
      <div className={`relative min-w-0 max-w-full ${reactions.length ? 'mb-3' : ''}`}>
        <div className={`absolute -top-8 z-10 flex items-center gap-0.5 rounded-full border border-border-default bg-surface-elevated px-1 py-0.5 opacity-0 shadow-md transition-opacity focus-within:opacity-100 group-hover:opacity-100 ${mine ? 'right-2' : 'left-2'}`}>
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
          {mine && onEdit && (
            <button type="button" aria-label="Edit message" title="Edit" className={tool} onClick={() => { setDraft(m.body); setEditing(true) }}>
              <Pencil className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
          {mine && onDelete && (
            <button type="button" aria-label="Delete message" title="Delete" className={`${tool} hover:text-red-600`} onClick={() => onDelete(m.id)}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
        </div>
        <div className={`space-y-1 rounded-2xl px-2.5 py-1.5 ${surface} ${tail}`}>
          {showName && !mine && <p className="text-[11px] font-semibold text-primary-700 dark:text-primary-300">{m.authorName}</p>}
          {images.length > 0 && (
            <div className={`grid gap-1 ${images.length > 1 ? 'grid-cols-2' : ''}`}>
              {images.map(a => (
                <a key={a.url} href={a.url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-xl bg-surface-secondary">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={a.url} alt={a.name} className="max-h-64 w-full object-cover" />
                </a>
              ))}
            </div>
          )}
          {files.map(a => (
            <a key={a.url} href={a.url} target="_blank" rel="noopener noreferrer" className="flex min-w-0 items-center gap-2 rounded-lg bg-surface-secondary/80 px-2 py-1.5 hover:bg-surface-secondary">
              <FileText className="h-5 w-5 shrink-0 text-violet-500" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium text-foreground">{a.name}</span>
                <span className="block text-[10px] text-foreground-muted">{fileSize(a.size)}</span>
              </span>
            </a>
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
                className="h-8 min-w-0 flex-1 rounded-lg border border-border-default bg-surface px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary-400"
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
            {m.editedAt && <span className="text-[10px] text-foreground-muted">edited</span>}
            <span title={fullTimeLabel(m.createdAt)} className="text-[10px] tabular-nums text-foreground-muted">{timeLabel(m.createdAt)}</span>
          </div>
        </div>
        {reactions.length > 0 && (
          <div className={`absolute -bottom-3 flex gap-1 ${mine ? 'right-2' : 'left-2'}`}>
            {reactions.map(([emoji, who]) => (
              <button
                key={emoji}
                type="button"
                aria-pressed={who.includes(me)}
                aria-label={`${emoji} ${who.length}`}
                onClick={() => onReact(m.id, emoji)}
                className={`inline-flex h-6 items-center gap-0.5 rounded-full border px-1.5 text-xs shadow-sm ${who.includes(me) ? 'border-primary-400 bg-primary-50 dark:bg-primary-900/40' : 'border-border-default bg-surface-elevated'}`}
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

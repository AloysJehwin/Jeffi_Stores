'use client'

import { Fragment, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import { useReactFlow, type NodeProps } from '@xyflow/react'
import { Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { StickyNote as Note } from '@controller/lib/outreach/workflows/portable'

export const NOTE_COLORS = ['yellow', 'blue', 'green', 'pink', 'gray'] as const
// Literal class strings so Tailwind sees them.
const COLOR_CLASS: Record<string, string> = {
  yellow: 'border-yellow-300 bg-yellow-100 text-yellow-950 dark:border-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-50',
  blue: 'border-blue-300 bg-blue-100 text-blue-950 dark:border-blue-700 dark:bg-blue-900/40 dark:text-blue-50',
  green: 'border-green-300 bg-green-100 text-green-950 dark:border-green-700 dark:bg-green-900/40 dark:text-green-50',
  pink: 'border-pink-300 bg-pink-100 text-pink-950 dark:border-pink-700 dark:bg-pink-900/40 dark:text-pink-50',
  gray: 'border-slate-300 bg-slate-100 text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-50',
}
const SWATCH: Record<string, string> = { yellow: 'bg-yellow-300', blue: 'bg-blue-300', green: 'bg-green-300', pink: 'bg-pink-300', gray: 'bg-slate-300' }
export const NOTE_SIZES = { S: { width: 180, height: 120 }, M: { width: 260, height: 180 }, L: { width: 380, height: 280 } } as const
export const DEFAULT_NOTE_SIZE = NOTE_SIZES.M
export const MIN_NOTE = { width: 120, height: 80 }

export interface StickyNoteData extends Record<string, unknown> {
  note: Note
  readOnly?: boolean
  onChange?: (id: string, patch: Partial<Pick<Note, 'text' | 'color' | 'size'>>) => void
  onRemove?: (id: string) => void
}

/** A new note, centred at the point. */
export function newNote(taken: Iterable<string>, at: { x: number; y: number }): Note {
  const used = new Set(taken)
  let i = 1
  while (used.has(`note_${i}`)) i++
  return { id: `note_${i}`, text: '', color: 'yellow', position: { x: Math.round(at.x), y: Math.round(at.y) }, size: { ...DEFAULT_NOTE_SIZE } }
}

// ---- a small markdown subset: headings, bullets, **bold**, *italic*, `code`, [text](https://link). Never raw HTML. ----

const INLINE = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g

function inline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) return <code dir="ltr" key={i} className="rounded bg-black/10 px-1 text-[0.9em]">{part.slice(1, -1)}</code>
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) return <em key={i}>{part.slice(1, -1)}</em>
    const link = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(part)
    if (link) return <a key={i} href={link[2]} target="_blank" rel="noreferrer noopener" className="underline">{link[1]}</a>
    return <Fragment key={i}>{part}</Fragment>
  })
}

export function renderNoteMarkdown(text: string): ReactNode {
  const blocks: ReactNode[] = []
  let list: string[] = []
  const flush = () => {
    if (!list.length) return
    blocks.push(<ul key={`l${blocks.length}`} className="ms-4 list-disc">{list.map((t, i) => <li key={i}>{inline(t)}</li>)}</ul>)
    list = []
  }
  for (const line of text.split('\n')) {
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line)
    if (bullet) {
      list.push(bullet[1])
      continue
    }
    flush()
    const h = /^(#{1,3})\s+(.*)$/.exec(line)
    if (h) blocks.push(<p dir="auto" key={blocks.length} className={h[1].length === 1 ? 'text-sm font-bold' : 'text-xs font-bold'}>{inline(h[2])}</p>)
    else if (line.trim()) blocks.push(<p dir="auto" key={blocks.length}>{inline(line)}</p>)
  }
  flush()
  return blocks
}

/** The canvas node for a sticky note: markdown when idle, a text box when selected, colour, size and a drag corner. */
export default function StickyNoteNode({ data, selected }: NodeProps) {
  const d = data as StickyNoteData
  const n = d.note
  const flow = useReactFlow()
  const tw = useTranslations('controller.workflows')
  const [editing, setEditing] = useState(false)
  const drag = useRef<{ x: number; y: number; w: number; h: number } | null>(null)
  const size = n.size ?? DEFAULT_NOTE_SIZE
  const color = COLOR_CLASS[n.color ?? 'yellow'] ?? COLOR_CLASS.yellow
  const editable = !d.readOnly

  function startResize(e: RPointerEvent) {
    if (!editable) return
    e.stopPropagation()
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, w: size.width, h: size.height }
  }
  function moveResize(e: RPointerEvent) {
    const s = drag.current
    if (!s) return
    const zoom = typeof flow.getZoom === 'function' ? flow.getZoom() || 1 : 1
    d.onChange?.(n.id, { size: { width: Math.max(MIN_NOTE.width, Math.round(s.w + (e.clientX - s.x) / zoom)), height: Math.max(MIN_NOTE.height, Math.round(s.h + (e.clientY - s.y) / zoom)) } })
  }

  return (
    <div data-testid={`wf-note-${n.id}`} style={{ width: size.width, height: size.height }} className={`relative flex flex-col rounded-md border p-2 text-xs shadow-sm ${color} ${selected ? 'ring-2 ring-accent-500' : ''}`} onDoubleClick={() => editable && setEditing(true)}>
      {editable && selected && (
        <div className="nodrag absolute -top-8 start-0 flex items-center gap-1 rounded-md border border-border-default bg-surface-elevated px-1.5 py-1 shadow-sm">
          {NOTE_COLORS.map(c => (
            <button key={c} type="button" aria-label={tw('canvas.sticky.colour', { colour: tw(`canvas.sticky.colours.${c}`) })} aria-pressed={(n.color ?? 'yellow') === c} onClick={() => d.onChange?.(n.id, { color: c })} className={`h-4 w-4 rounded-full border border-black/20 ${SWATCH[c]} ${(n.color ?? 'yellow') === c ? 'ring-2 ring-accent-500' : ''}`} />
          ))}
          <span className="mx-1 h-4 w-px bg-border-default" aria-hidden />
          {(Object.keys(NOTE_SIZES) as (keyof typeof NOTE_SIZES)[]).map(k => (
            <button key={k} type="button" aria-label={tw('canvas.sticky.size', { size: k })} onClick={() => d.onChange?.(n.id, { size: { ...NOTE_SIZES[k] } })} className="rounded px-1 text-[10px] font-semibold text-foreground hover:bg-surface-secondary">
              {k}
            </button>
          ))}
          <button type="button" aria-label={tw('canvas.sticky.delete')} onClick={() => d.onRemove?.(n.id)} className="ms-1 rounded p-0.5 text-red-600 hover:bg-surface-secondary dark:text-red-400">
            <Trash2 size={12} aria-hidden />
          </button>
        </div>
      )}
      {editable && (editing || (selected && !n.text)) ? (
        <textarea
          dir="auto"
          aria-label={tw('canvas.sticky.textAria')}
          autoFocus
          value={n.text}
          maxLength={4000}
          placeholder={tw('canvas.sticky.placeholder')}
          onChange={e => d.onChange?.(n.id, { text: e.target.value })}
          onBlur={() => setEditing(false)}
          className="nodrag nowheel nopan h-full w-full flex-1 resize-none bg-transparent outline-none placeholder:opacity-60"
        />
      ) : (
        <div className="min-h-0 flex-1 space-y-1 overflow-hidden break-words">{n.text ? renderNoteMarkdown(n.text) : <span className="opacity-60">{tw('canvas.sticky.empty')}</span>}</div>
      )}
      {editable && selected && <span role="presentation" onPointerDown={startResize} onPointerMove={moveResize} onPointerUp={() => (drag.current = null)} className="nodrag absolute bottom-0 end-0 h-3 w-3 cursor-nwse-resize rounded-ee-md bg-black/20" />}
    </div>
  )
}

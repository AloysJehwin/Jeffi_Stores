'use client'

import { useState } from 'react'
import { Loader2, Plus, SendHorizontal, X } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import type { SupportMessage } from '@/lib/support/types'
import { chatPath, isWindowClosed, WINDOW_CLOSED, wa } from '../api'

// Staff-sent reply buttons (up to 3) or a list (up to 10 rows). Meta's limits are checked here and again on the server.
export const LIMITS = { body: 1024, footer: 60, button: 20, buttons: 3, listButton: 20, rows: 10, rowTitle: 24, rowDesc: 72 }

export const PRESETS: Array<{ label: string; body: string; buttons: string[] }> = [
  { label: 'Confirm / Cancel', body: 'Shall we go ahead?', buttons: ['Confirm', 'Cancel'] },
  { label: 'Yes / No', body: 'Would you like us to proceed?', buttons: ['Yes', 'No'] },
  { label: 'Call me / Message me', body: 'How would you like us to get back to you?', buttons: ['Call me', 'Message me'] },
]

interface Row {
  title: string
  description: string
}

export interface InteractiveDraft {
  type: 'button' | 'list'
  body: string
  footer: string
  buttons: string[]
  listButton: string
  rows: Row[]
}

/** The first thing wrong with the draft, or null. */
export function draftError(d: InteractiveDraft): string | null {
  if (!d.body.trim()) return 'Write the message text.'
  if (d.body.length > LIMITS.body) return `The text is limited to ${LIMITS.body} characters.`
  if (d.type === 'button') {
    const t = d.buttons.map(b => b.trim()).filter(Boolean)
    if (!t.length) return 'Add at least one button.'
    if (new Set(t.map(x => x.toLowerCase())).size !== t.length) return 'Each button needs a different title.'
    return null
  }
  if (!d.listButton.trim()) return 'Name the list button (what the customer taps to open it).'
  const rows = d.rows.filter(r => r.title.trim())
  if (!rows.length) return 'Add at least one row.'
  if (new Set(rows.map(r => r.title.trim().toLowerCase())).size !== rows.length) return 'Each row needs a different title.'
  return null
}

/** The request body for the interactive route. */
export function draftBody(d: InteractiveDraft) {
  const footer = d.footer.trim() || null
  if (d.type === 'button') return { type: 'button', body: d.body.trim(), footer, buttons: d.buttons.map(b => b.trim()).filter(Boolean) }
  return {
    type: 'list',
    body: d.body.trim(),
    footer,
    button: d.listButton.trim(),
    rows: d.rows.filter(r => r.title.trim()).map(r => ({ title: r.title.trim(), description: r.description.trim() || null })),
  }
}

const field = 'w-full min-w-0 rounded-lg border border-border-default bg-surface-elevated px-2.5 py-1.5 text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-400'
const chip = 'h-7 px-2.5 shrink-0 whitespace-nowrap rounded-full border border-border-default text-xs text-foreground-secondary hover:bg-surface-secondary'

export default function InteractivePanel({ chatId, windowOpen, onClose, onSent }: { chatId: string; windowOpen: boolean; onClose: () => void; onSent: (m: SupportMessage) => void }) {
  const toast = useActionToast()
  const [d, setD] = useState<InteractiveDraft>({ type: 'button', body: '', footer: '', buttons: ['', ''], listButton: 'Choose', rows: [{ title: '', description: '' }] })
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<InteractiveDraft>) => setD(x => ({ ...x, ...p }))
  const err = draftError(d)

  const send = async () => {
    if (err || busy) return
    setBusy(true)
    const r = await wa.api(chatPath(chatId, 'interactive'), 'POST', draftBody(d))
    setBusy(false)
    if (!r.ok) {
      toast.error(isWindowClosed(r) ? WINDOW_CLOSED : r.error ?? 'Could not send the message')
      return
    }
    if (r.data?.message) onSent(r.data.message)
    toast.success('Sent')
    onClose()
  }

  return (
    <div role="region" aria-label="Buttons" className="shrink-0 border-t border-border-default bg-surface px-3 py-2.5 space-y-2 max-h-[55vh] overflow-y-auto">
      <div className="flex items-center gap-2">
        <div role="tablist" aria-label="Kind" className="inline-flex rounded-lg bg-surface-secondary p-0.5 text-xs font-medium">
          {(['button', 'list'] as const).map(t => (
            <button key={t} type="button" role="tab" aria-selected={d.type === t} onClick={() => set({ type: t })} className={`px-3 h-6 whitespace-nowrap rounded-md ${d.type === t ? 'bg-surface-elevated text-foreground shadow-sm' : 'text-foreground-muted hover:text-foreground'}`}>
              {t === 'button' ? 'Reply buttons' : 'List'}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <button type="button" onClick={onClose} aria-label="Close buttons" className="h-7 w-7 shrink-0 rounded-full flex items-center justify-center text-foreground-muted hover:bg-surface-secondary">
          <X className="w-4 h-4" />
        </button>
      </div>
      {!windowOpen && <p className="text-xs text-amber-700 dark:text-amber-400">{WINDOW_CLOSED}</p>}
      {d.type === 'button' && (
        <div className="flex gap-1.5 overflow-x-auto" aria-label="Quick fills">
          {PRESETS.map(p => (
            <button key={p.label} type="button" onClick={() => set({ body: d.body.trim() ? d.body : p.body, buttons: p.buttons })} className={chip}>
              {p.label}
            </button>
          ))}
        </div>
      )}
      <label className="block">
        <span className="text-[11px] font-medium text-foreground-secondary">Message</span>
        <textarea value={d.body} maxLength={LIMITS.body} rows={2} onChange={e => set({ body: e.target.value })} placeholder="What do you want to ask?" aria-label="Message text" className={`${field} resize-none`} />
      </label>
      {d.type === 'button' ? (
        <div className="space-y-1.5">
          {d.buttons.map((b, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <input value={b} maxLength={LIMITS.button} onChange={e => set({ buttons: d.buttons.map((x, j) => (j === i ? e.target.value : x)) })} placeholder={`Button ${i + 1}`} aria-label={`Button ${i + 1}`} className={field} />
              {d.buttons.length > 1 && (
                <button type="button" aria-label={`Remove button ${i + 1}`} onClick={() => set({ buttons: d.buttons.filter((_, j) => j !== i) })} className="h-8 w-8 shrink-0 rounded-lg flex items-center justify-center text-foreground-muted hover:bg-surface-secondary">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
          {d.buttons.length < LIMITS.buttons && (
            <button type="button" onClick={() => set({ buttons: [...d.buttons, ''] })} className="inline-flex items-center gap-1 text-xs font-medium text-primary-600 dark:text-primary-400">
              <Plus className="w-3.5 h-3.5" /> Add button
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-1.5">
          <input value={d.listButton} maxLength={LIMITS.listButton} onChange={e => set({ listButton: e.target.value })} placeholder="List button, e.g. Choose" aria-label="List button" className={field} />
          {d.rows.map((r, i) => (
            <div key={i} className="flex items-start gap-1.5">
              <div className="flex-1 min-w-0 space-y-1">
                <input value={r.title} maxLength={LIMITS.rowTitle} onChange={e => set({ rows: d.rows.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} placeholder={`Row ${i + 1}`} aria-label={`Row ${i + 1}`} className={field} />
                <input value={r.description} maxLength={LIMITS.rowDesc} onChange={e => set({ rows: d.rows.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)) })} placeholder="Description (optional)" aria-label={`Row ${i + 1} description`} className={field} />
              </div>
              {d.rows.length > 1 && (
                <button type="button" aria-label={`Remove row ${i + 1}`} onClick={() => set({ rows: d.rows.filter((_, j) => j !== i) })} className="h-8 w-8 shrink-0 rounded-lg flex items-center justify-center text-foreground-muted hover:bg-surface-secondary">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
          {d.rows.length < LIMITS.rows && (
            <button type="button" onClick={() => set({ rows: [...d.rows, { title: '', description: '' }] })} className="inline-flex items-center gap-1 text-xs font-medium text-primary-600 dark:text-primary-400">
              <Plus className="w-3.5 h-3.5" /> Add row
            </button>
          )}
        </div>
      )}
      <input value={d.footer} maxLength={LIMITS.footer} onChange={e => set({ footer: e.target.value })} placeholder="Footer (optional)" aria-label="Footer" className={field} />
      <div className="flex items-center gap-2">
        <p className="flex-1 min-w-0 text-[11px] text-foreground-muted truncate">{err ?? 'Customers tap an option; their choice shows as their reply.'}</p>
        <button type="button" onClick={() => void send()} disabled={!!err || busy || !windowOpen} className="h-8 px-3 shrink-0 whitespace-nowrap rounded-full bg-primary-500 hover:bg-primary-600 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40">
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <SendHorizontal className="w-3.5 h-3.5" />} Send
        </button>
      </div>
    </div>
  )
}

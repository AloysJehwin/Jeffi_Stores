'use client'

import { useState } from 'react'
import { Loader2, Plus, SendHorizontal, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useActionToast } from '@/components/admin/kit/toast'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import type { SupportMessage } from '@/lib/support/types'
import { chatPath, isWindowClosed, wa } from '../api'

// Staff-sent reply buttons (up to 3) or a list (up to 10 rows). Meta's limits are checked here and again on the server.
export const LIMITS = { body: 1024, footer: 60, button: 20, buttons: 3, listButton: 20, rows: 10, rowTitle: 24, rowDesc: 72 }

// body and buttons go to the customer, so they stay as written; the chip label is translated.
// i18n-keys: admin.customers.waThread.interactive.preset.*
export const PRESETS: Array<{ id: 'confirm' | 'yesNo' | 'callBack'; label: string; body: string; buttons: string[] }> = [
  { id: 'confirm', label: 'Confirm / Cancel', body: 'Shall we go ahead?', buttons: ['Confirm', 'Cancel'] }, // i18n-ignore
  { id: 'yesNo', label: 'Yes / No', body: 'Would you like us to proceed?', buttons: ['Yes', 'No'] }, // i18n-ignore
  { id: 'callBack', label: 'Call me / Message me', body: 'How would you like us to get back to you?', buttons: ['Call me', 'Message me'] }, // i18n-ignore
]

const AI_CTX = 'WhatsApp interactive message a store sends to a customer in an open chat (Meta limits apply).'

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

const PROBLEMS = {
  noBody: 'Write the message text.',
  bodyTooLong: `The text is limited to ${LIMITS.body} characters.`,
  noButton: 'Add at least one button.',
  sameButtons: 'Each button needs a different title.',
  noListButton: 'Name the list button (what the customer taps to open it).',
  noRow: 'Add at least one row.',
  sameRows: 'Each row needs a different title.',
}

function draftProblem(d: InteractiveDraft): keyof typeof PROBLEMS | null {
  if (!d.body.trim()) return 'noBody'
  if (d.body.length > LIMITS.body) return 'bodyTooLong'
  if (d.type === 'button') {
    const titles = d.buttons.map(b => b.trim()).filter(Boolean)
    if (!titles.length) return 'noButton'
    if (new Set(titles.map(x => x.toLowerCase())).size !== titles.length) return 'sameButtons'
    return null
  }
  if (!d.listButton.trim()) return 'noListButton'
  const rows = d.rows.filter(r => r.title.trim())
  if (!rows.length) return 'noRow'
  if (new Set(rows.map(r => r.title.trim().toLowerCase())).size !== rows.length) return 'sameRows'
  return null
}

/** The first thing wrong with the draft (in English), or null. */
export function draftError(d: InteractiveDraft): string | null {
  const p = draftProblem(d)
  return p && PROBLEMS[p]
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

// phone-controls: keep (also on the textarea; admin inputs get the control height from globals.css)
const field = 'w-full min-w-0 rounded-lg border border-border-default bg-surface-elevated px-2.5 py-1.5 text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-400'
const chip = 'h-7 px-2.5 shrink-0 whitespace-nowrap rounded-full border border-border-default text-xs text-foreground-secondary hover:bg-surface-secondary max-md:relative max-md:hit-44'

export default function InteractivePanel({ chatId, windowOpen, onClose, onSent }: { chatId: string; windowOpen: boolean; onClose: () => void; onSent: (m: SupportMessage) => void }) {
  const t = useTranslations('admin.customers')
  const toast = useActionToast()
  // The default list button goes to the customer, so it is not translated. i18n-ignore
  const [d, setD] = useState<InteractiveDraft>({ type: 'button', body: '', footer: '', buttons: ['', ''], listButton: 'Choose', rows: [{ title: '', description: '' }] })
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<InteractiveDraft>) => setD(x => ({ ...x, ...p }))
  const problem = draftProblem(d)
  // i18n-keys: admin.customers.waThread.interactive.error.*
  const err = problem ? t(`waThread.interactive.error.${problem}`, { max: String(LIMITS.body) }) : null

  const send = async () => {
    if (err || busy) return
    setBusy(true)
    const r = await wa.api(chatPath(chatId, 'interactive'), 'POST', draftBody(d))
    setBusy(false)
    if (!r.ok) {
      toast.error(isWindowClosed(r) ? t('waThread.windowClosed') : r.error ?? t('waThread.interactive.sendFailed'))
      return
    }
    if (r.data?.message) onSent(r.data.message)
    toast.success(t('waThread.interactive.sent'))
    onClose()
  }

  return (
    <div role="region" aria-label={t('waThread.interactive.region')} className="shrink-0 border-t border-border-default bg-surface px-3 py-2.5 space-y-2 max-h-[55vh] overflow-y-auto">
      <div className="flex items-center gap-2">
        <div role="tablist" aria-label={t('waThread.interactive.kind')} className="inline-flex rounded-lg bg-surface-secondary p-0.5 text-xs font-medium max-md:h-control max-md:p-1">
          {(['button', 'list'] as const).map(k => (
            <button key={k} type="button" role="tab" aria-selected={d.type === k} onClick={() => set({ type: k })} className={`px-3 h-6 max-md:h-full whitespace-nowrap rounded-md max-md:relative max-md:hit-44 ${d.type === k ? 'bg-surface-elevated text-foreground shadow-sm' : 'text-foreground-muted hover:text-foreground'}`}>
              {k === 'button' ? t('waThread.interactive.replyButtons') : t('waThread.interactive.list')}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <button type="button" onClick={onClose} aria-label={t('waThread.interactive.close')} className="h-7 max-md:h-control w-7 max-md:w-control shrink-0 rounded-full flex items-center justify-center text-foreground-muted hover:bg-surface-secondary">
          <X className="w-4 h-4" />
        </button>
      </div>
      {!windowOpen && <p className="text-xs text-amber-700 dark:text-amber-400">{t('waThread.windowClosed')}</p>}
      {d.type === 'button' && (
        <div className="flex gap-1.5 overflow-x-auto max-md:py-2" aria-label={t('waThread.interactive.quickFills')}>
          {PRESETS.map(p => (
            <button key={p.id} type="button" onClick={() => set({ body: d.body.trim() ? d.body : p.body, buttons: p.buttons })} className={chip}>
              {t(`waThread.interactive.preset.${p.id}`)}
            </button>
          ))}
        </div>
      )}
      <label className="block">
        <span className="block text-[11px] font-medium text-foreground-secondary">{t('waThread.interactive.message')}</span>
        <AIEnrichButton fieldLabel={t('waThread.interactive.messageText')} value={d.body} onChange={v => set({ body: v })} scope="customers:write" format="plain" multiline write maxLength={LIMITS.body} context={`${AI_CTX} This is the message text${d.type === 'button' ? `; the customer answers with a button: ${d.buttons.filter(Boolean).join(', ')}` : '; the customer picks a row from a list'}.`}>
          <textarea value={d.body} maxLength={LIMITS.body} rows={2} onChange={e => set({ body: e.target.value })} placeholder={t('waThread.interactive.ask')} aria-label={t('waThread.interactive.messageText')} className={`${field} resize-none`} />
        </AIEnrichButton>
      </label>
      {d.type === 'button' ? (
        <div className="space-y-1.5">
          {d.buttons.map((b, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <div className="relative min-w-0 flex-1">
                <input value={b} maxLength={LIMITS.button} onChange={e => set({ buttons: d.buttons.map((x, j) => (j === i ? e.target.value : x)) })} placeholder={t('waThread.interactive.button', { n: String(i + 1) })} aria-label={t('waThread.interactive.button', { n: String(i + 1) })} className={`${field} pe-9`} />
                <AIEnrichButton placement="in-field" anchorClassName="absolute end-2 top-1/2 -translate-y-1/2" fieldLabel={t('waThread.interactive.button', { n: String(i + 1) })} value={b} onChange={v => set({ buttons: d.buttons.map((x, j) => (j === i ? v : x)) })} scope="customers:write" format="label" write maxLength={LIMITS.button} context={`${AI_CTX} A quick-reply button the customer taps. Message text: ${d.body}. Other buttons: ${d.buttons.filter((x, j) => j !== i && x).join(', ')}.`} />
              </div>
              {d.buttons.length > 1 && (
                <button type="button" aria-label={t('waThread.interactive.removeButton', { n: String(i + 1) })} onClick={() => set({ buttons: d.buttons.filter((_, j) => j !== i) })} className="h-control w-control shrink-0 rounded-lg flex items-center justify-center text-foreground-muted hover:bg-surface-secondary">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
          {d.buttons.length < LIMITS.buttons && (
            <button type="button" onClick={() => set({ buttons: [...d.buttons, ''] })} className="inline-flex items-center gap-1 text-xs font-medium text-primary-600 dark:text-primary-400">
              <Plus className="w-3.5 h-3.5" /> {t('waThread.interactive.addButton')}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-1.5">
          <AIEnrichButton fieldLabel={t('waThread.interactive.listButton')} value={d.listButton} onChange={v => set({ listButton: v })} scope="customers:write" format="label" write maxLength={LIMITS.listButton} context={`${AI_CTX} The button that opens the list of choices. Message text: ${d.body}.`}>
            <input value={d.listButton} maxLength={LIMITS.listButton} onChange={e => set({ listButton: e.target.value })} placeholder={t('waThread.interactive.listButtonPlaceholder')} aria-label={t('waThread.interactive.listButton')} className={`${field} pe-9`} />
          </AIEnrichButton>
          {d.rows.map((r, i) => (
            <div key={i} className="flex items-start gap-1.5">
              <div className="flex-1 min-w-0 space-y-1">
                <AIEnrichButton fieldLabel={t('waThread.interactive.row', { n: String(i + 1) })} value={r.title} onChange={v => set({ rows: d.rows.map((x, j) => (j === i ? { ...x, title: v } : x)) })} scope="customers:write" format="label" write maxLength={LIMITS.rowTitle} context={`${AI_CTX} The title of one choice in a list. Message text: ${d.body}. Other choices: ${d.rows.filter((_, j) => j !== i).map(x => x.title).filter(Boolean).join(', ')}.`}>
                  <input value={r.title} maxLength={LIMITS.rowTitle} onChange={e => set({ rows: d.rows.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} placeholder={t('waThread.interactive.row', { n: String(i + 1) })} aria-label={t('waThread.interactive.row', { n: String(i + 1) })} className={`${field} pe-9`} />
                </AIEnrichButton>
                <AIEnrichButton fieldLabel={t('waThread.interactive.rowDescription', { n: String(i + 1) })} value={r.description} onChange={v => set({ rows: d.rows.map((x, j) => (j === i ? { ...x, description: v } : x)) })} scope="customers:write" format="plain" write maxLength={LIMITS.rowDesc} context={`${AI_CTX} The one-line description under the list choice "${r.title}". Message text: ${d.body}.`}>
                  <input value={r.description} maxLength={LIMITS.rowDesc} onChange={e => set({ rows: d.rows.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)) })} placeholder={t('waThread.interactive.description')} aria-label={t('waThread.interactive.rowDescription', { n: String(i + 1) })} className={`${field} pe-9`} />
                </AIEnrichButton>
              </div>
              {d.rows.length > 1 && (
                <button type="button" aria-label={t('waThread.interactive.removeRow', { n: String(i + 1) })} onClick={() => set({ rows: d.rows.filter((_, j) => j !== i) })} className="h-control w-control shrink-0 rounded-lg flex items-center justify-center text-foreground-muted hover:bg-surface-secondary">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
          {d.rows.length < LIMITS.rows && (
            <button type="button" onClick={() => set({ rows: [...d.rows, { title: '', description: '' }] })} className="inline-flex items-center gap-1 text-xs font-medium text-primary-600 dark:text-primary-400">
              <Plus className="w-3.5 h-3.5" /> {t('waThread.interactive.addRow')}
            </button>
          )}
        </div>
      )}
      <AIEnrichButton fieldLabel={t('waThread.interactive.footer')} value={d.footer} onChange={v => set({ footer: v })} scope="customers:write" format="plain" write maxLength={LIMITS.footer} context={`${AI_CTX} The small grey footer line under the message. Message text: ${d.body}.`}>
        <input value={d.footer} maxLength={LIMITS.footer} onChange={e => set({ footer: e.target.value })} placeholder={t('waThread.interactive.footerPlaceholder')} aria-label={t('waThread.interactive.footer')} className={`${field} pe-9`} />
      </AIEnrichButton>
      <div className="flex items-center gap-2">
        <p className="flex-1 min-w-0 text-[11px] text-foreground-muted truncate">{err ?? t('waThread.interactive.hint')}</p>
        <button type="button" onClick={() => void send()} disabled={!!err || busy || !windowOpen} className="h-control px-3 shrink-0 whitespace-nowrap rounded-full bg-primary-500 hover:bg-primary-600 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40">
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <SendHorizontal className="w-3.5 h-3.5" />} {t('waThread.interactive.send')}
        </button>
      </div>
    </div>
  )
}

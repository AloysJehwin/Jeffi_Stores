'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ExternalLink, FileText, Loader2, Plus, Sparkles, X } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useActionToast } from '@/components/admin/kit/toast'
import { inr } from '@/components/admin/support/ops-api'
import { Btn, Pill, stockText, stockTone } from '@/components/admin/support/ops-ui'
import { closeQuoteDraft, useQuoteDraft } from '@/components/admin/whatsapp/app/quote-draft-store'
import type { CatalogMatch } from '@/lib/support/inbox-types'
import { chatPath, isWindowClosed, WINDOW_CLOSED, wa } from '../thread/api'
import { matchKey, ProductSearchBox } from '../thread/ProductPicker'

interface DraftLine {
  key: string
  text: string
  name: string
  qty: number | null
  unit: string | null
  specs: Record<string, string>
  matches: CatalogMatch[]
  pick: { productId: string; variantId: string | null } | null
  status: 'matched' | 'ambiguous' | 'unmatched'
  /** The file the line was read from; null/absent = the chat's words. */
  source?: string | null
}
interface Draft {
  summary: string
  lines: DraftLine[]
  files?: Array<{ name: string; ok: boolean; note?: string }>
}
interface Line {
  key: string
  text: string
  specs: Record<string, string>
  unit: string | null
  source: string | null
  status: DraftLine['status'] | 'added'
  matches: CatalogMatch[]
  picked: CatalogMatch | null
  qty: number
  changing: boolean
}
interface Created {
  quotationId: string
  number: string
  editUrl: string
  message?: unknown
}

const toLines = (d: Draft): Line[] =>
  d.lines.map(l => {
    const picked = l.pick ? l.matches.find(m => m.productId === l.pick!.productId && (m.variantId ?? null) === (l.pick!.variantId ?? null)) ?? l.matches.find(m => m.productId === l.pick!.productId) ?? null : null
    return { key: l.key, text: l.text || l.name, specs: l.specs ?? {}, unit: l.unit, source: l.source ?? null, status: l.status, matches: l.matches, picked, qty: l.qty && l.qty > 0 ? l.qty : 1, changing: false }
  })

interface Props {
  /** Omit both to follow the quote-draft store. */
  chatId?: string
  messageIds?: string[]
  onClose?: () => void
}

/** AI → Quotation: the AI's lines matched to the catalog, edited here; nothing is created until "Create quotation" is clicked. */
export default function WaQuoteDraftPanel({ chatId: chatProp, messageIds: idsProp, onClose }: Props) {
  const target = useQuoteDraft()
  const chatId = chatProp ?? target?.chatId
  const messageIds = idsProp ?? target?.messageIds
  const idsKey = (messageIds ?? []).join(',')
  const canWrite = useCanWrite('whatsapp')
  const toast = useActionToast()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [summary, setSummary] = useState('')
  const [files, setFiles] = useState<NonNullable<Draft['files']>>([])
  const [lines, setLines] = useState<Line[]>([])
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState<'create' | 'send' | null>(null)
  const [created, setCreated] = useState<(Created & { sent: boolean }) | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    if (!chatId || !idsKey) return
    let dead = false
    setLoading(true)
    setError(null)
    setCreated(null)
    setFormError(null)
    wa.api<Draft>(chatPath(chatId, 'ai/quote-draft'), 'POST', { messageIds: idsKey.split(',') }).then(r => {
      if (dead) return
      setLoading(false)
      if (!r.ok) return setError(r.error ?? 'Could not read the messages')
      setSummary(r.data.summary ?? '')
      setFiles(r.data.files ?? [])
      setLines(toLines(r.data))
    })
    return () => {
      dead = true
    }
  }, [chatId, idsKey])

  const close = useCallback(() => {
    closeQuoteDraft()
    onClose?.()
  }, [onClose])
  const patch = (key: string, p: Partial<Line>) => setLines(ls => ls.map(l => (l.key === key ? { ...l, ...p } : l)))
  const choose = (key: string, m: CatalogMatch) => setLines(ls => ls.map(l => (l.key === key ? { ...l, picked: m, changing: false, matches: l.matches.some(x => matchKey(x) === matchKey(m)) ? l.matches : [m, ...l.matches] } : l)))
  const addLine = (m: CatalogMatch) => setLines(ls => [...ls, { key: `add:${Date.now()}:${ls.length}`, text: m.name, specs: {}, unit: m.unit, source: null, status: 'added', matches: [m], picked: m, qty: 1, changing: false }])

  const unresolved = lines.filter(l => !l.picked).length
  const ready = lines.filter(l => l.picked && l.qty > 0)
  const total = useMemo(() => ready.reduce((s, l) => s + (l.picked?.price ?? 0) * l.qty, 0), [ready])
  const can = canWrite && !busy && ready.length > 0 && unresolved === 0

  const create = async (send: boolean) => {
    if (!chatId || !can) return
    setBusy(send ? 'send' : 'create')
    setFormError(null)
    const r = await wa.api<Created>(chatPath(chatId, 'quotations'), 'POST', {
      items: ready.map(l => ({ productId: l.picked!.productId, variantId: l.picked!.variantId, qty: l.qty })),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      send,
    })
    setBusy(null)
    if (r.ok) {
      setCreated({ ...r.data, sent: !!r.data.message })
      toast.success(send ? `Quotation ${r.data.number} sent` : `Quotation ${r.data.number} created`)
    } else setFormError(isWindowClosed(r) ? `${WINDOW_CLOSED} You can still create the quotation without sending it.` : r.error ?? 'The quotation could not be created')
  }

  if (!chatId || !idsKey) return null
  return (
    <section aria-label="AI quotation draft" className="border-b border-violet-200 dark:border-violet-900/50 bg-violet-50/40 dark:bg-violet-900/10">
      <div className="flex items-center gap-2 px-3 py-2">
        <Sparkles className="w-3.5 h-3.5 text-violet-500" />
        <p className="flex-1 text-xs font-semibold uppercase tracking-wide text-violet-700 dark:text-violet-300">AI → Quotation</p>
        <button type="button" onClick={close} aria-label="Close quotation draft" className="h-7 w-7 rounded-full flex items-center justify-center text-foreground-muted hover:bg-surface-secondary">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="px-3 pb-3 space-y-2.5">
        {loading && (
          <p className="text-xs text-violet-700 dark:text-violet-300 flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading {messageIds!.length === 1 ? 'the message' : `${messageIds!.length} messages`}…
          </p>
        )}
        {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        {created ? (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/60 dark:bg-emerald-900/10 p-3 space-y-1.5">
            <p className="text-sm text-foreground">Quotation <span className="font-semibold">{created.number}</span> {created.sent ? 'created and sent to the customer.' : 'created.'}</p>
            <div className="flex gap-1.5">
              <Btn href={created.editUrl}>
                Open quotation <ExternalLink className="w-3 h-3" />
              </Btn>
              <Btn onClick={close}>Done</Btn>
            </div>
          </div>
        ) : (
          !loading &&
          !error && (
            <>
              {summary && <p className="text-xs text-foreground-secondary"><span className="font-medium text-foreground">Customer wants: </span>{summary}</p>}
              {files.length > 0 && (
                <ul aria-label="Files read" className="space-y-0.5">
                  {files.map((f, i) => (
                    <li key={`${f.name}:${i}`} className="flex items-start gap-1.5 text-[11px] min-w-0">
                      <FileText className="w-3 h-3 mt-0.5 shrink-0 text-foreground-muted" />
                      <span className="min-w-0 break-words text-foreground-secondary">
                        {f.name}
                        {f.ok ? ' read' : <span className="text-amber-700 dark:text-amber-400">{`: ${f.note ?? 'could not be read'}`}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {lines.length === 0 && <p className="text-xs text-foreground-muted">The AI found no products in these messages. Add one below.</p>}
              <ul className="space-y-2">
                {lines.map(l => (
                  <li key={l.key} data-testid="draft-line" className="rounded-xl border border-border-default bg-surface p-2.5 space-y-2">
                    <div className="flex items-start gap-2">
                      <p className="flex-1 min-w-0 text-xs text-foreground break-words">
                        <span className="font-medium">{l.text}</span>
                        {Object.values(l.specs).map(v => (
                          <span key={v} className="text-foreground-muted"> · {v}</span>
                        ))}
                        {l.source && (
                          <span className="block text-[11px] text-violet-700 dark:text-violet-300" data-testid="line-source">
                            From {l.source}
                          </span>
                        )}
                      </p>
                      {l.status !== 'added' && <Pill tone={l.picked ? (l.status === 'matched' ? 'green' : 'amber') : l.status === 'ambiguous' ? 'amber' : 'red'}>{l.picked ? (l.status === 'matched' ? 'Matched' : 'Chosen') : l.status === 'ambiguous' ? 'Choose one' : 'Not found'}</Pill>}
                      <button type="button" onClick={() => setLines(ls => ls.filter(x => x.key !== l.key))} aria-label={`Drop ${l.text}`} title="Drop this line" className="shrink-0 h-6 w-6 rounded-full flex items-center justify-center text-foreground-muted hover:bg-surface-secondary">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {l.picked && !l.changing ? (
                      <div className="flex items-center gap-2">
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-medium text-foreground truncate">{l.picked.name}</span>
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] tabular-nums text-foreground-secondary" title="Catalog price">{inr(l.picked.price)}</span>
                            <Pill tone={stockTone(l.picked.stockStatus)}>{stockText(l.picked.stockStatus, l.picked.stockQty)}</Pill>
                            <button type="button" onClick={() => patch(l.key, { changing: true })} className="text-[11px] font-medium text-primary-600 dark:text-primary-400 hover:underline">Change</button>
                          </span>
                        </span>
                        <label className="shrink-0 text-[11px] text-foreground-muted">
                          Qty{l.unit ? ` (${l.unit})` : ''}
                          <input type="number" min={0.01} step="any" value={l.qty} onChange={e => patch(l.key, { qty: Number(e.target.value) })} aria-label={`Quantity for ${l.picked.name}`} className="mt-0.5 block w-16 h-8 px-2 rounded-lg border border-border-default bg-surface-elevated text-xs text-foreground tabular-nums" />
                        </label>
                        <span className="shrink-0 w-16 text-right text-xs font-semibold tabular-nums text-foreground">{inr(l.picked.price * (l.qty > 0 ? l.qty : 0))}</span>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {l.matches.length > 0 && (
                          <ul role="radiogroup" aria-label={`Matches for ${l.text}`} className="space-y-1">
                            {l.matches.slice(0, 5).map(m => (
                              <li key={matchKey(m)}>
                                <label className="flex items-center gap-2 rounded-lg border border-border-default px-2 py-1.5 cursor-pointer hover:bg-surface-secondary">
                                  <input type="radio" name={`pick-${l.key}`} checked={l.picked ? matchKey(l.picked) === matchKey(m) : false} onChange={() => choose(l.key, m)} aria-label={`Use ${m.name}`} className="accent-primary-500" />
                                  <span className="min-w-0 flex-1 text-xs text-foreground truncate">{m.name}</span>
                                  <span className="text-[11px] tabular-nums text-foreground-secondary">{inr(m.price)}</span>
                                </label>
                              </li>
                            ))}
                          </ul>
                        )}
                        <ProductSearchBox placeholder={l.matches.length ? 'Search another product' : 'Search a product'} onPick={m => choose(l.key, m)} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              <div>
                <p className="text-[11px] font-semibold text-foreground-muted mb-1 flex items-center gap-1"><Plus className="w-3 h-3" /> Add a product</p>
                <ProductSearchBox placeholder="Add a product" onPick={addLine} />
              </div>
              <label className="block text-[11px] text-foreground-muted">
                Notes
                <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} placeholder="Shown on the quotation" className="mt-0.5 w-full rounded-lg border border-border-default bg-surface px-2.5 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary-400" />
              </label>
              <div className="flex items-center justify-between text-xs">
                <span className="text-foreground-muted">Catalog rates, {ready.length} line{ready.length === 1 ? '' : 's'}</span>
                <span className="font-semibold tabular-nums text-foreground">Total {inr(total)}</span>
              </div>
              {unresolved > 0 && <p className="text-[11px] text-amber-700 dark:text-amber-400">Choose a product for each line, or drop it.</p>}
              {!canWrite && <p className="text-[11px] text-foreground-muted">You have read-only access.</p>}
              {formError && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{formError}</p>}
              <div className="flex flex-wrap gap-1.5">
                <Btn busy={busy === 'create'} disabled={!can} onClick={() => void create(false)}>
                  Create quotation
                </Btn>
                <Btn primary busy={busy === 'send'} disabled={!can} onClick={() => void create(true)}>
                  Create & send PDF
                </Btn>
              </div>
            </>
          )
        )}
      </div>
    </section>
  )
}

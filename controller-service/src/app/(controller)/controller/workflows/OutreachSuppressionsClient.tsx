'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Trash2 } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { fieldInputCls } from '@/components/admin/kit/form'
import Toggle from '@/components/ui/Toggle'
import { Dialog } from '@/components/admin/kit/dialog'
import { Card } from '@/components/admin/kit/layout'
import { ListBusy } from '@/components/admin/kit/list-busy'
import { useActionToast } from '@/components/admin/kit/toast'
import type { OutreachSuppression } from '@controller/lib/outreach/types'
import { API } from './shared'
import { useOutreachText } from './outreach-text'
import Ltr from '@/components/ui/Ltr'

export default function OutreachSuppressionsClient() {
  const tx = useTranslations('controller.console')
  const tc = useTranslations('common')
  const text = useOutreachText()
  const canWrite = useCanWrite('ecom_outreach:write')
  const toast = useActionToast()
  const [rows, setRows] = useState<OutreachSuppression[] | null>(null)
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [phone, setPhone] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  // The number being lifted, and whether its suppressed contacts are queued again too.
  const [lifting, setLifting] = useState<OutreachSuppression | null>(null)
  const [restoreToo, setRestoreToo] = useState(true)
  const [loading, setLoading] = useState(true)
  // Only the latest search lands: a slow answer for older text never replaces a newer one.
  const seq = useRef(0)

  const load = useCallback(async (search: string) => {
    const id = ++seq.current
    setLoading(true)
    const { ok, data } = await api<{ rows: OutreachSuppression[]; total: number }>(`${API}/suppressions${search ? `?q=${encodeURIComponent(search)}` : ''}`)
    if (id !== seq.current) return
    setLoading(false)
    if (!ok) return setError(data.error || tx('outreach.suppressions.loadFailed'))
    setError(null)
    setRows(data.rows)
    setTotal(data.total)
  }, [tx])

  useEffect(() => {
    const t = setTimeout(() => load(q.trim()), 250)
    return () => clearTimeout(t)
  }, [q, load])

  async function add() {
    setBusy(true)
    const { ok, data } = await api(`${API}/suppressions`, { method: 'POST', json: { phone: phone.trim(), ...(reason.trim() ? { reason: reason.trim() } : {}) } })
    setBusy(false)
    if (!ok) return toast.error(data.error || tx('outreach.suppressions.addFailed'))
    toast.success(tx('outreach.suppressions.added'))
    setPhone('')
    setReason('')
    load(q.trim())
  }

  async function remove(r: OutreachSuppression, restore: boolean) {
    setBusy(true)
    const { ok, data } = await api<{ restored?: number }>(`${API}/suppressions`, { method: 'DELETE', json: { phone: r.phone, restore } })
    setBusy(false)
    setLifting(null)
    if (!ok) return toast.error(data.error || tx('outreach.suppressions.removeFailed'))
    const n = data.restored ?? 0
    toast.success(n ? tx('outreach.suppressions.liftedQueued', { count: n }) : tx('outreach.suppressions.lifted'))
    load(q.trim())
  }

  const askRemove = (r: OutreachSuppression) => {
    setRestoreToo(true)
    setLifting(r)
  }

  return (
    <div className="space-y-5 max-md:space-y-4">
      <Card title={tx('outreach.suppressions.addTitle')} hint={tx('outreach.suppressions.addHint')}>
        <div className="flex flex-col sm:flex-row gap-3">
          <input aria-label={tx('outreach.suppressions.phone')} className={`${fieldInputCls} sm:w-56 sm:shrink-0`} placeholder="+91 98765 43210" value={phone} disabled={!canWrite} onChange={e => setPhone(e.target.value)} />
          <input aria-label={tx('outreach.suppressions.reason')} className={fieldInputCls} placeholder={tx('outreach.suppressions.reasonOptional')} value={reason} disabled={!canWrite} onChange={e => setReason(e.target.value)} />
          <button type="button" className={btnPrimary} disabled={!canWrite || busy || !phone.trim()} onClick={add}>
            {tx('outreach.suppressions.suppress')}
          </button>
        </div>
      </Card>

      <input aria-label={tx('outreach.suppressions.search')} className={`${fieldInputCls} sm:max-w-sm`} placeholder={tx('outreach.suppressions.searchPlaceholder')} value={q} onChange={e => setQ(e.target.value)} />
      {error && <p className="break-words text-sm text-red-600 dark:text-red-400">{error}</p>}
      <ListBusy nav={false} busy={loading} dim={!!rows}>
        {!rows && !error && <div className="h-32 rounded-xl border border-border-default bg-surface-elevated animate-pulse" />}
        {rows && !rows.length && <div className="rounded-xl border border-border-default bg-surface-elevated p-6 max-md:p-4 text-center text-sm text-foreground-muted">{tx('outreach.suppressions.empty')}</div>}
        {rows && !!rows.length && (
          <div className="rounded-xl border border-border-default bg-surface-elevated">
            <div className="px-4 py-2 text-xs text-foreground-muted border-b border-border-default">{tx('outreach.suppressions.total', { count: total.toLocaleString('en-IN') })}</div>
            <ul className="divide-y divide-border-default/60">
              {rows.map(r => (
                <li key={r.phone} className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-foreground tabular-nums"><Ltr>{r.phone}</Ltr></div>
                    <div className="text-xs text-foreground-muted truncate" title={r.reason || undefined}>
                      {r.reason || tx('outreach.suppressions.noReason')} · {r.source || tx('outreach.suppressions.unknownSource')} · {text.when(r.created_at)}
                      {!!r.contacts && ` · ${tx('outreach.suppressions.contactCount', { count: r.contacts })}`}
                    </div>
                  </div>
                  {canWrite && <IconButton icon={Trash2} label={tx('outreach.suppressions.remove')} variant="danger" onClick={() => askRemove(r)} />}
                </li>
              ))}
            </ul>
          </div>
        )}
      </ListBusy>

      <Dialog
        open={!!lifting}
        onClose={() => setLifting(null)}
        title={tx('outreach.suppressions.liftTitle')}
        size="sm"
        footer={
          <>
            <button type="button" className={btnGhost} onClick={() => setLifting(null)}>
              {tc('actions.cancel')}
            </button>
            <button type="button" className={btnPrimary} disabled={busy} onClick={() => lifting && remove(lifting, restoreToo && !!lifting.contacts)}>
              {tc('actions.remove')}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-foreground-secondary">
          <p>
            {tx.rich('outreach.suppressions.liftBody', {
              phone: lifting?.phone ?? '',
              b: chunks => <span className="font-medium text-foreground tabular-nums">{chunks}</span>,
            })}
          </p>
          {!!lifting?.contacts && (
            <div className="flex min-h-8 items-center">
              <Toggle checked={restoreToo} onChange={setRestoreToo} label={tx('outreach.suppressions.restoreToo', { count: lifting.contacts })} />
            </div>
          )}
        </div>
      </Dialog>
    </div>
  )
}

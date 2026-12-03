'use client'

import { useCallback, useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, btnGhost, btnPrimary, inputCls, when } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import type { OutreachSuppression } from '@controller/lib/outreach/types'
import { API } from './shared'

export default function OutreachSuppressionsClient() {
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

  const load = useCallback(async (search: string) => {
    const { ok, data } = await api<{ rows: OutreachSuppression[]; total: number }>(`${API}/suppressions${search ? `?q=${encodeURIComponent(search)}` : ''}`)
    if (!ok) return setError(data.error || 'Could not load the suppression list')
    setError(null)
    setRows(data.rows)
    setTotal(data.total)
  }, [])

  useEffect(() => {
    const t = setTimeout(() => load(q.trim()), 250)
    return () => clearTimeout(t)
  }, [q, load])

  async function add() {
    setBusy(true)
    const { ok, data } = await api(`${API}/suppressions`, { method: 'POST', json: { phone: phone.trim(), ...(reason.trim() ? { reason: reason.trim() } : {}) } })
    setBusy(false)
    if (!ok) return toast.error(data.error || 'Could not suppress that number')
    toast.success('Number suppressed')
    setPhone('')
    setReason('')
    load(q.trim())
  }

  async function remove(r: OutreachSuppression, restore: boolean) {
    setBusy(true)
    const { ok, data } = await api<{ restored?: number }>(`${API}/suppressions`, { method: 'DELETE', json: { phone: r.phone, restore } })
    setBusy(false)
    setLifting(null)
    if (!ok) return toast.error(data.error || 'Could not remove it')
    const n = data.restored ?? 0
    toast.success(n ? `Suppression lifted; ${n} contact${n === 1 ? '' : 's'} queued again` : 'Suppression lifted')
    load(q.trim())
  }

  const askRemove = (r: OutreachSuppression) => {
    setRestoreToo(true)
    setLifting(r)
  }

  return (
    <div className="space-y-5">
      <Card title="Add a number" hint="Suppressed numbers are never called or messaged. Live contacts on the number move to Suppressed.">
        <div className="flex flex-col sm:flex-row gap-3">
          <input aria-label="Phone" className={`${inputCls} sm:w-56 sm:shrink-0`} placeholder="+91 98765 43210" value={phone} disabled={!canWrite} onChange={e => setPhone(e.target.value)} />
          <input aria-label="Reason" className={inputCls} placeholder="Reason (optional)" value={reason} disabled={!canWrite} onChange={e => setReason(e.target.value)} />
          <button type="button" className={btnPrimary} disabled={!canWrite || busy || !phone.trim()} onClick={add}>
            Suppress
          </button>
        </div>
      </Card>

      <input aria-label="Search suppressions" className={`${inputCls} sm:max-w-sm`} placeholder="Search by number or reason" value={q} onChange={e => setQ(e.target.value)} />
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      {!rows && !error && <div className="h-32 rounded-xl border border-border-default bg-surface-elevated animate-pulse" />}
      {rows && !rows.length && <div className="rounded-xl border border-border-default bg-surface-elevated p-6 text-center text-sm text-foreground-muted">No suppressed numbers.</div>}
      {rows && !!rows.length && (
        <div className="rounded-xl border border-border-default bg-surface-elevated">
          <div className="px-4 py-2 text-xs text-foreground-muted border-b border-border-default">{total.toLocaleString('en-IN')} suppressed</div>
          <ul className="divide-y divide-border-default/60">
            {rows.map(r => (
              <li key={r.phone} className="px-4 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium text-foreground tabular-nums">{r.phone}</div>
                  <div className="text-xs text-foreground-muted truncate" title={r.reason || undefined}>
                    {r.reason || 'No reason'} · {r.source || 'unknown'} · {when(r.created_at)}
                    {!!r.contacts && ` · ${r.contacts} suppressed contact${r.contacts === 1 ? '' : 's'}`}
                  </div>
                </div>
                {canWrite && <IconButton icon={Trash2} label="Remove suppression" variant="danger" size="sm" onClick={() => askRemove(r)} />}
              </li>
            ))}
          </ul>
        </div>
      )}

      <Dialog
        open={!!lifting}
        onClose={() => setLifting(null)}
        title="Remove from the suppression list?"
        size="sm"
        footer={
          <>
            <button type="button" className={btnGhost} onClick={() => setLifting(null)}>
              Cancel
            </button>
            <button type="button" className={btnPrimary} disabled={busy} onClick={() => lifting && remove(lifting, restoreToo && !!lifting.contacts)}>
              Remove
            </button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-foreground-secondary">
          <p>
            <span className="font-medium text-foreground tabular-nums">{lifting?.phone}</span> can be called and messaged again. Only do this if they asked
            to hear from us again.
          </p>
          {!!lifting?.contacts && (
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5" checked={restoreToo} onChange={e => setRestoreToo(e.target.checked)} />
              <span>
                Also queue its {lifting.contacts} suppressed contact{lifting.contacts === 1 ? '' : 's'} again (numbers on the DND registry stay out)
              </span>
            </label>
          )}
        </div>
      </Dialog>
    </div>
  )
}

'use client'

import { useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { ActionButton, useActionToast } from '@/components/admin/kit'

type ReconcileRow = { awb: string; billedAmount: number }

// Delhivery's billing export is a plain CSV. Find the AWB column and the final-charge column by
// header name (the panel labels vary), then pull those two per row. Anything unparseable is dropped.
function parseBillingCsv(text: string): ReconcileRow[] {
  const lines = text.split(/\r?\n/).filter(l => l.trim() !== '')
  if (lines.length < 2) return []
  const split = (line: string) => line.split(',').map(c => c.trim().replace(/^"|"$/g, ''))
  const header = split(lines[0]).map(h => h.toLowerCase())
  const awbCol = header.findIndex(h => h.includes('waybill') || h.includes('awb'))
  const amtCol = header.findIndex(
    h => h.includes('total') || h.includes('charged amount') || h.includes('amount') || h.includes('billed')
  )
  if (awbCol < 0 || amtCol < 0) return []
  const rows: ReconcileRow[] = []
  for (const line of lines.slice(1)) {
    const cells = split(line)
    const awb = (cells[awbCol] || '').trim()
    const billedAmount = Number((cells[amtCol] || '').replace(/[^0-9.\-]/g, ''))
    if (awb && Number.isFinite(billedAmount) && billedAmount >= 0) rows.push({ awb, billedAmount })
  }
  return rows
}

// Platform-admin true-up of a tenant wallet against the platform Delhivery account's billing CSV.
export default function BillingReconcile({ tenantId }: { tenantId: string }) {
  const t = useTranslations('controller.console')
  const [period, setPeriod] = useState('')
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const toast = useActionToast()
  const setMsg = (r: { ok: boolean; text: string } | null) => r && toast.result(r)
  const [summary, setSummary] = useState<Record<string, number> | null>(null)

  const reconcile = async (file: File) => {
    setBusy(true)
    setMsg(null)
    setSummary(null)
    try {
      const rows = parseBillingCsv(await file.text())
      if (rows.length === 0) {
        setMsg({ ok: false, text: t('walletAdmin.reconcile.noRows') })
        return
      }
      const res = await fetch(`/api/admin/ecom/${tenantId}/wallet/reconcile-billing`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ period: period.trim(), rows }),
      })
      const data = await res.json()
      if (!res.ok) {
        setMsg({ ok: false, text: data.error || t('walletAdmin.reconcile.failed') })
        return
      }
      setSummary(data.summary || {})
      setMsg({ ok: true, text: t('walletAdmin.reconcile.done', { count: rows.length, period: String(data.period) }) })
    } catch {
      setMsg({ ok: false, text: t('walletAdmin.reconcile.csvError') })
    } finally {
      setBusy(false)
    }
  }

  const ready = /^\d{4}-\d{2}$/.test(period.trim())

  return (
    <div className="space-y-3">
      <p className="text-xs text-foreground-muted">
        {t('walletAdmin.reconcile.intro')}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={period}
          onChange={e => setPeriod(e.target.value)}
          type="text"
          placeholder={t('walletAdmin.reconcile.periodPlaceholder')}
          aria-label={t('walletAdmin.reconcile.periodLabel')}
          className="field-md w-full sm:w-56 border border-border-default bg-surface-elevated text-foreground placeholder:text-foreground-muted"
        />
        <ActionButton variant="primary" action={{ label: busy ? t('walletAdmin.reconcile.reconciling') : t('walletAdmin.reconcile.upload'), icon: Upload, busy, disabled: !ready, onClick: () => file.current?.click() }} />
        <input
          ref={file}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          disabled={busy || !ready}
          onChange={e => {
            const f = e.target.files?.[0]
            if (f) reconcile(f)
            e.target.value = ''
          }}
        />
      </div>
      {summary && (
        <div className="flex flex-wrap gap-3 text-xs text-foreground-secondary">
          {/* i18n-keys: controller.console.walletAdmin.reconcile.outcomes.* */}
          {Object.entries(summary).map(([k, v]) => (
            <span key={k} className="capitalize">
              <span className="font-medium text-foreground">{v}</span> {t.has(`walletAdmin.reconcile.outcomes.${k}`) ? t(`walletAdmin.reconcile.outcomes.${k}`) : k}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

'use client'

import { useEffect, useState } from 'react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, btnPrimary, inputCls } from '@/components/admin/kit/core'
import { useActionToast } from '@/components/admin/kit/toast'

export type MarginKind = 'ai' | 'shipping'

const COPY: Record<MarginKind, { title: string; text: string }> = {
  ai: {
    title: 'AI margin',
    text: "Every AI call is charged to the store's wallet at our real cost (exact model, cache use, live USD rate) plus this margin. The price list's cost column is only used to estimate a call before it runs and to price cache hits.",
  },
  shipping: {
    title: 'Shipping margin',
    text: "Delhivery's charge for each shipment plus this margin, for every store.",
  },
}

/** One platform margin (percent over cost), loaded and saved through the margins API. onChange reports the loaded/saved value. */
export default function MarginCard({ kind, onChange }: { kind: MarginKind; onChange?: (pct: number) => void }) {
  const canWrite = useCanWrite('ecom_billing:write')
  const toast = useActionToast()
  const [saved, setSaved] = useState<number | null>(null)
  const [value, setValue] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    api<Record<MarginKind, number>>('/api/admin/ecom/margins').then(({ ok, data }) => {
      if (!ok) return toast.error(data.error || 'Could not load the margins')
      setSaved(data[kind])
      setValue(String(data[kind]))
      onChange?.(data[kind])
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind])

  const n = value === '' ? NaN : Number(value)
  const valid = Number.isFinite(n) && n >= 0 && n <= 1000
  const shown = valid ? n : saved
  const dirty = valid && n !== saved

  async function save() {
    setSaving(true)
    const { ok, data } = await api<Record<MarginKind, number>>('/api/admin/ecom/margins', { method: 'PUT', json: { kind, marginPct: n } })
    setSaving(false)
    if (!ok) return toast.error(data.error || 'Could not save the margin')
    setSaved(data[kind])
    setValue(String(data[kind]))
    onChange?.(data[kind])
    toast.success(`${COPY[kind].title} saved`)
  }

  return (
    <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5 space-y-3 min-w-0">
      <div>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{COPY[kind].title}</h2>
        <p className="mt-1 text-xs text-foreground-muted">{COPY[kind].text}</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 min-w-0">
          <span className="text-xs font-medium text-foreground-secondary">Margin (%)</span>
          <input
            className={`${inputCls} !w-32`}
            type="number"
            min={0}
            max={1000}
            step="1"
            value={value}
            disabled={!canWrite || saved == null}
            onChange={e => setValue(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && dirty && !saving && save()}
          />
        </label>
        <span className="pb-2 text-sm font-medium text-foreground tabular-nums">{shown == null ? '' : `${Math.round((1 + shown / 100) * 100) / 100}× cost`}</span>
        {canWrite && (
          <button type="button" className={btnPrimary} disabled={!dirty || saving} onClick={save}>
            {saving ? 'Saving…' : 'Save margin'}
          </button>
        )}
      </div>
      {!valid && value !== '' && <p className="text-xs text-red-600">Enter a percentage from 0 to 1000.</p>}
    </div>
  )
}

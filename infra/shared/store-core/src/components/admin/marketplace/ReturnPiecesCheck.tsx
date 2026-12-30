'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ClipboardCheck } from 'lucide-react'
import { api, btnPrimary } from '@/components/admin/channels/ui'
import { fieldInputCls } from '@/components/admin/kit'
import { useActionToast } from '@/components/admin/kit/toast'
import { consoleApiBase } from '@/lib/marketplace/channels'

export interface ReturnLine {
  lineId: string
  label: string
  quantity: number
}

/** A return checked piece by piece: per line how many came back good and how many bad. All good passes QC (stock
 * back once); any bad piece records QC failed and the marketplace hears each piece. */
export default function ReturnPiecesCheck({ channel, returnId, lines, allBad = false, onDone }: { channel: string; returnId: string; lines: ReturnLine[]; allBad?: boolean; onDone?: () => void }) {
  const t = useTranslations('admin.marketing')
  const toast = useActionToast()
  const [counts, setCounts] = useState<Record<string, { good: number; bad: number }>>(() => Object.fromEntries(lines.map(l => [l.lineId, allBad ? { good: 0, bad: l.quantity } : { good: l.quantity, bad: 0 }])))
  const [remarks, setRemarks] = useState('')
  const [busy, setBusy] = useState(false)

  const set = (lineId: string, k: 'good' | 'bad', v: string, max: number) => {
    const n = Math.max(0, Math.min(max, Math.floor(Number(v) || 0)))
    setCounts(c => ({ ...c, [lineId]: { ...c[lineId], [k]: n } }))
  }
  const pieces = lines.map(l => ({ lineId: l.lineId, good: counts[l.lineId]?.good ?? 0, bad: counts[l.lineId]?.bad ?? 0 }))
  const over = lines.some(l => (counts[l.lineId]?.good ?? 0) + (counts[l.lineId]?.bad ?? 0) > l.quantity)
  const none = pieces.every(p => p.good + p.bad === 0)
  const anyBad = pieces.some(p => p.bad > 0)

  const submit = async () => {
    setBusy(true)
    const r = await api(`${consoleApiBase(channel)}/returns/action`, {
      method: 'POST',
      json: { id: returnId, action: anyBad ? 'qc_fail' : 'qc_pass', pieces: pieces.map(p => ({ ...p, ...(remarks.trim() ? { remarks: remarks.trim() } : {}) })), ...(remarks.trim() ? { note: remarks.trim() } : {}) },
    })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error || t('marketplace.common.requestFailed'))
    toast.success(r.data.message || t('marketplace.returnPieces.saved'))
    onDone?.()
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-foreground-muted">{t('marketplace.returnPieces.intro')}</p>
      <div className="space-y-2">
        {lines.map(l => (
          <div key={l.lineId} className="grid grid-cols-[1fr_auto_auto] items-end gap-2">
            <p className="min-w-0 truncate text-sm text-foreground">
              {l.label} <span className="text-xs text-foreground-muted">× {l.quantity}</span>
            </p>
            <label className="block w-20 text-xs text-foreground-muted">
              <span className="block">{t('marketplace.returnPieces.good')}</span>
              <input className={`${fieldInputCls} mt-1`} type="number" min={0} max={l.quantity} inputMode="numeric" value={counts[l.lineId]?.good ?? 0} onChange={e => set(l.lineId, 'good', e.target.value, l.quantity)} />
            </label>
            <label className="block w-20 text-xs text-foreground-muted">
              <span className="block">{t('marketplace.returnPieces.bad')}</span>
              <input className={`${fieldInputCls} mt-1`} type="number" min={0} max={l.quantity} inputMode="numeric" value={counts[l.lineId]?.bad ?? 0} onChange={e => set(l.lineId, 'bad', e.target.value, l.quantity)} />
            </label>
          </div>
        ))}
      </div>
      <label className="block text-xs text-foreground-muted">
        <span className="block">{t('marketplace.returnPieces.remarks')}</span>
        <input className={`${fieldInputCls} mt-1`} maxLength={200} value={remarks} onChange={e => setRemarks(e.target.value)} />
      </label>
      {over && <p className="text-xs text-red-600">{t('marketplace.returnPieces.tooMany')}</p>}
      <button type="button" className={btnPrimary} disabled={busy || over || none} onClick={submit}>
        <ClipboardCheck className="h-4 w-4" /> {busy ? t('marketplace.common.working') : anyBad ? t('marketplace.returnPieces.saveBad') : t('marketplace.returnPieces.saveGood')}
      </button>
    </div>
  )
}

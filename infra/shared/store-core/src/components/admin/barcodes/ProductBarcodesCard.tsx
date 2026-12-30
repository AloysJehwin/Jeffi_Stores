'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { Badge, FormButton, api, useActionToast } from '@/components/admin/kit'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import type { CandidateView } from '@/lib/gtin-sync/candidates'
import type { Stray } from '@/lib/gtin-sync/product'
import type { Unit } from '@/lib/gtin-sync/types'
import SourceBadge from './SourceBadge'

type UnitRow = Unit & { candidates: CandidateView[] }
interface Payload {
  units: UnitRow[]
  strays: Stray[]
}

// i18n-keys: admin.commerce.barcodes.candidate.reason.*
/** The product's barcodes: one row per sellable unit, with Amazon's pending matches under it. */
export default function ProductBarcodesCard({ productId }: { productId: string }) {
  const t = useTranslations('admin.commerce')
  const canWrite = useCanWrite('products:write')
  const toast = useActionToast()
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const base = `/api/admin/products/${productId}/barcodes`

  // Quiet: a failed read keeps the rows shown.
  const load = useCallback(async (quiet = false) => {
    const r = await api<Payload>(base).catch(() => null)
    if (r?.ok) {
      setData(r.data)
      setError(false)
    } else if (!quiet) setError(true)
  }, [base])
  useEffect(() => {
    load()
  }, [load])
  useLiveRefresh(() => void load(true))

  async function find() {
    setBusy(true)
    const r = await api<any>(base, { method: 'POST' })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error || t('barcodes.failed'))
    if (r.data.inline) {
      const c = r.data.counts
      toast.success(t('barcodes.find.result', { safe: formatNumber(c.safe), review: formatNumber(c.review), notFound: formatNumber(c.notFound), errors: formatNumber(c.errors) }))
    } else toast.success(t('barcodes.find.queued'))
    await load(true)
  }

  async function decide(c: CandidateView, action: 'confirm' | 'reject') {
    const r = await api<any>(base, { method: 'PATCH', json: { candidateId: c.id, action } })
    if (!r.ok) return toast.error(r.data.error || t('barcodes.failed'))
    toast.success(t(action === 'confirm' ? 'barcodes.candidate.confirmed' : 'barcodes.candidate.rejected'))
    await load(true)
  }

  if (error) return <p className="text-sm text-foreground-muted">{t('barcodes.failed')}</p>
  if (!data) return <p className="text-sm text-foreground-muted">{t('barcodes.loading')}</p>

  return (
    <div className="space-y-3">
      {data.strays.map(s => (
        <p key={s.id} className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-sm text-foreground-secondary">
          {t(s.level === 'product' ? 'barcodes.strayProduct' : 'barcodes.strayVariant', { gtin: s.gtin, label: s.label, n: formatNumber(s.children) })}
        </p>
      ))}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-start text-xs uppercase tracking-wide text-foreground-muted">
              <th className="py-1.5 pe-3 font-medium">{t('barcodes.unit.variation')}</th>
              <th className="py-1.5 pe-3 font-medium">{t('barcodes.unit.sku')}</th>
              <th className="py-1.5 pe-3 font-medium">{t('barcodes.unit.part')}</th>
              <th className="py-1.5 pe-3 font-medium">{t('barcodes.unit.gtin')}</th>
              <th className="py-1.5 font-medium">{t('barcodes.unit.asin')}</th>
            </tr>
          </thead>
          <tbody>
            {data.units.map(u => (
              <UnitRows key={u.key} u={u} canWrite={canWrite} onDecide={decide} />
            ))}
          </tbody>
        </table>
      </div>
      {!data.units.length && <p className="text-sm text-foreground-muted">{t('barcodes.noUnits')}</p>}
      {canWrite && (
        <FormButton type="button" variant="secondary" pending={busy} pendingLabel={t('barcodes.find.finding')} onClick={find}>
          {t('barcodes.find.button')}
        </FormButton>
      )}
    </div>
  )
}

function UnitRows({ u, canWrite, onDecide }: { u: UnitRow; canWrite: boolean; onDecide: (c: CandidateView, a: 'confirm' | 'reject') => void }) {
  const t = useTranslations('admin.commerce')
  return (
    <>
      <tr className="border-t border-border-default align-top">
        <td className="py-2 pe-3">{u.label || t('barcodes.unit.whole')}</td>
        <td className="py-2 pe-3 font-mono text-xs">{u.sku ?? '-'}</td>
        <td className="py-2 pe-3 font-mono text-xs">{u.part ?? '-'}</td>
        <td className="py-2 pe-3">
          {u.gtin ? (
            <span className="inline-flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-xs">{u.gtin}</span>
              <SourceBadge source={u.gtinSource} />
            </span>
          ) : (
            <span className="text-foreground-muted">{t('barcodes.unit.none')}</span>
          )}
        </td>
        <td className="py-2 font-mono text-xs">{u.asin ?? '-'}</td>
      </tr>
      {u.candidates.map(c => (
        <tr key={c.id} className="bg-surface-secondary/40">
          <td colSpan={5} className="px-3 py-2">
            <div className="flex flex-wrap items-center gap-3">
              {c.imageUrl && (
                // Amazon's catalogue image, shown as is.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.imageUrl} alt="" className="h-12 w-12 rounded object-contain" />
              )}
              <div className="min-w-0 flex-1 text-xs text-foreground-secondary">
                <p className="break-words text-sm font-medium text-foreground">{c.title ?? c.asin}</p>
                <p>{[c.brand, c.part, c.asin].filter(Boolean).join(' · ')}</p>
                <p className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={c.reason === 'name_match' ? 'amber' : 'blue'}>{t(`barcodes.candidate.reason.${c.reason}`)}</Badge>
                  <span>{c.ean ? t('barcodes.candidate.wouldSet', { ean: c.ean }) : t('barcodes.candidate.noEan')}</span>
                </p>
              </div>
              {canWrite && (
                <div className="flex gap-2">
                  <FormButton type="button" onClick={() => onDecide(c, 'confirm')}>
                    {t('barcodes.candidate.confirm')}
                  </FormButton>
                  <FormButton type="button" variant="secondary" onClick={() => onDecide(c, 'reject')}>
                    {t('barcodes.candidate.reject')}
                  </FormButton>
                </div>
              )}
            </div>
          </td>
        </tr>
      ))}
    </>
  )
}

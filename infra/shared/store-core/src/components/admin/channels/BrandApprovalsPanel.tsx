'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ExternalLink, ShieldCheck } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { Section, api, btnGhost, inputCls, when, type Col } from '@/components/admin/kit/core'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { StatusBadge, type StatusMap } from '@/components/admin/kit/status'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { ErrorState } from '@/components/admin/kit/states'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { channelScopes, sharedRouteSpecs } from '@/lib/marketplace/channels'
import type { MarketplaceChannel } from '@/lib/marketplace/types'

export type BrandChannel = 'gmc' | 'amazon' | 'meta_ads' | MarketplaceChannel
type ApprovalStatus = 'approved' | 'pending' | 'not_approved'

export interface BrandApproval {
  brandId: string
  brandName: string
  productCount: number
  status: ApprovalStatus | null
  allowed: boolean
  source: 'manual' | 'amazon_restrictions' | null
  note: string | null
  approvalUrl: string | null
  /** Amazon granted the brand a GTIN exemption (per brand and category, in Seller Central). */
  gtinExempt?: boolean
  checkedAt: string | null
  updatedBy: string | null
  updatedAt: string | null
}

interface Payload {
  channel: BrandChannel
  requiresApproval: boolean
  brands: BrandApproval[]
}

interface CheckResult {
  checked: number
  approved: number
  notApproved: number
  manualKept: number
  noAsin: number
  errors: Array<{ brand: string; error: string }>
}

const WRITE_SCOPE = {
  gmc: 'merchant_sync:write',
  amazon: 'amazon:write',
  myntra: 'myntra:write',
  ajio: 'ajio:write',
  flipkart: 'flipkart:write',
  meta_ads: 'meta_ads:write',
  ...Object.fromEntries(sharedRouteSpecs().map(c => [c.id, channelScopes(c.id).write])),
} as Record<BrandChannel, string>

const SHARED_NAMES = Object.fromEntries(sharedRouteSpecs().map(c => [c.id, c.name]))
export const BRAND_CHANNEL_NAME = { gmc: 'Google', amazon: 'Amazon', myntra: 'Myntra', ajio: 'AJIO', flipkart: 'Flipkart', meta_ads: 'the Meta catalogue', ...SHARED_NAMES } as Record<BrandChannel, string>
const SHORT_NAME = { gmc: 'Google', amazon: 'Amazon', myntra: 'Myntra', ajio: 'AJIO', flipkart: 'Flipkart', meta_ads: 'Meta', ...SHARED_NAMES } as Record<BrandChannel, string>

/** Which brands may be pushed to a sales channel, with a per-brand status control. */
export default function BrandApprovalsPanel({ channel }: { channel: BrandChannel }) {
  const t = useTranslations('admin.customers')
  const name = channel === 'meta_ads' ? t('channels.brands.metaCatalogue') : BRAND_CHANNEL_NAME[channel]
  const short = SHORT_NAME[channel]
  const statusMap: StatusMap = {
    approved: { label: t('channels.brands.status.approved'), tone: 'green' },
    pending: { label: t('channels.brands.status.pending'), tone: 'amber' },
    not_approved: { label: t('channels.brands.status.not_approved'), tone: 'red' },
  }
  const statusOptions = [
    { value: '', label: t('channels.brands.noDecision') },
    { value: 'approved', label: t('channels.brands.status.approved') },
    { value: 'pending', label: t('channels.brands.status.pending') },
    { value: 'not_approved', label: t('channels.brands.status.not_approved') },
  ]
  const base = `/api/admin/channels/${channel}/brand-approvals`
  const canWrite = useCanWrite(WRITE_SCOPE[channel])
  const toast = useActionToast()
  const [data, setData] = useState<Payload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [blockedOnly, setBlockedOnly] = useState(false)
  const [saving, setSaving] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [check, setCheck] = useState<CheckResult | null>(null)

  const load = useCallback(async (quiet = false) => {
    const r = await api<Payload>(base)
    if (r.ok) {
      setData(r.data)
      setError(null)
    } else if (!quiet) setError(r.data.error || t('channels.brands.loadFailed'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base])

  useEffect(() => {
    load()
  }, [load])
  useLiveRefresh(() => void load(true).catch(() => {}))

  const requires = !!data?.requiresApproval
  const blockedCount = data?.brands.filter(b => !b.allowed).length ?? 0

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase()
    return (data?.brands ?? []).filter(b => (!blockedOnly || !b.allowed) && (!term || b.brandName.toLowerCase().includes(term)))
  }, [data, q, blockedOnly])

  async function setStatus(b: BrandApproval, value: string) {
    const status = (value || null) as ApprovalStatus | null
    if (status === b.status) return
    setSaving(b.brandId)
    const r = await api(base, { method: 'PUT', json: { brandId: b.brandId, status, note: b.source === 'manual' && b.note ? b.note : undefined } })
    setSaving(null)
    if (!r.ok) {
      toast.error(r.data.error || t('channels.brands.saveFailed'))
      return
    }
    // i18n-keys: admin.customers.channels.brands.saved.*
    toast.success(t(`channels.brands.saved.${status ?? 'cleared'}`, { brand: b.brandName }))
    load()
  }

  async function setExempt(b: BrandApproval, gtinExempt: boolean) {
    setSaving(b.brandId)
    const r = await api(base, { method: 'PUT', json: { brandId: b.brandId, gtinExempt } })
    setSaving(null)
    if (!r.ok) {
      toast.error(r.data.error || t('channels.brands.saveFailed'))
      return
    }
    toast.success(t(gtinExempt ? 'channels.brands.gtinExemptSaved' : 'channels.brands.gtinExemptCleared', { brand: b.brandName }))
    load()
  }

  async function runCheck() {
    setChecking(true)
    const r = await api<CheckResult & { ok: boolean }>(`${base}/check`, { method: 'POST', json: {} })
    setChecking(false)
    if (!r.ok) {
      toast.error(r.data.error || t('channels.brands.checkFailed'))
      return
    }
    setCheck(r.data)
    if (r.data.errors?.length) toast.warning(t('channels.brands.checkedErrors', { checked: String(r.data.checked), count: r.data.errors.length, n: String(r.data.errors.length) }))
    else toast.success(t('channels.brands.checkedToast', { count: r.data.checked, n: String(r.data.checked) }))
    load()
  }

  const statusBadge = (b: BrandApproval) =>
    b.status ? (
      <StatusBadge status={b.status} map={statusMap} title={b.note} />
    ) : (
      <StatusBadge
        status="none"
        map={{ none: { label: requires ? t('channels.brands.noDecisionBlocked') : t('channels.brands.noDecision'), tone: requires ? 'red' : 'muted' } }}
        title={requires ? t('channels.brands.notPushed', { channel: name }) : t('channels.brands.pushedUnless', { channel: name })}
      />
    )

  const setBy = (b: BrandApproval) =>
    b.source === 'amazon_restrictions' ? (
      <span className="text-xs text-foreground-secondary">{t('channels.brands.checkedAt', { time: when(b.checkedAt) })}</span>
    ) : b.source === 'manual' ? (
      <span className="text-xs text-foreground-secondary">
        {b.updatedBy ? t('channels.brands.byHandBy', { name: b.updatedBy, time: when(b.updatedAt) }) : t('channels.brands.byHand', { time: when(b.updatedAt) })}
      </span>
    ) : (
      <span className="text-xs text-foreground-muted">-</span>
    )

  const cols: Col<BrandApproval>[] = [
    {
      key: 'brand',
      label: t('channels.brands.col.brand'),
      sort: b => b.brandName.toLowerCase(),
      render: b => (
        <div className="min-w-0 max-w-xs">
          <p className="truncate text-foreground" title={b.brandName}>{b.brandName}</p>
          {b.note && <p className="line-clamp-2 whitespace-normal text-xs text-foreground-muted" title={b.note}>{b.note}</p>}
        </div>
      ),
    },
    { key: 'products', label: t('channels.brands.col.products'), num: true, sort: b => b.productCount, render: b => formatNumber(b.productCount) },
    { key: 'status', label: t('channels.brands.col.status'), sort: b => (b.allowed ? 1 : 0), render: statusBadge },
    { key: 'set', label: t('channels.brands.col.set'), render: setBy },
    {
      key: 'action',
      label: '',
      render: b => (
        <div className="flex flex-wrap items-center gap-2">
          {canWrite && (
            <AdminSelect
              xs
              className="w-36"
              value={b.status ?? ''}
              options={statusOptions}
              disabled={saving === b.brandId}
              onChange={v => setStatus(b, v)}
            />
          )}
          {channel === 'amazon' && canWrite && (
            <label className="inline-flex items-center gap-1.5 text-xs text-foreground-secondary" title={t('channels.brands.gtinExemptHint')}>
              <input
                type="checkbox"
                checked={!!b.gtinExempt}
                disabled={saving === b.brandId}
                onChange={e => setExempt(b, e.target.checked)}
                className="h-3.5 w-3.5 rounded border-border-secondary"
              />
              {t('channels.brands.gtinExempt')}
            </label>
          )}
          {channel === 'amazon' && !canWrite && b.gtinExempt && <span className="text-xs text-foreground-secondary">{t('channels.brands.gtinExempt')}</span>}
          {b.approvalUrl && (
            <a href={b.approvalUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-accent-600 hover:underline dark:text-accent-400">
              {t('channels.brands.requestOn', { channel: short })}
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      ),
    },
  ]

  const action =
    channel === 'amazon' && canWrite ? (
      <button type="button" className={btnGhost} disabled={checking} onClick={runCheck}>
        <ShieldCheck className="h-4 w-4" />
        {checking ? t('channels.brands.checking') : t('channels.brands.check')}
      </button>
    ) : undefined

  return (
    <Section title={t('channels.brands.title')} action={action}>
      <div className="space-y-3">
        <p className="text-xs text-foreground-muted">
          {requires ? t('channels.brands.requires', { channel: short }) : t('channels.brands.optional', { channel: name })}
          {data ? ` ${t('channels.brands.heldBack', { count: blockedCount, blocked: formatNumber(blockedCount), total: formatNumber(data.brands.length) })}` : ''}
        </p>

        {checking && <p className="text-xs text-foreground-muted">{t('channels.brands.asking')}</p>}
        {check && !checking && (
          <div className="rounded-lg border border-border-default bg-surface-secondary/40 p-3 text-xs text-foreground-secondary space-y-1">
            <p>
              {t('channels.brands.summary', { count: check.checked, n: String(check.checked), approved: String(check.approved), notApproved: String(check.notApproved) })}
              {check.manualKept ? ` ${t('channels.brands.manualKept', { count: check.manualKept, n: String(check.manualKept) })}` : ''}
              {check.noAsin ? ` ${t('channels.brands.noAsin', { count: check.noAsin, n: String(check.noAsin) })}` : ''}
            </p>
            {check.errors?.length > 0 && (
              <details>
                <summary className="cursor-pointer text-red-600 dark:text-red-400">{t('channels.brands.notChecked', { count: check.errors.length, n: String(check.errors.length) })}</summary>
                <ul className="mt-1 space-y-0.5">
                  {check.errors.map((e, i) => (
                    <li key={`${e.brand}-${i}`} className="[overflow-wrap:anywhere]">
                      <span className="font-medium text-foreground">{e.brand}</span>: {e.error}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={t('channels.brands.search')} className={`${inputCls} sm:w-64`} />
          <label className="inline-flex items-center gap-2 text-sm text-foreground-secondary">
            <input type="checkbox" checked={blockedOnly} onChange={e => setBlockedOnly(e.target.checked)} className="h-4 w-4 rounded border-border-secondary" />
            {t('channels.brands.blockedOnly')}
          </label>
        </div>

        {error ? (
          <ErrorState body={error} />
        ) : !data ? (
          <LoadingLines lines={5} />
        ) : (
          <Table rows={rows} cols={cols} rowKey={b => b.brandId} noun={t('channels.brands.noun')} empty={data.brands.length ? t('channels.brands.noMatch') : t('channels.brands.none')} />
        )}
      </div>
    </Section>
  )
}

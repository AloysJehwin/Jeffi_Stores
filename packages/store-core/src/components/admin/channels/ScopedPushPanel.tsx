'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { MultiSelect, type Option } from '@/components/ui/Select'
import { api, btnGhost, btnPrimary, type Col } from '@/components/admin/kit/core'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { StatusBadge } from '@/components/admin/kit/status'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { countSyncErrorItems, type MerchantSyncError } from '@/lib/merchant/sync-errors'
import type { BrandApproval } from './BrandApprovalsPanel'

type PushChannel = 'gmc' | 'amazon'

export interface ScopedPushResult {
  mode?: 'scoped' | 'full'
  synced?: number
  deleted?: number
  skipped?: number
  errors?: MerchantSyncError[]
  finishedAt?: string
}

interface DryRunRow {
  productId: string
  sku: string
  name: string
  brand: string
  strategy: 'offer-only' | 'create'
  asin: string | null
  listable: boolean | null
  postable: boolean | null
  blockReason?: string
}
interface DryRunReport {
  scanned: number
  offerOnly: number
  create: number
  postable: number
  blocked: number
  rows: DryRunRow[]
  truncated: boolean
}

interface Category {
  id: string
  name: string
  parent_category_id: string | null
}

const NAME: Record<PushChannel, string> = { gmc: 'Google', amazon: 'Amazon' }

/** Category options labelled with their path ("Parent › Child"), parents first. */
function categoryOptions(cats: Category[]): Option<string>[] {
  const byId = new Map(cats.map(c => [c.id, c]))
  const path = (c: Category, seen = new Set<string>()): string => {
    const parent = c.parent_category_id ? byId.get(c.parent_category_id) : null
    if (!parent || seen.has(parent.id)) return c.name
    seen.add(c.id)
    return `${path(parent, seen)} › ${c.name}`
  }
  return cats.map(c => ({ value: c.id, label: path(c) })).sort((a, b) => a.label.localeCompare(b.label))
}

type T = ReturnType<typeof useTranslations<'admin.customers'>>

const dryCols = (t: T): Col<DryRunRow>[] => [
  { key: 'sku', label: t('channels.push.col.sku'), sort: r => r.sku, render: r => <span className="font-mono text-xs">{r.sku}</span> },
  { key: 'name', label: t('channels.push.col.product'), sort: r => r.name, render: r => <span className="block max-w-xs truncate" title={r.name}>{r.name}</span> },
  { key: 'brand', label: t('channels.push.col.brand'), sort: r => r.brand, render: r => r.brand || '-' },
  { key: 'match', label: t('channels.push.col.match'), render: r => (r.strategy === 'offer-only' ? t('channels.push.existingAsin', { asin: r.asin ?? '' }) : t('channels.push.newListing')) },
  {
    key: 'result',
    label: t('channels.push.col.result'),
    sort: r => (r.postable ? 2 : r.postable === null ? 1 : 0),
    render: r =>
      r.postable ? (
        <StatusBadge status="ok" map={{ ok: { label: t('channels.push.wouldPost'), tone: 'green' } }} />
      ) : (
        <span className="inline-flex items-center gap-2">
          <StatusBadge status="no" map={{ no: { label: r.postable === null ? t('channels.push.unknown') : t('channels.push.blocked'), tone: r.postable === null ? 'muted' : 'red' } }} />
          {r.blockReason && <span className="block max-w-xs truncate text-xs text-foreground-secondary" title={r.blockReason}>{r.blockReason}</span>}
        </span>
      ),
  },
]

/** Push only some brands or categories to Google / Amazon (Amazon also dry-runs the same selection). */
export default function ScopedPushPanel({
  channel,
  endpoint,
  writeScope,
  dryRun = false,
  running = false,
  onPushed,
  onRunning,
}: {
  channel: PushChannel
  endpoint: string
  writeScope: string
  dryRun?: boolean
  running?: boolean
  onPushed?: (result: ScopedPushResult) => void
  onRunning?: () => void
}) {
  const t = useTranslations('admin.customers')
  const name = NAME[channel]
  const canWrite = useCanWrite(writeScope)
  const toast = useActionToast()
  const [brands, setBrands] = useState<BrandApproval[]>([])
  const [cats, setCats] = useState<Category[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [brandIds, setBrandIds] = useState<string[]>([])
  const [categoryIds, setCategoryIds] = useState<string[]>([])
  const [busy, setBusy] = useState<'push' | 'dryrun' | null>(null)
  const [result, setResult] = useState<ScopedPushResult | null>(null)
  const [report, setReport] = useState<DryRunReport | null>(null)

  useEffect(() => {
    if (!canWrite) return
    Promise.all([api<{ brands: BrandApproval[] }>(`/api/admin/channels/${channel}/brand-approvals`), api<{ categories: Category[] }>('/api/categories')]).then(([b, c]) => {
      if (b.ok) setBrands(b.data.brands ?? [])
      if (c.ok) setCats(c.data.categories ?? [])
      if (!b.ok || !c.ok) setLoadError(b.data.error || c.data.error || t('channels.push.loadFailed'))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, canWrite])

  const brandOptions = useMemo<Option<string>[]>(
    () =>
      brands.map(b => ({
        value: b.brandId,
        label: `${b.brandName} (${formatNumber(b.productCount)})`,
        hint: b.allowed ? undefined : t('channels.push.heldBackHint', { channel: name }),
      })),
    [brands, name, t]
  )
  const catOptions = useMemo(() => categoryOptions(cats), [cats])

  if (!canWrite) return null

  const hasScope = brandIds.length > 0 || categoryIds.length > 0
  const scope = { ...(brandIds.length ? { brandIds } : {}), ...(categoryIds.length ? { categoryIds } : {}) }

  async function push() {
    setBusy('push')
    setReport(null)
    const r = await api<ScopedPushResult & { inProgress?: boolean }>(endpoint, { method: 'POST', json: scope, headers: { 'x-requested-with': 'jeffi-admin' } })
    setBusy(null)
    if (!r.ok) {
      if (r.data.inProgress) {
        onRunning?.()
        toast.warning(r.data.error || t('channels.push.running'))
      } else toast.error(r.data.error || t('channels.push.failed'))
      return
    }
    setResult(r.data)
    onPushed?.(r.data)
    const failures = countSyncErrorItems(r.data.errors)
    if (r.data.errors?.length) toast.warning(t('channels.push.finishedErrors', { count: failures, n: formatNumber(failures) }))
    else toast.success(t('channels.push.pushedToast', { count: r.data.synced ?? 0, n: String(r.data.synced ?? 0), channel: name }))
  }

  async function runDry() {
    setBusy('dryrun')
    setResult(null)
    const r = await api<{ report: DryRunReport }>(endpoint, { method: 'POST', json: { ...scope, mode: 'dryrun' }, headers: { 'x-requested-with': 'jeffi-admin' } })
    setBusy(null)
    if (!r.ok) {
      toast.error(r.data.error || t('channels.push.dryFailed'))
      return
    }
    setReport(r.data.report)
    toast.success(t('channels.push.dryDone', { count: r.data.report.scanned, n: String(r.data.report.scanned), channel: name }))
  }

  const errorCount = countSyncErrorItems(result?.errors)
  const notPostable = report?.rows.filter(r => !r.postable) ?? []

  return (
    <div className="rounded-lg border border-border-default p-3 space-y-3">
      <div>
        <p className="text-sm font-medium text-foreground">{t('channels.push.title')}</p>
        <p className="text-xs text-foreground-muted">
          {t('channels.push.intro')}
        </p>
      </div>
      {loadError && <p className="text-xs text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">{loadError}</p>}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="min-w-0">
          <p className="mb-1 text-xs text-foreground-muted">{t('channels.push.brands')}</p>
          <MultiSelect className="w-full" value={brandIds} onChange={setBrandIds} options={brandOptions} placeholder={t('channels.push.anyBrand')} aria-label={t('channels.push.brands')} disabled={!!busy} />
        </div>
        <div className="min-w-0">
          <p className="mb-1 text-xs text-foreground-muted">{t('channels.push.categories')}</p>
          <MultiSelect className="w-full" value={categoryIds} onChange={setCategoryIds} options={catOptions} placeholder={t('channels.push.anyCategory')} aria-label={t('channels.push.categories')} disabled={!!busy} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnPrimary} disabled={!hasScope || !!busy || running} onClick={push}>
          {busy === 'push' ? t('channels.push.pushing') : t('channels.push.push')}
        </button>
        {dryRun && (
          <button type="button" className={btnGhost} disabled={!!busy || running} onClick={runDry}>
            {busy === 'dryrun' ? t('channels.push.checking') : hasScope ? t('channels.push.drySelected') : t('channels.push.dryRun')}
          </button>
        )}
        {hasScope && (
          <button
            type="button"
            className="text-xs text-foreground-muted hover:text-foreground"
            disabled={!!busy}
            onClick={() => {
              setBrandIds([])
              setCategoryIds([])
            }}
          >
            {t('channels.push.clear')}
          </button>
        )}
        {dryRun && <span className="text-xs text-foreground-muted">{t('channels.push.dryNote')}</span>}
      </div>

      {result && (
        <div className="rounded-lg bg-surface-secondary/40 p-3 text-xs text-foreground-secondary space-y-1">
          <p>
            {t(result.deleted ? 'channels.push.pushedRemoved' : 'channels.push.pushed', {
              count: result.synced ?? 0,
              n: formatNumber(result.synced ?? 0),
              channel: name,
              removed: formatNumber(result.deleted ?? 0),
            })}
          </p>
          {!!result.skipped && (
            <p>
              {t('channels.push.heldBack', { count: result.skipped, n: formatNumber(result.skipped), channel: name })}
            </p>
          )}
          {errorCount > 0 && <p className="text-red-600 dark:text-red-400">{t('channels.push.errorsAbove', { count: errorCount, n: formatNumber(errorCount) })}</p>}
        </div>
      )}

      {report && (
        <div className="space-y-2">
          <p className="text-xs text-foreground-secondary">
            {t('channels.push.report', {
              count: report.scanned,
              n: String(report.scanned),
              offerOnly: String(report.offerOnly),
              create: String(report.create),
              postable: String(report.postable),
              blocked: String(report.blocked),
            })}
            {report.truncated ? ` ${t('channels.push.truncated', { n: String(report.scanned) })}` : ''}
          </p>
          {notPostable.length > 0 && <Table rows={notPostable} cols={dryCols(t)} rowKey={r => r.sku || r.productId} noun={t('channels.push.noun')} />}
        </div>
      )}
    </div>
  )
}

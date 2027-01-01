'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { RotateCcw } from 'lucide-react'
import { formatDate } from '@jeffi/i18n'
import { Badge, FormField, SegmentedControl, Table, money, type Col } from '@/components/admin/kit'
import AdminSelect from '@/components/admin/AdminSelect'
import IconButton from '@/components/ui/IconButton'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { priorKey } from '@/lib/catalog/prior-price-shared'
import type { PriceHistory } from '@/lib/catalog/price-history'
import {
  TYPED_KINDS,
  isBuying,
  isPercent,
  pricesAt,
  type PriceItem,
  type PriceKind,
  type PriceLine,
  type PriceSave,
  type PriceVersion,
  type PriceVersions,
} from '@/lib/catalog/price-versions-shared'
import { CHANNEL_LABEL } from '@/lib/marketplace/types'
import PriceSteps from './PriceSteps'

const NONE: PriceVersions = { hasVariants: false, items: [], item: 'product', lines: [], saves: [] }
const lineKey = (l: { kind: PriceKind; scope: string }) => `${l.kind}|${l.scope}`
const latest = (l: PriceLine) => l.versions[l.versions.length - 1]
const INTERVALS = ['weekly', 'monthly', 'quarterly', 'yearly']

/** The prices an item had on a day, for the form to take over. */
export type PricesThen = ReturnType<typeof pricesAt>

/**
 * Every price of the product with all its versions: what it is now, what it was, when it changed and by whom. With `onUse`
 * (the form) an earlier price can be put back into the fields; `canUse` says which.
 */
export default function PriceHistoryPanel({
  productId,
  active = true,
  onUse,
  canUse,
}: {
  productId: string
  active?: boolean
  onUse?: (item: PriceItem, kind: PriceKind, then: PricesThen) => void
  canUse?: (item: PriceItem, kind: PriceKind) => boolean
}) {
  // i18n-keys: admin.commerce.productForm.priceHistory.kinds.*, admin.commerce.productForm.intervals.*
  const form = useTranslations('admin.commerce.productForm')
  const t = useTranslations('admin.commerce.productForm.priceHistory')
  const tk = useTranslations('admin.kit')
  const locale = useLocale()
  const region = useStoreConfig().region
  const abroad = region?.isIndia === false
  const [data, setData] = useState<PriceVersions | null>(null)
  const [legal, setLegal] = useState<PriceHistory | null>(null)
  const [failed, setFailed] = useState(false)
  const [item, setItem] = useState('')
  const [view, setView] = useState<'prices' | 'saves'>('prices')
  const [picked, setPicked] = useState('')
  const [used, setUsed] = useState('')

  const load = useCallback(
    async (of: string) => {
      const res = await fetch(`/api/admin/products/${productId}/price-versions${of ? `?item=${of}` : ''}`, { credentials: 'include' })
      // A draft of a product that isn't there yet has no prices.
      if (res.status === 404) return NONE
      if (!res.ok) throw new Error('load')
      return (await res.json()) as PriceVersions
    },
    [productId]
  )
  useEffect(() => {
    if (!active) return
    let gone = false
    load(item)
      .then(d => !gone && (setData(d), setFailed(false)))
      .catch(() => !gone && setFailed(true))
    return () => {
      gone = true
    }
  }, [active, item, load])
  useEffect(() => {
    if (!active || legal) return
    let gone = false
    fetch(`/api/admin/products/${productId}/price-history`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => !gone && d && setLegal(d))
      .catch(() => {})
    return () => {
      gone = true
    }
  }, [active, legal, productId])
  useLiveRefresh(() => {
    if (active && data) load(item).then(setData).catch(() => {})
  })

  const day = (iso: string) => formatDate(iso, locale, { day: 'numeric', month: 'short', year: 'numeric' }, region?.timeZone)
  const nameOf = (i?: PriceItem) => (!i ? '-' : i.subVariantId ? `${i.variantName ?? ''} · ${i.subVariantName ?? ''}` : i.variantId ? (i.variantName ?? '') : t('product'))
  const names = useMemo(() => new Map((data?.items ?? []).map(i => [i.key, i])), [data])
  const kindName = (k: PriceKind) => (k === 'mrp' && abroad ? tk('abroad.listPrice') : t(`kinds.${k}`))
  const scopeName = (l: { kind: PriceKind; scope: string; scopeName: string | null }) =>
    l.kind === 'subscription' && INTERVALS.includes(l.scope)
      ? form(`intervals.${l.scope}`)
      : l.kind === 'channel'
        ? (CHANNEL_LABEL[l.scope as keyof typeof CHANNEL_LABEL] ?? l.scopeName)
        : l.kind === 'unit'
          ? `${l.scopeName ?? ''} (${l.scope.split(':').pop()})`
          : l.scopeName
  const show = (kind: PriceKind, v: number | null, currency: string | null) =>
    v == null ? t('ended') : isPercent(kind) ? `${Math.round(v * 100) / 100}%` : money(v, Math.round(v * 100) / 100 === v ? 2 : 4, currency ?? region?.currency)
  const moved = (kind: PriceKind, by: number | null) => {
    if (!by) return <span className="text-foreground-muted">-</span>
    const good = isBuying(kind) ? by < 0 : by > 0
    const tone = isPercent(kind) ? 'text-foreground' : good ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'
    return (
      <span dir="ltr" className={tone}>
        {by > 0 ? '+' : '-'}
        {Math.abs(by)}%
      </span>
    )
  }
  const person = (by: string | null) => by ?? <span className="text-foreground-muted">-</span>

  const line = data?.lines.find(l => lineKey(l) === picked) ?? data?.lines[0]
  const chosen = data && names.get(data.item)
  const low = chosen && legal?.levels.find(l => priorKey(l.variantId, l.subVariantId) === priorKey(chosen.variantId, chosen.subVariantId))
  const usable = !!onUse && !!chosen && !!line && !line.scope && (TYPED_KINDS as readonly string[]).includes(line.kind) && (canUse?.(chosen, line.kind) ?? true)

  const priceCols: Col<PriceLine>[] = [
    {
      key: 'kind',
      label: t('price'),
      wrap: true,
      render: l => (
        <button
          type="button"
          aria-pressed={l === line}
          onClick={() => setPicked(lineKey(l))}
          className={`text-start hover:underline ${l === line ? 'font-semibold text-accent-600 dark:text-accent-400' : 'text-foreground'}`}
        >
          {kindName(l.kind)}
          {scopeName(l) && <span className="block text-xs font-normal text-foreground-muted">{scopeName(l)}</span>}
        </button>
      ),
    },
    { key: 'now', label: t('now'), num: true, render: l => show(l.kind, latest(l).value, l.currency) },
    { key: 'change', label: t('change'), num: true, render: l => moved(l.kind, latest(l).change) },
    { key: 'since', label: t('since'), hideUnder: 'sm', sort: l => latest(l).at, render: l => day(latest(l).at) },
    { key: 'versions', label: t('versions'), num: true, hideUnder: 'sm', sort: l => l.versions.length, render: l => l.versions.length },
  ]
  const versionCols: Col<PriceVersion>[] = [
    { key: 'n', label: t('version'), hideUnder: 'sm', sort: v => v.n, render: v => v.n },
    { key: 'at', label: t('recordedAt'), sort: v => v.at, render: v => day(v.at) },
    { key: 'value', label: t('price'), num: true, render: v => line && show(line.kind, v.value, line.currency) },
    { key: 'change', label: t('change'), num: true, render: v => line && moved(line.kind, v.change) },
    { key: 'by', label: t('by'), wrap: true, hideUnder: 'sm', render: v => (v.history && !v.by ? <span className="text-foreground-muted">{t('older')}</span> : person(v.by)) },
    ...(usable
      ? [
          {
            key: 'use',
            label: '',
            num: true,
            render: (v: PriceVersion) =>
              v.value != null &&
              v !== latest(line!) && (
                <IconButton
                  icon={RotateCcw}
                  size="sm"
                  label={t('useAgain')}
                  onClick={() => {
                    onUse!(chosen!, line!.kind, pricesAt(data!.lines, v.at))
                    setUsed(day(v.at))
                  }}
                />
              ),
          } satisfies Col<PriceVersion>,
        ]
      : []),
  ]
  const saveCols: Col<PriceSave>[] = [
    { key: 'at', label: t('recordedAt'), render: s => day(s.at) },
    {
      key: 'what',
      label: t('changed'),
      wrap: true,
      render: s => (
        <ul className="space-y-1">
          {s.changes.slice(0, 6).map(c => (
            <li key={`${c.item}|${lineKey(c)}`}>
              {data && data.items.length > 1 && <span className="text-foreground-muted">{nameOf(names.get(c.item))}: </span>}
              {[kindName(c.kind), scopeName(c)].filter(Boolean).join(', ')}{' '}
              <span dir="ltr" className="whitespace-nowrap tabular-nums">
                {show(c.kind, c.from, c.currency)} → {show(c.kind, c.to, c.currency)}
              </span>{' '}
              {c.change ? <span className="tabular-nums">({moved(c.kind, c.change)})</span> : null}
            </li>
          ))}
          {s.changes.length > 6 && <li className="text-foreground-muted">{t('more', { count: s.changes.length - 6 })}</li>}
        </ul>
      ),
    },
    { key: 'by', label: t('by'), wrap: true, hideUnder: 'sm', render: s => person(s.by) },
  ]

  return (
    <section className="mt-4 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
      <h3 className="text-sm font-semibold text-foreground">{t('title')}</h3>
      <p className="mt-1 mb-4 text-xs text-foreground-muted">{abroad ? t('abroad.hint') : t('hint')}</p>
      {failed ? (
        <p className="text-sm text-red-600">{t('loadFailed')}</p>
      ) : !data ? (
        <p className="text-sm text-foreground-muted">{t('loading')}</p>
      ) : (
        <div className="space-y-5 max-md:space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            {data.items.length > 1 && view === 'prices' && (
              <div className="w-full max-w-sm max-md:max-w-none">
                <FormField label={t('item')} htmlFor="price-history-item">
                  <AdminSelect
                    id="price-history-item"
                    value={data.item}
                    onChange={v => {
                      setItem(v)
                      setUsed('')
                    }}
                    options={data.items.map(i => ({ value: i.key, label: i.active ? nameOf(i) : `${nameOf(i)} (${t('inactive')})` }))}
                  />
                </FormField>
              </div>
            )}
            <SegmentedControl
              ariaLabel={t('title')}
              value={view}
              onChange={setView}
              options={[
                { value: 'prices', label: t('byPrice') },
                { value: 'saves', label: t('bySave') },
              ]}
            />
          </div>
          {view === 'saves' ? (
            <Table rows={data.saves} cols={saveCols} rowKey={s => s.id} empty={t('noChanges')} />
          ) : (
            <>
              <Table rows={data.lines} cols={priceCols} rowKey={lineKey} empty={t('empty')} />
              {line && (
                <div className="space-y-3">
                  <h4 className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                    {[kindName(line.kind), scopeName(line)].filter(Boolean).join(', ')}
                    {latest(line).value == null && <Badge>{t('ended')}</Badge>}
                  </h4>
                  {line.kind === 'selling' && low && (
                    <p className="text-xs text-foreground-muted">
                      {t('lowest')}: <span className="tabular-nums text-foreground">{money(low.prior?.price ?? low.price, 2, region?.currency)}</span>
                      {low.prior?.since && ` (${t('lowestSince', { date: day(low.prior.since) })})`}
                    </p>
                  )}
                  <PriceSteps versions={line.versions} format={v => show(line.kind, v, line.currency)} label={kindName(line.kind)} />
                  <Table key={`${data.item}|${lineKey(line)}`} rows={[...line.versions].reverse()} cols={versionCols} rowKey={v => String(v.n)} empty={t('empty')} />
                  {used && (
                    <p role="status" className="text-xs text-green-700 dark:text-green-400">
                      {t('used', { date: used })}
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  )
}

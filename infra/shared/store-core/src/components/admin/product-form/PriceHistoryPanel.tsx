'use client'

import { useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import { Badge, FormField, Table, money, type Col } from '@/components/admin/kit'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import AdminSelect from '@/components/admin/AdminSelect'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { priorKey } from '@/lib/catalog/prior-price-shared'
import type { PriceHistory, PriceHistoryChange, PriceHistoryLevel } from '@/lib/catalog/price-history'

/** The product's recorded prices and the 30-day lowest price shoppers see next to a discount (rule 4(13)). */
export default function PriceHistoryPanel({ productId, active }: { productId: string; active: boolean }) {
  const t = useTranslations('admin.commerce.productForm.priceHistory')
  const tk = useTranslations('admin.kit')
  const locale = useLocale()
  const region = useStoreConfig().region
  const abroad = region?.isIndia === false
  const [data, setData] = useState<PriceHistory | null>(null)
  const [failed, setFailed] = useState(false)
  const [level, setLevel] = useState('')

  useEffect(() => {
    if (!active || data || failed) return
    let gone = false
    fetch(`/api/admin/products/${productId}/price-history`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : r.status === 404 ? { hasVariants: false, levels: [], changes: [] } : Promise.reject()))
      .then(d => !gone && setData(d))
      .catch(() => !gone && setFailed(true))
    return () => {
      gone = true
    }
  }, [active, data, failed, productId])
  useLiveRefresh(() => {
    if (!active || !data) return
    fetch(`/api/admin/products/${productId}/price-history`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => d && setData(d))
      .catch(() => {})
  })

  const day = (iso: string) => formatDate(iso, locale, { day: 'numeric', month: 'short', year: 'numeric' }, region?.timeZone)
  const names = useMemo(() => {
    const m = new Map<string, string>()
    for (const l of data?.levels ?? []) {
      const name = l.subVariantId
        ? `${l.variantName ?? ''} · ${l.subVariantName ?? ''}`
        : l.variantId
          ? (l.variantName ?? '')
          : data?.hasVariants
            ? t('fromPrice')
            : t('product')
      m.set(priorKey(l.variantId, l.subVariantId), name)
    }
    return m
  }, [data, t])
  const nameOf = (r: { variantId: string | null; subVariantId: string | null }) => names.get(priorKey(r.variantId, r.subVariantId)) ?? '-'

  const levelCols: Col<PriceHistoryLevel>[] = [
    {
      key: 'item',
      label: t('item'),
      wrap: true,
      render: r => (
        <span className="inline-flex items-center gap-2">
          {nameOf(r)}
          {!r.active && <Badge>{t('inactive')}</Badge>}
        </span>
      ),
    },
    { key: 'price', label: t('current'), num: true, sort: r => r.price, render: r => money(r.price, 2, region?.currency) },
    { key: 'since', label: t('since'), hideUnder: 'sm', sort: r => r.since, render: r => day(r.since) },
    {
      key: 'lowest',
      label: t('lowest'),
      num: true,
      sort: r => r.prior?.price ?? r.price,
      render: r => (
        <span>
          {money(r.prior?.price ?? r.price, 2, region?.currency)}
          {r.prior?.since && <span className="block text-xs text-foreground-muted">{t('lowestSince', { date: day(r.prior.since) })}</span>}
        </span>
      ),
    },
  ]
  const changeCols: Col<PriceHistoryChange>[] = [
    { key: 'at', label: t('recordedAt'), sort: r => r.recordedAt, render: r => day(r.recordedAt) },
    ...(level ? [] : [{ key: 'item', label: t('item'), wrap: true, render: (r: PriceHistoryChange) => nameOf(r) }]),
    { key: 'price', label: t('price'), num: true, sort: r => r.price, render: r => money(r.price, 2, region?.currency) },
    { key: 'mrp', label: abroad ? tk('abroad.listPrice') : t('mrp'), num: true, hideUnder: 'sm', render: r => money(r.mrp, 2, region?.currency) },
  ]
  const changes = (data?.changes ?? []).filter(c => !level || priorKey(c.variantId, c.subVariantId) === level)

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
          <Table rows={data.levels} cols={levelCols} rowKey={r => priorKey(r.variantId, r.subVariantId)} empty={t('empty')} />
          {data.changes.length > 0 && (
            <div className="space-y-3">
              {data.levels.length > 1 && (
                <div className="max-w-sm">
                  <FormField label={t('item')} htmlFor="price-history-level">
                    <AdminSelect
                      id="price-history-level"
                      value={level}
                      onChange={setLevel}
                      options={[
                        { value: '', label: t('allItems') },
                        ...data.levels.map(l => ({ value: priorKey(l.variantId, l.subVariantId), label: nameOf(l) })),
                      ]}
                    />
                  </FormField>
                </div>
              )}
              <h4 className="text-xs font-medium text-foreground-secondary">{t('changes')}</h4>
              <Table rows={changes} cols={changeCols} rowKey={r => `${priorKey(r.variantId, r.subVariantId)}@${r.recordedAt}`} empty={t('empty')} />
            </div>
          )}
        </div>
      )}
    </section>
  )
}

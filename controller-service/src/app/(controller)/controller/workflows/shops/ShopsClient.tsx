'use client'

import { useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { ExternalLink, MapPinned, Search, Trash2, Undo2 } from 'lucide-react'
import { countryName } from '@jeffi/i18n'
import { api, Badge, DataTable, DataToolbar, TabAction, type DataCol, type FilterDef } from '@/components/admin/kit'
import { fetchJson, useInfiniteList } from '@/components/admin/kit/infinite'
import { StackedCard } from '@/components/admin/kit/stacked-card'
import { useActionToast } from '@/components/admin/kit/toast'
import Ltr from '@/components/ui/Ltr'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { dateIN } from '@controller/components/admin/ecom/cells'
import { OPEN_COUNTRIES, SHOP_WAYS, type ShopWay } from '@controller/lib/outreach/shops/contact-rules'
import { MAP_CREDIT, SHOP_KEEP_DAYS, SHOPS_API, SHOPS_PAGE_SIZE, TRADES, mapUrl, type ShopList, type ShopRow, type ShopStatus } from '@controller/lib/outreach/shops/model'
import { SHOP_REGIONS, regionOf } from '@controller/lib/outreach/shops/regions'
import { LANGUAGE_LABEL, maskPhone } from '../shared'
import FindShops from './FindShops'

export const WAY_TONE: Record<ShopWay, 'green' | 'amber'> = { call: 'green', mail: 'green', mail_check: 'amber' }
const host = (url: string) => new URL(url).hostname.replace(/^www\./, '')

/** The shops found on the open map. Filters live in the address; the search opens as a dialog. */
export default function ShopsClient() {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const sp = useSearchParams()
  const toast = useActionToast()
  const canWrite = useCanWrite('ecom_outreach:write')
  const [finding, setFinding] = useState(false)
  const country = sp.get('country') ?? ''
  const dropped = sp.get('status') === 'dropped'

  const query = useMemo(() => {
    const q = new URLSearchParams()
    for (const [param, key] of [['country', 'country'], ['region', 'region'], ['trade', 'trade'], ['way', 'way'], ['website', 'website'], ['status', 'status'], ['search', 'q']]) {
      const v = sp.get(param)
      // The state of a country chosen before says nothing about this one.
      if (v && (param !== 'region' || v.startsWith(`${country}-`))) q.set(key, v)
    }
    return q.toString()
  }, [sp, country])
  const list = useInfiniteList<ShopRow>({
    key: query,
    pageSize: SHOPS_PAGE_SIZE,
    getKey: s => s.id,
    fetchPage: (page, signal) => fetchJson<ShopList>(`${SHOPS_API}?${query ? `${query}&` : ''}page=${page}`, signal),
  })

  async function setStatus(shops: ShopRow[], status: ShopStatus) {
    const { ok, data } = await api<{ changed: number }>(SHOPS_API, { method: 'PATCH', json: { ids: shops.map(s => s.id), status } })
    if (!ok) return toast.error(data.error || t('outreach.shops.changeFailed'))
    toast.success(t(status === 'dropped' ? 'outreach.shops.dropped' : 'outreach.shops.putBackDone', { count: data.changed }))
    list.reload()
  }

  // i18n-keys: controller.console.outreach.shops.trades.*, controller.console.outreach.shops.ways.*
  const trade = (s: ShopRow) => t(`outreach.shops.trades.${s.trade}`)
  const way = (w: ShopWay) => t(`outreach.shops.ways.${w}`)
  const filters: FilterDef[] = [
    { name: 'country', label: t('outreach.shops.country'), options: OPEN_COUNTRIES.map(c => ({ value: c, label: countryName(c, locale) })) },
    ...(SHOP_REGIONS[country] ? [{ name: 'region', label: t('outreach.shops.state'), options: SHOP_REGIONS[country].map(r => ({ value: r.code, label: r.name })) }] : []),
    { name: 'trade', label: t('outreach.shops.cols.trade'), options: TRADES.map(v => ({ value: v, label: t(`outreach.shops.trades.${v}`) })) },
    { name: 'way', label: t('outreach.shops.cols.contact'), options: SHOP_WAYS.map(v => ({ value: v, label: way(v) })) },
    { name: 'website', label: t('outreach.shops.cols.website'), options: [{ value: 'no', label: t('outreach.shops.websiteNo') }, { value: 'yes', label: t('outreach.shops.websiteYes') }] },
    { name: 'status', label: t('outreach.shops.list'), allLabel: t('outreach.shops.onList'), options: [{ value: 'dropped', label: t('outreach.shops.takenOff') }] },
  ]

  const cols: DataCol<ShopRow>[] = [
    {
      key: 'shop', label: t('outreach.shops.cols.shop'), wrap: true,
      render: s => (
        <span className="flex min-w-0 flex-col">
          <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
            <span className="break-words">{s.name}</span>
            <a href={mapUrl(s.ref)} target="_blank" rel="noopener noreferrer" aria-label={t('outreach.shops.openMap', { name: s.name })} className="shrink-0 text-foreground-muted hover:text-foreground">
              <MapPinned aria-hidden className="h-3.5 w-3.5" />
            </a>
          </span>
          {s.address && <span className="break-words text-xs font-normal text-foreground-muted">{s.address}</span>}
        </span>
      ),
    },
    { key: 'trade', label: t('outreach.shops.cols.trade'), render: trade },
    { key: 'place', label: t('outreach.shops.cols.place'), render: s => [s.city, regionOf(s.region)?.name].filter(Boolean).join(', ') },
    { key: 'language', label: t('outreach.shops.cols.language'), hideBelow: 'lg', render: s => LANGUAGE_LABEL[s.language] ?? s.language },
    {
      key: 'website', label: t('outreach.shops.cols.website'),
      render: s => {
        const url = s.website ?? s.social
        if (!url) return <span className="text-foreground-muted">{t('outreach.shops.websiteNone')}</span>
        return (
          <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex max-w-[12rem] items-center gap-1 text-foreground-secondary hover:text-foreground">
            <span className="truncate" title={url}>{host(url)}</span>
            <ExternalLink aria-hidden className="h-3.5 w-3.5 shrink-0" />
          </a>
        )
      },
    },
    {
      key: 'contact', label: t('outreach.shops.cols.contact'),
      render: s => (
        <span className="flex min-w-0 flex-col items-start gap-1">
          <Badge tone={WAY_TONE[s.way]}>{way(s.way)}</Badge>
          <span className="max-w-[14rem] truncate text-xs text-foreground-muted" title={s.email ?? undefined}><Ltr>{s.phone ? maskPhone(s.phone) : s.email}</Ltr></span>
        </span>
      ),
    },
    { key: 'listed', label: t('outreach.shops.cols.listed'), hideBelow: 'lg', render: s => dateIN(s.listedAt, locale) },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      {canWrite && <TabAction onClick={() => setFinding(true)} icon={<Search className="h-4 w-4" />} label={t('outreach.shops.find')} />}
      <DataToolbar search={{ placeholder: t('outreach.shops.search') }} filters={filters} />
      <DataTable
        rows={list.rows}
        infinite={list}
        cols={cols}
        rowKey={s => s.id}
        noun={t('outreach.shops.noun')}
        selectable={canWrite}
        bulkActions={[{
          key: 'status', scope: 'ecom_outreach:write', onRun: rows => setStatus(rows, dropped ? 'found' : 'dropped'),
          label: t(dropped ? 'outreach.shops.putBack' : 'outreach.shops.drop'), icon: dropped ? <Undo2 className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />,
        }]}
        rowActions={s => canWrite ? [{
          key: 'status', onSelect: () => setStatus([s], dropped ? 'found' : 'dropped'),
          label: t(dropped ? 'outreach.shops.putBack' : 'outreach.shops.drop'), icon: dropped ? Undo2 : Trash2, variant: dropped ? 'default' : 'danger',
        }] : []}
        mobileCard={s => <StackedCard r={s} cols={cols.filter(c => c.key !== 'language')} titleKey="shop" />}
        empty={query ? t('outreach.shops.noneMatch') : { icon: <MapPinned className="h-5 w-5" />, title: t('outreach.shops.emptyTitle'), body: t('outreach.shops.emptyBody') }}
      />
      <p className="text-xs text-foreground-muted">
        <a href={MAP_CREDIT.href} target="_blank" rel="noopener noreferrer" className="underline hover:text-foreground">{MAP_CREDIT.text}</a> · {t('outreach.shops.keep', { days: String(SHOP_KEEP_DAYS) })}
      </p>
      <FindShops open={finding} country={country} onClose={() => setFinding(false)} onFound={list.reload} />
    </div>
  )
}

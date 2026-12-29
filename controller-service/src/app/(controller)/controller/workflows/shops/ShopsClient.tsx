'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { ExternalLink, Mail, MapPinned, Phone, Search, Store, Trash2, Undo2 } from 'lucide-react'
import { countryName } from '@jeffi/i18n'
import { splitFilterValues, type FilterField } from '@jeffi/list-filters/client'
import { api, Badge, DataTable, ListFilters, TabAction, useFilterQuery, type DataCol } from '@/components/admin/kit'
import { fetchJson, useInfiniteList } from '@/components/admin/kit/infinite'
import { useActionToast } from '@/components/admin/kit/toast'
import MobilePickCard from '@/components/admin/mobile/MobilePickCard'
import Ltr from '@/components/ui/Ltr'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { dateIN } from '@controller/components/admin/ecom/cells'
import { unwritten } from '@controller/lib/outreach/mail/model'
import { callValues } from '@controller/lib/outreach/shops/call-values'
import { OPEN_COUNTRIES, SHOP_WAYS } from '@controller/lib/outreach/shops/contact-rules'
import { MAP_CREDIT, SHOP_KEEP_DAYS, SHOPS_API, SHOPS_PAGE_SIZE, TRADES, mapUrl, type ShopList, type ShopRow, type ShopStatus } from '@controller/lib/outreach/shops/model'
import { handToStartForm } from '@controller/lib/outreach/shops/start-form'
import { MailStatus } from '../mails/mail-text'
import WriteMails from '../mails/WriteMails'
import MakePreview from '../previews/MakePreview'
import { BASE, LANGUAGE_LABEL, maskPhone } from '../shared'
import FindShops from './FindShops'
import ShopHours from './ShopHours'
import ShopSheet from './ShopSheet'
import { shopPlace, siteHost, stateChoices, WAY_TONE } from './shop-text'

/** The shops found on the open map. Filters live in the address; the search opens as a dialog. */
export default function ShopsClient({ states }: {
  /** The states that have shops, by their codes. */
  states: string[]
}) {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const router = useRouter()
  const sp = useSearchParams()
  const toast = useActionToast()
  const canWrite = useCanWrite('ecom_outreach:write')
  const [finding, setFinding] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [shown, setShown] = useState<ShopRow | null>(null)
  const [previewed, setPreviewed] = useState<ShopRow | null>(null)
  const [making, setMaking] = useState(false)
  const [writing, setWriting] = useState<ShopRow[] | null>(null)
  const dropped = sp.get('dropped') === 'true'
  const region = sp.get('region')

  // i18n-keys: controller.console.outreach.shops.trades.*, controller.console.outreach.shops.ways.*
  const fields = useMemo<FilterField[]>(() => {
    const regions = stateChoices([...states, ...splitFilterValues(region, { commas: true })], locale)
    return [
      { key: 'country', name: 'country', type: 'multi-select', quick: true, label: t('outreach.shops.country'), options: OPEN_COUNTRIES.map(c => ({ value: c, label: countryName(c, locale) })) },
      ...(regions.length ? [{ key: 'region', name: 'region', type: 'multi-select' as const, quick: true, label: t('outreach.shops.state'), options: regions }] : []),
      { key: 'trade', name: 'trade', type: 'multi-select', quick: true, label: t('outreach.shops.cols.trade'), options: TRADES.map(v => ({ value: v, label: t(`outreach.shops.trades.${v}`) })) },
      { key: 'way', name: 'way', type: 'multi-select', label: t('outreach.shops.cols.contact'), options: SHOP_WAYS.map(v => ({ value: v, label: t(`outreach.shops.ways.${v}`) })) },
      { key: 'website', name: 'website', type: 'select', label: t('outreach.shops.cols.website'), options: [{ value: 'no', label: t('outreach.shops.websiteNo') }, { value: 'yes', label: t('outreach.shops.websiteYes') }] },
      { key: 'dropped', name: 'dropped', type: 'boolean', label: t('outreach.shops.takenOff') },
    ]
  }, [t, locale, states, region])
  const query = useFilterQuery(fields, { search: 'q' })
  const list = useInfiniteList<ShopRow>({
    key: query,
    pageSize: SHOPS_PAGE_SIZE,
    getKey: s => s.id,
    fetchPage: (page, signal) => fetchJson<ShopList>(`${SHOPS_API}?${query ? `${query}&` : ''}page=${page}`, signal),
  })
  // What is ticked is always on the list below.
  useEffect(() => setPicked(new Set()), [query])

  async function setStatus(shops: ShopRow[], status: ShopStatus, undoable = true) {
    const { ok, data } = await api<{ changed: number }>(SHOPS_API, { method: 'PATCH', json: { ids: shops.map(s => s.id), status } })
    if (!ok) return toast.error(data.error || t('outreach.shops.changeFailed'))
    const back = status === 'dropped' ? 'found' : 'dropped'
    toast.success(
      t(status === 'dropped' ? 'outreach.shops.dropped' : 'outreach.shops.putBackDone', { count: data.changed }),
      undoable ? { action: { label: t('outreach.shops.undo'), onClick: () => void setStatus(shops, back, false) } } : undefined
    )
    setPicked(old => new Set([...old].filter(id => !shops.some(s => s.id === id))))
    list.reload()
  }
  const move = (shops: ShopRow[]) => setStatus(shops, dropped ? 'found' : 'dropped')
  function preview(s: ShopRow) {
    setPreviewed(s)
    setMaking(true)
  }
  const callable = (s: ShopRow) => canWrite && !dropped && s.way === 'call'
  const writable = (s: ShopRow) => canWrite && unwritten(s)
  // Fills the start form only: the workflow is picked and started there.
  function call(s: ShopRow) {
    handToStartForm(callValues(s))
    router.push(`${BASE}?tab=executions`)
  }

  const trade = (s: ShopRow) => t(`outreach.shops.trades.${s.trade}`)
  const way = (s: ShopRow) => (s.mail ? <MailStatus mail={{ state: s.mail }} /> : s.seen ? <Badge tone="green">{t('outreach.mails.looked')}</Badge> : <Badge tone={WAY_TONE[s.way]}>{t(`outreach.shops.ways.${s.way}`)}</Badge>)
  const language = (s: ShopRow) => LANGUAGE_LABEL[s.language] ?? s.language
  const moveLabel = t(dropped ? 'outreach.shops.putBack' : 'outreach.shops.drop')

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
    { key: 'place', label: t('outreach.shops.cols.place'), render: shopPlace },
    { key: 'language', label: t('outreach.shops.cols.language'), hideBelow: 'lg', render: language },
    { key: 'hours', label: t('outreach.shops.cols.hours'), hideBelow: 'xl', className: 'text-xs', render: s => s.hours && <span className="block max-w-[16rem] whitespace-normal"><ShopHours text={s.hours} /></span> },
    {
      key: 'website', label: t('outreach.shops.cols.website'),
      render: s => {
        const url = s.website ?? s.social
        if (!url) return <span className="text-foreground-muted">{t('outreach.shops.websiteNone')}</span>
        return (
          <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex max-w-[12rem] items-center gap-1 text-foreground-secondary hover:text-foreground">
            <span className="truncate" title={url}>{siteHost(url)}</span>
            <ExternalLink aria-hidden className="h-3.5 w-3.5 shrink-0" />
          </a>
        )
      },
    },
    {
      key: 'contact', label: t('outreach.shops.cols.contact'),
      render: s => (
        <span className="flex min-w-0 flex-col items-start gap-1">
          {way(s)}
          <span className="max-w-[14rem] truncate text-xs text-foreground-muted" title={s.email ?? undefined}><Ltr>{s.phone ? maskPhone(s.phone) : s.email}</Ltr></span>
        </span>
      ),
    },
    { key: 'listed', label: t('outreach.shops.cols.listed'), hideBelow: 'lg', render: s => dateIN(s.listedAt, locale) },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      {canWrite && <TabAction onClick={() => setFinding(true)} icon={<Search className="h-4 w-4" />} label={t('outreach.shops.find')} />}
      <ListFilters entity="outreach-shops" fields={fields} search={{ placeholder: t('outreach.shops.search'), param: 'q' }} noun={t('outreach.shops.noun')} views={false} share={false} />
      <DataTable
        rows={list.rows}
        infinite={list}
        cols={cols}
        rowKey={s => s.id}
        noun={t('outreach.shops.noun')}
        selectable={canWrite}
        selection={{ selected: picked, onChange: setPicked }}
        bulkActions={[
          ...(list.rows.some(s => picked.has(s.id) && writable(s)) ? [{ key: 'mail', scope: 'ecom_outreach:write', onRun: (rows: ShopRow[]) => setWriting(rows.filter(writable)), label: t('outreach.mails.writeMany'), icon: <Mail className="h-4 w-4" /> }] : []),
          { key: 'status', scope: 'ecom_outreach:write', onRun: move, label: moveLabel, icon: dropped ? <Undo2 className="h-4 w-4" /> : <Trash2 className="h-4 w-4" /> },
        ]}
        rowActions={s => canWrite ? [
          { key: 'call', hidden: !callable(s), onSelect: () => call(s), label: t('outreach.shops.startCall'), icon: Phone },
          { key: 'mail', hidden: !writable(s), onSelect: () => setWriting([s]), label: t('outreach.mails.write'), icon: Mail },
          { key: 'preview', hidden: dropped, onSelect: () => preview(s), label: t('outreach.previews.makeFor'), icon: Store },
          { key: 'status', onSelect: () => move([s]), label: moveLabel, icon: dropped ? Undo2 : Trash2, variant: dropped ? 'default' : 'danger' },
        ] : []}
        mobileCard={s => (
          <MobilePickCard
            name={s.name}
            badge={way(s)}
            picked={picked.has(s.id)}
            onPick={canWrite ? () => setPicked(old => new Set(old.has(s.id) ? [...old].filter(id => id !== s.id) : [...old, s.id])) : undefined}
            onOpen={() => setShown(s)}
          >
            <span className="block">{[trade(s), shopPlace(s)].filter(Boolean).join(' · ')}</span>
            <span className="block">{language(s)}</span>
          </MobilePickCard>
        )}
        empty={query ? t('outreach.shops.noneMatch') : { icon: <MapPinned className="h-5 w-5" />, title: t('outreach.shops.emptyTitle'), body: t('outreach.shops.emptyBody') }}
      />
      <p className="text-xs text-foreground-muted">
        <a href={MAP_CREDIT.href} target="_blank" rel="noopener noreferrer" className="underline hover:text-foreground max-md:relative max-md:hit-44">{MAP_CREDIT.text}</a> · {t('outreach.shops.keep', { days: String(SHOP_KEEP_DAYS) })}
      </p>

      {canWrite && (
        <FindShops
          open={finding}
          country={splitFilterValues(sp.get('country'), { commas: true })[0] ?? ''}
          onClose={() => setFinding(false)}
          onFound={() => {
            list.reload()
            // The first shops of a state make it a choice of the filter.
            router.refresh()
          }}
        />
      )}
      {writing && (
        <WriteMails
          shops={writing}
          onClose={() => setWriting(null)}
          onStarted={() => {
            setPicked(new Set())
            list.reload()
          }}
        />
      )}
      {previewed && <MakePreview key={previewed.id} shop={previewed} open={making} onClose={() => setMaking(false)} />}
      <ShopSheet
        shop={shown}
        onClose={() => setShown(null)}
        moveLabel={moveLabel}
        onMove={canWrite ? s => void move([s]) : undefined}
        onPreview={canWrite && !dropped ? preview : undefined}
        onCall={shown && callable(shown) ? call : undefined}
        onWrite={shown && writable(shown) ? s => setWriting([s]) : undefined}
      />
    </div>
  )
}

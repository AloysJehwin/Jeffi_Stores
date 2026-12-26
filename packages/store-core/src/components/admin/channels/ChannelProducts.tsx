'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ListPlus, Send } from 'lucide-react'
import type { FilterField } from '@jeffi/list-filters/client'
import { Kpi } from '@/components/admin/kit/core'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { fetchJson, useInfiniteList } from '@/components/admin/kit/infinite'
import { ListFilters, useFilterQuery } from '@/components/admin/kit/list-filters'
import { useListSort } from '@/components/admin/kit/list-sort'
import { ErrorState } from '@/components/admin/kit/states'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { productChannel, type ProductChannel } from '@/lib/channels/product-channels'
import type { ChannelProduct, ProductsSummary } from '@/lib/channels/product-list'
import type { Reach } from '@/lib/channels/product-send'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { channelProductsKey } from '@/lib/filters/fields/channel-products'
import { PRODUCT_SEARCH } from '@/lib/filters/fields/products'
import { NewProductsDialog, useChannelChoice, type Picked } from './ChannelChoice'
import { OptionList, Price, ProductCard, ProductCell, StateCell, Stock, type UnitSwitch } from './ChannelProductParts'
import { ChannelProductsLoading } from './skeletons'

// The tab "Products" of a seller console: every product of the store that could be sold there, with the Products page's
// filters, and a switch that puts it on the channel or takes it off. Choosing works without an account.

type Summary = ProductsSummary & Reach
type Keys = ReadonlySet<string>

const PAGE_SIZE = 50
const NONE: Keys = new Set()
const NO_FIELDS: FilterField[] = []
const SEARCH = { ...PRODUCT_SEARCH, stay: true }

const flip = (keys: Keys, key: string, on = !keys.has(key)): Keys => {
  const next = new Set(keys)
  if (on) next.add(key)
  else next.delete(key)
  return next
}

export default function ChannelProducts({ channel, tab }: { channel: ProductChannel; tab: string }) {
  const t = useTranslations('admin.marketing')
  const f = useStoreFormatters()
  const pathname = usePathname()
  const { name, silent, inactive } = productChannel(channel)
  const entity = channelProductsKey(channel)
  const url = `/api/admin/channels/${channel}/products`

  const [summary, setSummary] = useState<Summary | null>(null)
  const [fields, setFields] = useState<FilterField[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const loadSummary = useCallback(() => fetchJson<Summary>(`${url}/summary`).then(setSummary), [url])
  const load = useCallback(() => {
    setError(null)
    Promise.all([loadSummary(), fetchJson<{ fields: FilterField[] }>(`/api/admin/filters/${entity}/fields`).then(d => setFields(d.fields))]).catch(e =>
      setError(e instanceof Error ? e.message : String(e))
    )
  }, [loadSummary, entity])
  useEffect(load, [load])

  const filters = useFilterQuery(fields ?? NO_FIELDS)
  const { sort, dir } = useListSort()
  const list = useInfiniteList<ChannelProduct>({
    key: fields ? `${filters}|${sort ?? ''}|${dir}` : null,
    pageSize: PAGE_SIZE,
    getKey: p => p.id,
    fetchPage: async (page, signal) => {
      const q = new URLSearchParams(filters)
      q.set('page', String(page))
      q.set('pageSize', String(PAGE_SIZE))
      if (sort) {
        q.set('sort', sort)
        q.set('dir', dir)
      }
      return fetchJson(`${url}?${q}`, signal)
    },
  })
  const { rows, reload, setRows } = list
  const total = list.total ?? 0

  // Goes up with every change, for the options that are open.
  const [version, setVersion] = useState(0)
  const follow = useCallback(() => {
    loadSummary().catch(() => {})
    setVersion(v => v + 1)
  }, [loadSummary])
  useLiveRefresh(follow)
  const refresh = () => {
    reload()
    follow()
  }
  const choice = useChannelChoice(channel, summary, refresh)
  const { canWrite } = choice

  // ── One product ──
  const [open, setOpen] = useState(NONE)
  const [busy, setBusy] = useState(NONE)
  const hold = async (key: string, run: () => Promise<unknown>) => {
    setBusy(b => flip(b, key, true))
    await run()
    setBusy(b => flip(b, key, false))
  }
  const act = useRef({
    choose: (_p: ChannelProduct, _listed: boolean): void => {},
    send: (_p: ChannelProduct): void => {},
  })
  act.current = {
    choose: (p, listed) =>
      void hold(p.id, async () => {
        const there = (p.states.live ?? 0) + (p.states.sent ?? 0)
        const ok = await choice.choose({ ids: [p.id] }, listed, { name: p.name, there, theirs: Math.min(there, p.theirs - p.kept) })
        if (ok) setRows(all => all.map(r => (r.id === p.id ? { ...r, listed: listed ? Math.max(r.options, 1) : 0 } : r)))
      }),
    send: p => void hold(`send ${p.id}`, () => choice.send({ ids: [p.id] })),
  }
  const chooseUnit = ({ unit, name: of, units }: UnitSwitch, listed: boolean) => {
    const there = units.filter(u => u.state === 'live' || u.state === 'sent')
    return choice.choose({ units: [unit] }, listed, { name: of, there: there.length, theirs: there.filter(u => u.theirs).length })
  }
  const { sends, takesOff } = summary ?? { sends: false, takesOff: false }
  /** The button when something of it waits to be sent, or to go off sale. */
  const sendLabel = useCallback(
    (p: ChannelProduct) => {
      if (canWrite && sends && (p.states.not_sent || p.states.problem)) return t('channelProducts.send', { channel: name })
      return canWrite && takesOff && p.still > p.kept ? t('channelProducts.sendNow') : null
    },
    [canWrite, sends, takesOff, t, name]
  )

  // ── Many ──
  const [ticked, setTicked] = useState(NONE)
  // Everything the filters match, loaded or not: the server gets the filters, not the products.
  const [all, setAll] = useState(false)
  const [tickedFor, setTickedFor] = useState(filters)
  const pick = (next: Keys) => {
    setAll(false)
    setTicked(next)
  }
  if (tickedFor !== filters) {
    setTickedFor(filters)
    pick(NONE)
  }
  const selected = useMemo(() => new Set(all ? rows.map(p => p.id) : ticked), [all, ticked, rows])

  // ── The table ──
  const toggle = useCallback(
    (p: ChannelProduct) => (
      <Toggle checked={p.listed > 0} disabled={!canWrite || busy.has(p.id)} onChange={on => act.current.choose(p, on)} ariaLabel={t('channelProducts.onChannel', { product: p.name, channel: name })} />
    ),
    [canWrite, busy, t, name]
  )
  const row = useCallback((p: ChannelProduct) => ({ p, open: open.has(p.id), onOpen: () => setOpen(o => flip(o, p.id)) }), [open])
  const cols = useMemo<DataCol<ChannelProduct>[]>(() => {
    const word = (v: string | null) => (
      <span className="block max-w-[10rem] truncate" title={v ?? undefined}>
        {v || '-'}
      </span>
    )
    return [
      { key: 'name', label: t('amazon.cols.product'), sortParam: 'name', render: p => <ProductCell {...row(p)} /> },
      { key: 'brand', label: t('merchant.cols.brand'), sortParam: 'brand', hideBelow: 'lg', render: p => word(p.brand) },
      { key: 'category', label: t('merchant.cols.category'), sortParam: 'category', hideBelow: 'xl', render: p => word(p.category) },
      { key: 'price', label: t('amazon.cols.price'), sortParam: 'price', num: true, render: p => <Price of={p} /> },
      { key: 'stock', label: t('amazon.cols.stock'), sortParam: 'stock', num: true, render: p => <Stock of={p} /> },
      ...(silent ? [] : [{ key: 'state', label: t('amazon.cols.state'), wrap: true, render: (p: ChannelProduct) => <StateCell channel={channel} of={p} /> }]),
      { key: 'on', label: t('channelProducts.on', { channel: name }), render: toggle },
    ]
  }, [t, row, toggle, silent, channel, name])
  const rowActions = useCallback(
    (p: ChannelProduct) => {
      const label = sendLabel(p)
      return label ? [{ key: 'send', label, icon: Send, busy: busy.has(`send ${p.id}`), onSelect: () => act.current.send(p) }] : []
    },
    [sendLabel, busy]
  )
  const options = (p: ChannelProduct) => open.has(p.id) && <OptionList channel={channel} p={p} version={version} canWrite={canWrite} onSwitch={chooseUnit} />

  const [ruling, setRuling] = useState(false)

  if (error) return <LoadFailed error={error} retry={load} />
  if (!summary || !fields) return <ChannelProductsLoading channel={channel} />

  const to = (q: string) => `${pathname}?tab=${tab}&${q}`
  const missing = `state=${encodeURIComponent('not_sent|blocked')}${inactive ? '' : '&is_active=true'}`
  return (
    <div className="space-y-4">
      {!summary.connected && <p className="text-sm text-foreground-muted">{t('channelProducts.notConnected', { channel: name })}</p>}

      <WidgetArea area={`${channel}.products.kpis`} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi key="chosen" label={t('channelProducts.cards.chosen')} value={t('channelProducts.cards.chosenOf', { chosen: f.number(summary.chosen), all: f.number(summary.products) })} href={to('listed=true')} />
        <Kpi key="live" label={t('channelProducts.cards.live')} value={f.number(summary.live)} href={to('state=live')} />
        <Kpi key="problem" label={t('channelProducts.cards.problem')} value={f.number(summary.problem)} href={to('state=problem')} />
        <Kpi key="waiting" label={t('channelProducts.cards.waiting')} value={f.number(summary.waiting)} href={to(missing)} />
      </WidgetArea>

      <ListFilters entity={entity} fields={fields} search={SEARCH} noun={t('channelProducts.noun')} tab={tab} exportable>
        {canWrite && <IconButton icon={ListPlus} label={t('channelProducts.rule.title')} onClick={() => setRuling(true)} />}
      </ListFilters>

      {canWrite && selected.size > 0 && (
        <SelectionBar
          name={name}
          all={all}
          number={all ? total : ticked.size}
          total={total}
          sends={sends}
          onAll={() => setAll(true)}
          onClear={() => pick(NONE)}
          run={async what => {
            const target: Picked = all ? { filter: filters } : { ids: [...ticked] }
            if (await (what === 'send' ? choice.send(target) : choice.choose(target, what === 'on'))) pick(NONE)
          }}
        />
      )}

      <DataTable
        rows={rows}
        infinite={list}
        cols={cols}
        rowKey={p => p.id}
        selectable={canWrite}
        selection={{ selected, onChange: pick }}
        exportKey={entity}
        noun={t('channelProducts.noun')}
        empty={t('channelProducts.empty')}
        detail={options}
        rowActions={canWrite ? rowActions : undefined}
        mobileCard={p => {
          const label = sendLabel(p)
          return (
            <ProductCard
              channel={channel}
              row={row(p)}
              picked={selected.has(p.id)}
              onPick={canWrite ? () => pick(flip(selected, p.id)) : undefined}
              toggle={toggle(p)}
              onSend={label ? { label, run: () => act.current.send(p), busy: busy.has(`send ${p.id}`) } : undefined}
            >
              {options(p)}
            </ProductCard>
          )
        }}
      />

      {choice.dialog}
      {ruling && <NewProductsDialog channel={channel} reach={summary} rule={summary.rule} undecided={summary.undecided} onClose={() => setRuling(false)} onSaved={refresh} />}
    </div>
  )
}

function LoadFailed({ error, retry }: { error: string; retry: () => void }) {
  const tc = useTranslations('common')
  return (
    <ErrorState
      body={error}
      actionNode={
        <button type="button" onClick={retry} className="control-md border border-border-default text-foreground hover:bg-surface-secondary">
          {tc('actions.retry')}
        </button>
      }
    />
  )
}

const barCls = 'control-md whitespace-nowrap border border-border-default text-foreground hover:bg-surface-secondary disabled:opacity-50 max-md:px-2'

/** What to do with the ticked products; it stays in view while the list scrolls. */
function SelectionBar({
  name,
  all,
  number,
  total,
  sends,
  onAll,
  onClear,
  run,
}: {
  name: string
  all: boolean
  number: number
  total: number
  sends: boolean
  onAll: () => void
  onClear: () => void
  run: (what: 'on' | 'off' | 'send') => Promise<void>
}) {
  const t = useTranslations('admin.marketing.channelProducts')
  const tk = useTranslations('admin.kit')
  const f = useStoreFormatters()
  const [busy, setBusy] = useState(false)
  const act = async (what: 'on' | 'off' | 'send') => {
    setBusy(true)
    await run(what)
    setBusy(false)
  }
  return (
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-accent-500/50 bg-surface-elevated px-4 py-3 shadow-sm max-md:px-3">
      <p className="text-sm font-medium text-foreground">{all ? t('pick.all', { count: f.number(number) }) : tk('filters.selected', { count: f.number(number) })}</p>
      {!all && total > number && (
        <button type="button" onClick={onAll} disabled={busy} className="text-start text-sm font-medium text-accent-600 hover:underline max-md:min-h-control dark:text-accent-400">
          {t('pick.matching', { count: f.number(total) })}
        </button>
      )}
      <div className="ms-auto flex flex-wrap items-center gap-2 max-md:ms-0 max-md:grid max-md:w-full max-md:grid-cols-2">
        <button type="button" onClick={() => void act('on')} disabled={busy} className={barCls}>
          {t('pick.on', { channel: name })}
        </button>
        <button type="button" onClick={() => void act('off')} disabled={busy} className={barCls}>
          {t('pick.off', { channel: name })}
        </button>
        {sends && (
          <button type="button" onClick={() => void act('send')} disabled={busy} className={barCls}>
            {t('send', { channel: name })}
          </button>
        )}
        <button type="button" onClick={onClear} disabled={busy} className="control-md whitespace-nowrap text-foreground-muted hover:text-foreground max-md:px-2">
          {tk('table.clearSelection')}
        </button>
      </div>
    </div>
  )
}

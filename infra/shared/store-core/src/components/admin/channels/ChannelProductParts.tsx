'use client'

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ChevronDown, Send } from 'lucide-react'
import AdminImage from '@/components/admin/AdminImage'
import { Badge } from '@/components/admin/kit/core'
import { fetchJson } from '@/components/admin/kit/infinite'
import { useColumnCard, useOwnColumnLines } from '@/components/admin/kit/own-columns'
import { Sk } from '@/components/admin/kit/skeleton'
import type { Tone } from '@/components/admin/kit/tones'
import CopySku from '@/components/ui/CopySku'
import Ltr from '@/components/ui/Ltr'
import Toggle from '@/components/ui/Toggle'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { PRODUCT_STATES, productChannel, type ProductChannel, type ProductState } from '@/lib/channels/product-channels'
import type { ChannelProduct, ChannelUnit } from '@/lib/channels/product-list'
import { ap } from '@/lib/shared/admin-path'
import { ListedStock, type StockEdit } from './ListedStock'

// What a product, and each of its options, shows in the list of a sales channel's products (ChannelProducts).

const STATE_TONE: Record<ProductState, Tone> = { live: 'green', sent: 'blue', problem: 'red', not_sent: 'muted', blocked: 'amber' }

type Standing = Pick<ChannelProduct, 'states' | 'reason' | 'still' | 'kept' | 'listed' | 'options' | 'active'>

/** What became of it at the channel, with the reason in words. */
export function StateCell({ channel, of }: { channel: ProductChannel; of: Standing }) {
  const t = useTranslations('admin.marketing.channelProducts')
  const f = useStoreFormatters()
  const { name, off } = productChannel(channel)
  const states = PRODUCT_STATES.filter(s => of.states[s])
  const reason = of.reason ?? (of.states.blocked && !of.active ? t('inactive') : null)
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex flex-wrap gap-1">
        {/* i18n-keys: admin.marketing.channelProducts.state.* */}
        {states.map(s => (
          <Badge key={s} tone={STATE_TONE[s]}>
            {t(`state.${s}`)}
            {of.options > 1 && ` ${f.number(of.states[s]!)}`}
          </Badge>
        ))}
        {of.still > 0 && <Badge tone="amber">{t('still')}</Badge>}
        {!states.length && !of.still && !of.listed && <span className="text-xs text-foreground-muted">{t('notListed')}</span>}
      </div>
      {reason && (
        <p className="line-clamp-2 text-xs text-foreground-muted [overflow-wrap:anywhere]" title={reason}>
          {reason}
        </p>
      )}
      {/* i18n-keys: admin.marketing.channelProducts.off.* */}
      {of.still > of.kept && <p className="text-xs text-foreground-muted">{t(`off.${off}`)}</p>}
      {of.kept > 0 && <p className="text-xs text-foreground-muted">{of.options > 1 ? t('theirsOptions', { count: of.kept, shown: f.number(of.kept), channel: name }) : t('theirsOne', { channel: name })}</p>}
    </div>
  )
}

export function Price({ of }: { of: { price: number | null; price_to?: number | null } }) {
  const f = useStoreFormatters()
  if (of.price == null) return <>-</>
  return <span className="tabular-nums">{of.price_to != null ? `${f.money(of.price)} – ${f.money(of.price_to)}` : f.money(of.price)}</span>
}

export function Stock({ of }: { of: { stock: number | null; stock_status: string | null } }) {
  const f = useStoreFormatters()
  if (of.stock == null) return <>-</>
  const tone = of.stock <= 0 || of.stock_status === 'Out of Stock' ? 'text-red-600 dark:text-red-400' : of.stock_status === 'Low Stock' ? 'text-amber-700 dark:text-amber-400' : 'text-foreground'
  return <span className={`tabular-nums ${tone}`}>{f.number(of.stock)}</span>
}

/** The stock where no column head names it. */
function NamedStock(props: Parameters<typeof Stock>[0]) {
  const t = useTranslations('admin.marketing')
  return (
    <>
      {t('amazon.cols.stock')} <Stock {...props} />
    </>
  )
}

const Sku = ({ sku }: { sku: string | null }) =>
  sku ? (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1 font-mono text-xs text-foreground-muted">
      <span className="truncate" title={sku}>
        <Ltr>{sku}</Ltr>
      </span>
      <CopySku sku={sku} />
    </span>
  ) : null

export interface RowProps {
  p: ChannelProduct
  /** Its options are open. */
  open: boolean
  onOpen: () => void
}

/** "5 of 7 options": opens them. Nothing for a product without. */
function OptionsButton({ p, open, onOpen, className }: RowProps & { className: string }) {
  const t = useTranslations('admin.marketing.channelProducts')
  const f = useStoreFormatters()
  if (!p.options) return null
  return (
    <button type="button" onClick={onOpen} aria-expanded={open} className={`items-center gap-0.5 text-xs font-medium text-accent-600 dark:text-accent-400 ${className}`}>
      {t('options', { listed: f.number(p.listed), all: f.number(p.options) })}
      <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
    </button>
  )
}

/** Picture, name, SKU and what is under it. */
function Head({ p, children }: { p: ChannelProduct; children: ReactNode }) {
  const tc = useTranslations('common')
  return (
    <div className="flex min-w-0 items-center gap-3">
      <AdminImage src={p.image} alt="" wrapperClassName="relative h-10 w-10 shrink-0 overflow-hidden rounded-md" className="h-full w-full object-cover" />
      <div className="min-w-0 flex-1">
        <Link href={ap(`/admin/products/${p.id}`)} title={p.name} className="block text-sm font-medium text-foreground hover:text-accent-500 max-md:relative max-md:hit-44 md:max-w-[16rem] md:truncate lg:max-w-[20rem]">
          <span className="max-md:line-clamp-2">{p.name}</span>
        </Link>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          <Sku sku={p.sku} />
          {!p.active && <Badge>{tc('status.inactive')}</Badge>}
        </div>
        {children}
      </div>
    </div>
  )
}

/** A row's first cell: the product, and its options to open. */
export const ProductCell = (row: RowProps) => (
  <Head p={row.p}>
    <OptionsButton {...row} className="mt-0.5 flex hover:underline" />
  </Head>
)

// ── Options ─────────────────────────────────────────────────────────────────

export interface UnitSwitch {
  /** The option, or one of its sub-options. */
  unit: { productId: string; variantId: string; subVariantId?: string | null }
  name: string
  /** What of it is listed now, for the question. */
  units: ChannelUnit[]
}

const unitStanding = (u: ChannelUnit, active: boolean): Standing => ({
  states: u.state ? { [u.state]: 1 } : {},
  reason: u.reason,
  still: u.still ? 1 : 0,
  kept: u.still && u.theirs ? 1 : 0,
  listed: u.listed ? 1 : 0,
  options: 1,
  active,
})

/** A product's options, each with its switch; those with sub-options have these under them. */
export function OptionList({
  channel,
  p,
  version,
  canWrite,
  stock,
  onSwitch,
}: {
  channel: ProductChannel
  p: ChannelProduct
  /** Goes up when something changed: the options load again. */
  version: number
  canWrite: boolean
  /** Missing on feeds, which take no numbers. */
  stock?: StockEdit
  onSwitch: (s: UnitSwitch, listed: boolean) => Promise<unknown>
}) {
  const t = useTranslations('admin.marketing.channelProducts')
  const [units, setUnits] = useState<ChannelUnit[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const f = useStoreFormatters()
  const { name, silent } = productChannel(channel)

  const load = useCallback(
    (signal?: AbortSignal) =>
      fetchJson<{ units: ChannelUnit[] }>(`/api/admin/channels/${channel}/products/${p.id}`, signal)
        .then(d => {
          setUnits(d.units)
          setError(null)
        })
        .catch(e => signal?.aborted || setError(e instanceof Error ? e.message : String(e))),
    [channel, p.id]
  )
  useEffect(() => {
    const c = new AbortController()
    void load(c.signal)
    return () => c.abort()
  }, [load, version])

  if (!units)
    return error ? (
      <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
    ) : (
      <div className="space-y-2">
        {Array.from({ length: Math.min(p.options, 4) }).map((_, i) => (
          <Sk key={i} className="h-8 w-full" />
        ))}
      </div>
    )

  const flip = async (key: string, s: UnitSwitch, listed: boolean) => {
    setBusy(key)
    await onSwitch(s, listed)
    setBusy(null)
  }
  const line = (key: string, label: string | null, s: UnitSwitch, own: ChannelUnit | null, under = false) => {
    const on = s.units.some(u => u.listed)
    return (
      <li key={key} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-3 py-2 ${stock ? 'md:grid-cols-[minmax(0,2fr)_minmax(0,7rem)_minmax(0,4rem)_5rem_minmax(0,2fr)_auto]' : 'md:grid-cols-[minmax(0,2fr)_minmax(0,7rem)_minmax(0,4rem)_minmax(0,2fr)_auto]'} ${under ? 'ps-8' : ''}`}>
        <div className="min-w-0">
          <p className="truncate text-sm text-foreground" title={label ?? undefined}>
            {label || '-'}
          </p>
          {own ? <Sku sku={own.sku} /> : <p className="text-xs text-foreground-muted">{t('options', { listed: f.number(s.units.filter(u => u.listed).length), all: f.number(s.units.length) })}</p>}
        </div>
        <div className={`md:order-last ${stock ? 'md:col-start-6' : 'md:col-start-5'}`}>
          <Toggle size="sm" checked={on} disabled={!canWrite || busy !== null} onChange={next => void flip(key, s, next)} ariaLabel={t('onChannel', { product: s.name, channel: name })} />
        </div>
        {own && (
          <>
            <p className="text-sm text-foreground-secondary max-md:col-span-2 md:text-end">
              <Price of={own} />
              <span className="md:hidden">
                {' · '}
                <NamedStock of={own} />
              </span>
            </p>
            <p className="text-sm max-md:hidden md:text-end">
              <Stock of={own} />
            </p>
            {stock && (
              <div className="flex items-center gap-2 text-sm max-md:col-span-2 md:justify-end">
                <span className="text-xs text-foreground-muted md:hidden">{t('stock.title')}</span>
                <ListedStock value={own.listed_stock} name={s.name} target={{ units: [s.unit] }} edit={stock} />
              </div>
            )}
            {!silent && (
              <div className="max-md:col-span-2">
                <StateCell channel={channel} of={unitStanding(own, p.active)} />
              </div>
            )}
          </>
        )}
      </li>
    )
  }

  // One entry per option; the rows come in its order.
  const options = [...new Set(units.flatMap(u => u.variant_id ?? []))].map(id => units.filter(u => u.variant_id === id))
  return (
    <ul className="divide-y divide-border-default/60 rounded-lg border border-border-default bg-surface-secondary">
      {options.map(of => {
        const [first] = of
        const variantId = first.variant_id!
        const label = first.option
        const whole: UnitSwitch = { unit: { productId: p.id, variantId }, name: [p.name, label].filter(Boolean).join(', '), units: of }
        if (!first.sub_variant_id) return line(variantId, label, whole, first)
        return [
          line(variantId, label, whole, null),
          ...of.map(u =>
            line(
              u.sub_variant_id!,
              u.sub_option,
              { unit: { productId: p.id, variantId, subVariantId: u.sub_variant_id }, name: [whole.name, u.sub_option].filter(Boolean).join(', '), units: [u] },
              u,
              true
            )
          ),
        ]
      })}
    </ul>
  )
}

/** Phones: a product as a card. */
export function ProductCard({
  channel,
  row,
  picked,
  onPick,
  toggle,
  onSend,
  stock,
  ownId,
  children,
}: {
  channel: ProductChannel
  row: RowProps
  picked: boolean
  /** Missing for who may only look. */
  onPick?: () => void
  toggle: ReactNode
  /** Something of it waits to be sent, or to go off sale. */
  onSend?: { label: string; run: () => void; busy: boolean }
  /** The number it shows on the channel; missing on feeds. */
  stock?: ReactNode
  /** Inside a table with own columns: the row's id, so the card shows the person's columns once they chose them. */
  ownId?: string
  children?: ReactNode
}) {
  const t = useTranslations('admin.marketing.channelProducts')
  const { silent } = productChannel(channel)
  const { p } = row
  const own = useColumnCard(ownId)
  const lines = useOwnColumnLines(ownId)
  const pick = onPick && (
    <label className="relative hit-44 mt-3 inline-flex shrink-0">
      <input type="checkbox" checked={picked} onChange={onPick} aria-label={t('pick.product', { product: p.name })} />
    </label>
  )
  const send = onSend && (
    <button type="button" onClick={onSend.run} disabled={onSend.busy} className="control-md w-full border border-border-default text-foreground disabled:opacity-50">
      <Send className="h-4 w-4" aria-hidden />
      {onSend.label}
    </button>
  )
  // The person's columns: the product, its state and price first, then theirs; ticking and sending stay.
  if (own)
    return (
      <div data-list-card="" className="space-y-2 rounded-xl border border-border-default bg-surface-elevated p-3 max-md:p-4">
        <div className="flex items-start gap-3">
          {pick}
          <div className="min-w-0 flex-1">{own}</div>
        </div>
        {send}
        {children}
      </div>
    )
  return (
    <div data-list-card="" className="space-y-2 rounded-xl border border-border-default bg-surface-elevated p-3 max-md:p-4">
      <div className="flex items-start gap-3">
        {pick}
        <div className="min-w-0 flex-1">
          <Head p={p}>
            <p className="mt-1 text-xs text-foreground-secondary">
              <Price of={p} /> · <NamedStock of={p} />
              {(p.brand || p.category) && <span className="text-foreground-muted"> · {[p.brand, p.category].filter(Boolean).join(' · ')}</span>}
            </p>
          </Head>
        </div>
        <div className="mt-2 shrink-0">{toggle}</div>
      </div>
      {!silent && <StateCell channel={channel} of={p} />}
      {stock && (
        <div className="flex min-h-control items-center justify-between gap-3 text-sm">
          <span className="text-foreground-secondary">{t('stock.title')}</span>
          {stock}
        </div>
      )}
      <OptionsButton {...row} className="flex min-h-control w-full justify-between" />
      {send}
      {lines}
      {children}
    </div>
  )
}

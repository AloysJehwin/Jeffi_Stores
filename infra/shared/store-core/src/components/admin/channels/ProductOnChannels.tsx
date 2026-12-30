'use client'

import { useCallback, useEffect, useState, type SyntheticEvent } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { fetchJson } from '@/components/admin/kit/infinite'
import { Sk } from '@/components/admin/kit/skeleton'
import Toggle from '@/components/ui/Toggle'
import { useHasScopes } from '@/contexts/AdminScopesContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { PRODUCT_CHANNELS, productChannel, productsPath, type ProductChannel } from '@/lib/channels/product-channels'
import type { ChannelProduct } from '@/lib/channels/product-list'
import type { Reach } from '@/lib/channels/product-send'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { ap } from '@/lib/shared/admin-path'
import { standingOf, useChannelChoice } from './ChannelChoice'
import { StateCell } from './ChannelProductParts'

// One product on every sales channel: a switch for each, and what became of it there (the product form, tab Channels).

interface OnChannel extends Reach {
  channel: ProductChannel
  /** Null for what no channel can sell: a draft, a digital product. */
  product: ChannelProduct | null
}

const READ_SCOPES = PRODUCT_CHANNELS.map(c => productChannel(c).readScope)

/** What is ticked in the question is no edit of the product the form around it holds. */
const keep = (e: SyntheticEvent) => e.stopPropagation()

export default function ProductOnChannels({ productId, active, version }: { productId: string; /** Only fetch while it shows. */ active: boolean; /** Changes when the product was saved. */ version: number }) {
  const t = useTranslations('admin.marketing.channelProducts')
  const tc = useTranslations('admin.core')
  const seen = Object.values(useHasScopes(READ_SCOPES)).filter(Boolean).length
  const [channels, setChannels] = useState<OnChannel[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const on = active && seen > 0

  const load = useCallback(
    (signal?: AbortSignal) =>
      fetchJson<{ channels: OnChannel[] }>(`/api/admin/channels/products?product=${productId}`, signal)
        .then(d => {
          setChannels(d.channels)
          setError(null)
        })
        .catch(e => signal?.aborted || setError(e instanceof Error ? e.message : String(e))),
    [productId]
  )
  useEffect(() => {
    if (!on) return
    const c = new AbortController()
    void load(c.signal)
    return () => c.abort()
  }, [on, load, version])
  useLiveRefresh(() => void (on && load()))

  const rows = channels?.filter(c => c.product)
  if (!seen || (rows && !rows.length)) return null
  return (
    <section onInput={keep} onChange={keep} className="space-y-3 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">{tc('nav.groups.salesChannels')}</h3>
      <p className="text-xs text-foreground-muted">{t('atOnce')}</p>
      {rows ? (
        <ul className="divide-y divide-border-default rounded-lg border border-border-default">
          {rows.map(r => (
            <ChannelRow key={r.channel} row={r} p={r.product!} onChanged={() => void load()} />
          ))}
        </ul>
      ) : error ? (
        <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
      ) : (
        <div className="space-y-2">
          {Array.from({ length: seen }).map((_, i) => (
            <Sk key={i} className="h-10 w-full" />
          ))}
        </div>
      )}
    </section>
  )
}

function ChannelRow({ row, p, onChanged }: { row: OnChannel; p: ChannelProduct; onChanged: () => void }) {
  const t = useTranslations('admin.marketing.channelProducts')
  const f = useStoreFormatters()
  const { channel } = row
  const { name, silent } = productChannel(channel)
  const choice = useChannelChoice(channel, row, onChanged)
  const [busy, setBusy] = useState(false)
  // Moves with the answer to the click; the next load has the word.
  const [on, setOn] = useState(p.listed > 0)
  useEffect(() => setOn(p.listed > 0), [p])

  async function flip(listed: boolean) {
    setBusy(true)
    if (await choice.choose({ ids: [p.id] }, listed, standingOf(p))) setOn(listed)
    setBusy(false)
  }

  return (
    <li className="flex items-start gap-3 px-3 py-2.5">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex flex-wrap items-baseline gap-x-3 text-sm font-medium text-foreground">
          {name}
          {p.options > 0 && (
            <Link href={ap(productsPath(channel, p.sku || p.name))} className="text-xs font-medium text-accent-600 hover:underline dark:text-accent-400">
              {t('options', { listed: f.number(p.listed), all: f.number(p.options) })}
            </Link>
          )}
        </p>
        {!silent && <StateCell channel={channel} of={p} />}
      </div>
      <Toggle checked={on} disabled={!choice.canWrite || busy} onChange={next => void flip(next)} ariaLabel={t('on', { channel: name })} />
      {choice.dialog}
    </li>
  )
}

'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Dialog } from '@/components/admin/kit/dialog'
import { fetchJson } from '@/components/admin/kit/infinite'
import { useHasScopes } from '@/contexts/AdminScopesContext'
import { PRODUCT_CHANNELS, productChannel, type ProductChannel } from '@/lib/channels/product-channels'
import type { Moved } from '@/lib/channels/product-choice'
import type { Reach } from '@/lib/channels/product-send'
import { useChannelChoice, type Picked } from './ChannelChoice'
import { pickedCls } from './PickedBar'

const WRITE_SCOPES = PRODUCT_CHANNELS.map(c => productChannel(c).writeScope)

/** The channels whose products this person may choose. */
export function useMyChannels(): ProductChannel[] {
  const may = useHasScopes(WRITE_SCOPES)
  return PRODUCT_CHANNELS.filter(c => may[productChannel(c).writeScope])
}

/** Puts the picked products on the store's sales channels or takes them off, one channel after the other. */
export default function SalesChannelsDialog({ what, picked, onClose }: { what: Picked; /** What is picked, in words. */ picked: string; onClose: (changed: boolean) => void }) {
  const tc = useTranslations('admin.core')
  const channels = useMyChannels()
  const [reach, setReach] = useState<Partial<Record<ProductChannel, Reach>>>({})
  const [changed, setChanged] = useState(false)
  // Filters may ask for just what is changed here ("Not listed on Amazon"): the picked products stay the same ones.
  const [moved, setMoved] = useState<Moved[]>([])
  const target: Picked = 'filter' in what && moved.length ? { ...what, moved } : what

  useEffect(() => {
    const c = new AbortController()
    // Only for the words after a change and "Send now".
    fetchJson<{ channels: ({ channel: ProductChannel } & Reach)[] }>('/api/admin/channels/products', c.signal)
      .then(d => setReach(Object.fromEntries(d.channels.map(x => [x.channel, x]))))
      .catch(() => {})
    return () => c.abort()
  }, [])

  return (
    <Dialog open onClose={() => onClose(changed)} size="lg" title={tc('nav.groups.salesChannels')} description={picked}>
      <ul className="-my-2 divide-y divide-border-default">
        {channels.map(c => (
          <ChannelLine
            key={c}
            channel={c}
            reach={reach[c] ?? null}
            what={target}
            onChanged={batch => {
              setChanged(true)
              if (batch) setMoved(all => [...all, { channel: c, batch }])
            }}
          />
        ))}
      </ul>
    </Dialog>
  )
}

function ChannelLine({ channel, reach, what, onChanged }: { channel: ProductChannel; reach: Reach | null; what: Picked; onChanged: (batch?: string) => void }) {
  const t = useTranslations('admin.marketing.channelProducts')
  const { name } = productChannel(channel)
  const choice = useChannelChoice(channel, reach, onChanged)
  const [busy, setBusy] = useState(false)
  const choose = async (listed: boolean) => {
    setBusy(true)
    await choice.choose(what, listed)
    setBusy(false)
  }
  return (
    <li className="flex flex-wrap items-center gap-2 py-2.5">
      <p className="min-w-24 flex-1 text-sm font-medium text-foreground">{name}</p>
      <button type="button" onClick={() => void choose(true)} disabled={busy} className={pickedCls}>
        {t('pick.on', { channel: name })}
      </button>
      <button type="button" onClick={() => void choose(false)} disabled={busy} className={pickedCls}>
        {t('pick.off', { channel: name })}
      </button>
      {choice.dialog}
    </li>
  )
}

'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Badge, btnGhost, btnPrimary } from '@/components/admin/kit/core'

// The cards of "Add a sales channel": each channel the store's country offers, what it does, whether it is
// connected and what the seller needs for it. The page passes the channels' own texts already translated.

export interface ChannelOfferRow {
  id: string
  name: string
  /** The repository holds no logos: letters on the channel's colour, or a neutral tile without one. */
  mark: { letters: string; color: string | null }
  line: string
  needs: string
  /** null when it has no connection of its own to show. */
  connected: boolean | null
  /** null when the reader may not open it. */
  href: string | null
}

export function ChannelMark({ letters, color }: ChannelOfferRow['mark']) {
  return (
    <span
      aria-hidden
      className={`flex size-10 shrink-0 items-center justify-center rounded-lg text-sm font-bold ${color ? 'text-white' : 'bg-surface-secondary text-foreground'}`}
      style={color ? { backgroundColor: color } : undefined}
    >
      {letters}
    </span>
  )
}

export default function ChannelOffers({ title, rows }: { title: string; rows: ChannelOfferRow[] }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('admin.core')
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{title}</h2>
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map(row => (
          <li key={row.id} data-channel={row.id} className="flex min-w-0 flex-col gap-3 rounded-xl border border-border-default bg-surface-elevated p-4">
            <div className="flex items-center gap-3">
              <ChannelMark {...row.mark} />
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-sm font-semibold text-foreground">{row.name}</h3>
                {row.connected !== null && (
                  <Badge tone={row.connected ? 'green' : 'muted'}>{tc(row.connected ? 'shell.connections.state.connected' : 'shell.connections.state.none')}</Badge>
                )}
              </div>
              {row.href && (
                <Link href={row.href} className={row.connected === false ? btnPrimary : btnGhost}>
                  {t(row.connected === false ? 'marketplace.console.connectButton' : 'marketplace.offers.open')}
                </Link>
              )}
            </div>
            {row.line && <p className="text-sm text-foreground-muted">{row.line}</p>}
            {row.needs && (
              <div>
                <p className="text-xs font-medium text-foreground-muted">{t('marketplace.offers.needs')}</p>
                <p className="mt-0.5 text-sm text-foreground">{row.needs}</p>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

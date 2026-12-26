'use client'

import { useTranslations } from 'next-intl'
import type { LucideIcon } from 'lucide-react'
import { LookNote, useOwnCard } from '@controller/components/controller/own-card'
import { CountUp, Stagger, StaggerItem } from '../../_ui/motion'

export interface PriceTile { key: string; label: string; price: number | undefined; icon: LucideIcon }

/** The current price of one send or one document, as the server read them from the pricing sheet. */
export default function LivePrices({ title, items, notes, columns = 'grid-cols-2 lg:grid-cols-4' }: { title: string; items: PriceTile[]; notes: string[]; columns?: string }) {
  const t = useTranslations('controller.ecom')
  const { look, attrs } = useOwnCard()
  const priced = items.filter((i): i is PriceTile & { price: number } => typeof i.price === 'number')
  if (!priced.length) return null
  return (
    <section {...attrs} data-card="" className="rounded-2xl border border-border-default bg-surface-elevated p-5 max-md:p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-foreground-muted">
          {title}
          <LookNote look={look} />
        </h2>
        <span className="inline-flex items-center gap-2 text-xs text-foreground-secondary">
          <span aria-hidden className="ecom-live-dot" />
          {t('site.api.livePrices')}
        </span>
      </div>
      <Stagger as="ul" className={`mt-4 grid gap-3 ${columns}`}>
        {priced.map(({ key, label, price, icon: Icon }) => (
          <StaggerItem key={key} as="li" className="min-w-0">
            <div data-card="" className="ecom-lift h-full rounded-2xl org-sand p-4">
              <Icon aria-hidden className="h-5 w-5 org-burgundy-text" />
              <CountUp value={price} format="inr" decimals={price % 1 ? 2 : 0} className="mt-3 block font-display text-2xl font-black text-foreground" />
              <span className="mt-0.5 block text-xs font-semibold text-foreground-secondary [overflow-wrap:anywhere]">{label}</span>
            </div>
          </StaggerItem>
        ))}
      </Stagger>
      {notes.map(n => <p key={n} className="mt-2 text-xs text-foreground-muted">{n}</p>)}
    </section>
  )
}

'use client'

import { useTranslations } from 'next-intl'
import Link from '@/components/i18n/LocaleLink'
import { businessSectionPublic, type BusinessAccountTile } from '@/lib/catalog/homepage-sections'
import { humanizeLabel } from '@/lib/shared/format'
import { useShopperPrices } from '@/components/visitor/useShopperPrices'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useBusinessHome } from './BusinessHomeProvider'
import { SectionHeading, SignInPrompt, SkeletonBlocks } from './parts'
import type { BusinessSection } from './business-home'

const TILE = 'ui-card bg-surface-elevated rounded-2xl border border-border-default p-5 flex flex-col'
const TILE_LINK = 'mt-auto pt-4 text-sm text-accent-500 hover:text-accent-400 font-semibold transition-colors'

/** Company, recent orders, payments due, open quotes and the sales contact. */
export default function BusinessAccount({ section }: { section: BusinessSection }) {
  const t = useTranslations('storefront.home.business')
  const ta = useTranslations('account')
  const prices = useShopperPrices()
  // GSTIN is the Indian name; stores abroad keep the number under a plain tax ID label.
  const india = useStoreConfig().region?.isIndia !== false
  const fmt = useStoreFormatters()
  // i18n-keys: account.orders.status.*
  const statusLabel = (s: string) => {
    const key = `orders.status.${s.replace(/_([a-z])/g, (_, c) => c.toUpperCase())}`
    return ta.has(key) ? ta(key) : humanizeLabel(s)
  }
  const { status, data, href } = useBusinessHome()
  const pub = businessSectionPublic(section)
  if (!pub?.account) return null
  const eyebrow = section.eyebrow ?? t('account.eyebrow')
  const title = section.title ?? t('account.title')
  const tileTitles: Record<BusinessAccountTile, string> = {
    orders: t('account.recentOrders'),
    payments: t('account.paymentsDue'),
    quotes: t('quotes.open'),
  }

  if (status === 'visitor') {
    if (pub.visitor !== 'signin') return null
    return (
      <SignInPrompt
        eyebrow={eyebrow}
        title={title}
        message={t('accountSignIn')}
      />
    )
  }
  if (status === 'error') return null

  const { tiles, contact } = pub.account
  const account = data?.account
  const cols = tiles.length >= 3 ? 'md:grid-cols-3' : tiles.length === 2 ? 'md:grid-cols-2' : ''

  const tile = (kind: BusinessAccountTile) => {
    if (kind === 'orders') {
      const orders = account?.recentOrders ?? []
      return (
        <>
          {orders.length === 0 ? (
            <p className="text-sm text-foreground-secondary">{t('account.noOrders')}</p>
          ) : (
            <ul className="space-y-2">
              {orders.map(o => (
                <li key={o.id}>
                  <Link
                    href={href(`/business/account/orders/${o.id}`)}
                    className="flex items-center justify-between gap-3 text-sm hover:text-accent-500 transition-colors"
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold text-foreground truncate">{o.orderNumber}</span>
                      <span className="block text-xs text-foreground-muted">
                        {statusLabel(o.status)} · {fmt.date(o.createdAt)}
                      </span>
                    </span>
                    <span className="font-semibold text-foreground shrink-0">{prices.money(o.total)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link href={href('/business/account/orders')} className={TILE_LINK}>
            {t('account.viewAllOrders')}
          </Link>
        </>
      )
    }
    if (kind === 'payments') {
      const due = account?.paymentsDue ?? { count: 0, total: 0 }
      return (
        <>
          <p className="text-3xl font-black text-foreground">{prices.money(due.total)}</p>
          <p className="text-sm text-foreground-secondary mt-1">
            {due.count === 0 ? t('account.nothingDue') : t('account.unpaid', { count: due.count })}
          </p>
          <Link href={href('/business/account/orders')} className={TILE_LINK}>
            {t('account.viewOrders')}
          </Link>
        </>
      )
    }
    const open = data?.quotes?.open ?? 0
    return (
      <>
        <p className="text-3xl font-black text-foreground">{open}</p>
        <p className="text-sm text-foreground-secondary mt-1">{t('account.inProgress', { count: open })}</p>
        <Link href={href('/business/quotes')} className={TILE_LINK}>
          {t('account.viewQuotes')}
        </Link>
      </>
    )
  }

  return (
    <section className="py-12 md:py-16 bg-surface-secondary">
      <div className="container mx-auto px-4">
        <SectionHeading eyebrow={eyebrow} title={title} />

        {status === 'loading' ? (
          <div className={`grid grid-cols-1 gap-5 ${cols}`}>
            <SkeletonBlocks count={Math.max(tiles.length, 1)} className="h-40" />
          </div>
        ) : (
          <div className="space-y-5">
            <div className="ui-card bg-surface-elevated rounded-2xl border border-border-default p-5 flex flex-wrap items-center gap-x-4 gap-y-1">
              <p className="text-lg font-bold text-foreground">{data?.company.name || t('account.company')}</p>
              {data?.company.gstNumber && (
                <p className="text-sm text-foreground-secondary">{t(india ? 'account.gstin' : 'account.taxId', { number: data.company.gstNumber })}</p>
              )}
            </div>

            {tiles.length > 0 && (
              <div className={`grid grid-cols-1 gap-5 ${cols}`}>
                {tiles.map(kind => (
                  <div key={kind} className={TILE}>
                    <h3 className="ui-heading text-xs font-black uppercase tracking-[0.15em] text-foreground-muted mb-3">
                      {tileTitles[kind]}
                    </h3>
                    {tile(kind)}
                  </div>
                ))}
              </div>
            )}

            {contact && (
              <div className="ui-card bg-surface-elevated rounded-2xl border border-border-default p-5">
                <h3 className="ui-heading text-xs font-black uppercase tracking-[0.15em] text-foreground-muted mb-2">
                  {t('account.contact')}
                </h3>
                {contact.name && <p className="font-bold text-foreground">{contact.name}</p>}
                <div className="flex flex-wrap gap-x-6 gap-y-1 mt-1 text-sm">
                  {contact.email && (
                    <a href={`mailto:${contact.email}`} className="text-accent-500 hover:text-accent-400">
                      {contact.email}
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

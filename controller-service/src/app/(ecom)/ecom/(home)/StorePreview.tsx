'use client'

import { useTranslations } from 'next-intl'
import { Check, ShoppingBag } from 'lucide-react'
import { usePlatformMoney } from '@/hooks/usePlatformMoney'
import { BrowserFrame } from '../BrowserFrame'
import ProductArt from '../_demo/ProductArt'
import { storeSlug } from '../_ui/store-name'

// i18n-keys: controller.ecom.site.home.v3.preview.items.*

// A sample shelf: names in the visitor's language, prices in the platform's money.
const ITEMS = [
  { key: 'mug', category: 'Kitchen', price: 549 },
  { key: 'tote', category: 'Fashion', price: 1199 },
  { key: 'lamp', category: 'Home', price: 799 },
] as const
const SAMPLE_SLUG = 'yourshop'
const ORDER_NUMBER = 1042

/** The store a visitor would get, drawn in code: their shop name and address, a shelf, and an order coming in. */
export default function StorePreview({ name }: { name: string }) {
  const t = useTranslations('controller.ecom')
  const money = usePlatformMoney()
  const shown = name.trim() || t('site.home.v3.preview.defaultName')
  const slug = storeSlug(name) || SAMPLE_SLUG
  const initial = Array.from(shown)[0]?.toLocaleUpperCase() ?? ''
  const first = ITEMS[0]
  return (
    <div className="min-w-0">
      <div role="img" aria-label={t('site.home.v3.preview.alt', { name: shown })} className="relative pb-14 sm:pb-10">
        <BrowserFrame alt="" caption={`${slug}.jeffistores.in`}>
          <div className="bg-surface-elevated">
            <div className="flex items-center gap-3 border-b border-border-default px-4 py-3 sm:px-5">
              <span className="ecom-accent-bg inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-display text-sm font-black">{initial}</span>
              <span dir="auto" className="min-w-0 flex-1 truncate font-display text-base font-black text-foreground sm:text-lg">
                {shown}
              </span>
              <span className="hidden text-xs text-foreground-secondary sm:inline">{t('site.home.v3.preview.shop')}</span>
              <span className="hidden text-xs text-foreground-secondary sm:inline">{t('site.home.v3.preview.about')}</span>
              <ShoppingBag className="h-4 w-4 shrink-0 text-foreground" aria-hidden />
            </div>
            <div className="org-sand m-3 rounded-2xl px-5 py-6 sm:m-4 sm:px-6 sm:py-8">
              <p className="org-burgundy-text text-[11px] font-bold uppercase tracking-[0.18em]">{t('site.home.v3.preview.eyebrow')}</p>
              <p className="mt-2 max-w-xs font-display text-xl font-black leading-tight text-foreground sm:text-2xl">{t('site.home.v3.preview.headline')}</p>
              <span className="ecom-accent-bg mt-4 inline-flex rounded-full px-4 py-1.5 text-xs font-bold">{t('site.home.v3.preview.shopNow')}</span>
            </div>
            <ul className="grid grid-cols-3 gap-2 px-3 pb-4 sm:gap-3 sm:px-4 sm:pb-5">
              {ITEMS.map(item => (
                <li key={item.key} className="min-w-0">
                  <ProductArt category={item.category} className="block aspect-square w-full rounded-xl" />
                  <p className="mt-1.5 truncate text-xs text-foreground-secondary">{t(`site.home.v3.preview.items.${item.key}`)}</p>
                  <p className="text-sm font-bold text-foreground">{money(item.price)}</p>
                </li>
              ))}
            </ul>
          </div>
        </BrowserFrame>
        <div className="ecom-float-slow absolute bottom-0 start-3 w-64 max-w-[85%] rounded-2xl border border-border-default bg-surface-elevated p-3.5 shadow-lg shadow-black/[0.08] sm:-start-4">
          <p className="flex items-center gap-2 text-xs font-bold text-foreground">
            <span aria-hidden className="ecom-live-dot" />
            {t('site.home.v3.preview.newOrder', { number: String(ORDER_NUMBER) })}
          </p>
          <p className="mt-1 truncate text-sm text-foreground-secondary">
            {t('site.home.v3.preview.orderLine', { item: t(`site.home.v3.preview.items.${first.key}`), amount: money(first.price) })}
          </p>
          <p className="org-sage org-sage-text mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold">
            <Check className="h-3 w-3" aria-hidden />
            {t('site.home.v3.preview.paid')}
          </p>
        </div>
      </div>
      <p className="mt-3 text-sm text-foreground-muted">{t('site.home.v3.preview.note')}</p>
    </div>
  )
}

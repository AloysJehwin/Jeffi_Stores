'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowRight, Check, Store, X } from 'lucide-react'
import type { StorePlanOffer } from '@controller/lib/showcase/state'
import { bookMoney } from '@controller/lib/region/plan-price-book'
import { cardCls, cardTitleCls } from '../../_components/surface'

const POINTS = ['orders', 'payments', 'stock', 'delivery'] as const
const hiddenKey = (siteId: string) => `showcase-upgrade-hidden:${siteId}`
/** The store application, at its plan choice; the workspace's name and details come along (onboard UpgradeWizard). */
export const UPGRADE_HREF = '/onboard?mode=add-store'

/** Whether the owner put the offer away for this site; the "…" menu keeps the way to a store. */
export function useUpgradeHidden(siteId: string): [boolean | null, () => void] {
  const [hidden, setHidden] = useState<boolean | null>(null)
  useEffect(() => {
    try {
      setHidden(localStorage.getItem(hiddenKey(siteId)) === '1')
    } catch {
      setHidden(false)
    }
  }, [siteId])
  const hide = () => {
    setHidden(true)
    try {
      localStorage.setItem(hiddenKey(siteId), '1')
    } catch {}
  }
  return [hidden, hide]
}

/** A calm offer to move up to a store: what a store adds, from what price, and that the business comes along. */
export default function UpgradeOffer({ plans, onHide }: { plans: StorePlanOffer[]; onHide: () => void }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const from = plans.length ? plans.reduce((a, b) => (b.price < a.price ? b : a)) : null
  return (
    <section aria-labelledby="upgrade-offer" className={`${cardCls} relative`}>
      <button
        type="button"
        onClick={onHide}
        aria-label={t('showcase.upgrade.hide')}
        title={t('showcase.upgrade.hide')}
        className="absolute end-2 top-2 inline-flex h-control w-control items-center justify-center rounded-full text-foreground-muted transition-colors hover:bg-surface-secondary hover:text-foreground"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
      <div className="flex items-start gap-4 pe-8">
        <span aria-hidden className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full org-sand org-burgundy-text max-md:hidden">
          <Store className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="upgrade-offer" className={cardTitleCls}>
            {t('showcase.upgrade.title')}
          </h2>
          <p className="mt-1 text-sm text-foreground-secondary [text-wrap:pretty]">{t('showcase.upgrade.body')}</p>
          {/* i18n-keys: controller.ecom.showcase.upgrade.points.* */}
          <ul className="mt-3 grid gap-2 text-sm text-foreground sm:grid-cols-2">
            {POINTS.map(p => (
              <li key={p} className="flex min-w-0 gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 org-gold-text" aria-hidden />
                <span className="min-w-0 break-words">{t(`showcase.upgrade.points.${p}`)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-foreground-secondary">{t('showcase.upgrade.carry')}</p>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <Link href={UPGRADE_HREF} className="inline-flex max-w-full items-center justify-center gap-1.5 rounded-full border border-border-default px-5 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-surface-secondary max-md:min-h-control max-md:w-full max-md:py-1.5">
              <span className="min-w-0 break-words">{t('showcase.upgrade.action')}</span> <ArrowRight className="h-4 w-4 shrink-0 rtl:rotate-180" aria-hidden />
            </Link>
            {from && <span className="text-sm text-foreground-secondary max-md:w-full max-md:text-center">{t('showcase.upgrade.from', { price: bookMoney(from, from.price, locale) })}</span>}
          </div>
        </div>
      </div>
    </section>
  )
}

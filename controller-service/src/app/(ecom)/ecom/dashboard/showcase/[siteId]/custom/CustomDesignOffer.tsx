'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowRight, Sparkles } from 'lucide-react'
import { priceText } from '@controller/lib/showcase-custom/price-text'
import type { CustomView, Price } from '@controller/lib/showcase-custom/types'
import { primaryBtn, secondaryBtn } from '../../../../onboard/ui'
import { readCustom } from './api'

// The custom design where a site's designs are chosen and on its page: the offer, or where the site's design stands,
// with the way to its page. Nothing at all while the switch is off and nothing was paid for (the route answers 404),
// before the site exists, or while there is no design and nothing to order (no price in the wallet's currency).

// i18n-keys: controller.ecom.showcaseCustom.offer.*
const STATUS: Record<string, string> = { wishes: 'wishes', openings: 'working', building: 'working', checking: 'working', changing: 'working', choose: 'choose', ready: 'ready', taken: 'taken' }

export default function CustomDesignOffer({ siteId, tenantSlug, className = '' }: { siteId: string | null | undefined; tenantSlug?: string; className?: string }) {
  const t = useTranslations('controller.ecom.showcaseCustom')
  const locale = useLocale()
  const [state, setState] = useState<{ design: CustomView | null; price: Price | null } | null>(null)
  const query = tenantSlug ? `?tenant=${encodeURIComponent(tenantSlug)}` : ''

  useEffect(() => {
    if (!siteId) return
    let live = true
    readCustom(`/api/ecom/showcase/${siteId}/custom${query}`).then(a => {
      if (live && a.ok) setState({ design: a.design ?? null, price: a.price ?? null })
    })
    return () => {
      live = false
    }
  }, [siteId, query])

  if (!siteId || !state) return null
  const d = state.design
  const status = d ? STATUS[d.stage] : undefined
  if (!status && !state.price) return null
  const href = `/dashboard/showcase/${siteId}/custom${query}`

  return (
    <section className={`flex flex-wrap items-center gap-4 rounded-2xl border border-border-default bg-surface-elevated p-5 max-md:p-4 ${className}`}>
      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full org-gold-soft ecom-accent-text">
        <Sparkles className="h-5 w-5" aria-hidden />
      </span>
      <div className="min-w-[min(100%,16rem)] flex-1 space-y-1 break-words">
        <p className="text-sm font-semibold text-foreground">{t('offer.heading')}</p>
        <p className="text-sm text-foreground-secondary">
          {status ? t(`offer.${status === 'taken' && d?.live !== 'new' ? 'takenOld' : status}`) : t('offer.text', { price: priceText(state.price!, locale) })}
          {d?.stage === 'failed' && ` ${d.refunded && d.paid ? t('failedRefunded', { price: priceText(d.paid, locale) }) : t('failedFree')}`}
        </p>
      </div>
      <Link href={href} className={`${status ? secondaryBtn : primaryBtn} max-md:w-full`}>
        {status ? t('open') : t('offer.start')} <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden />
      </Link>
    </section>
  )
}

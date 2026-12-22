'use client'

import { useState, useEffect } from 'react'
import { useTranslations } from 'next-intl'
import LocaleLink from '@/components/i18n/LocaleLink'
import Slides from '@/components/visitor/slides/Slides'
import type { PublicOffer } from '@/lib/payments/razorpay-offers'

// Offers were hardcoded here: HDFC, ICICI, Kotak, SBI and RuPay deals that do not exist on this
// Razorpay account. Customers were shown discounts they could never receive. The list now comes
// from the account's real active offers, and the component renders nothing when there are none.

const AUTO_MS = 3500

const GRADIENTS = [
  'from-blue-700 to-blue-900',
  'from-indigo-700 to-indigo-900',
  'from-orange-600 to-orange-800',
  'from-purple-700 to-purple-900',
  'from-rose-700 to-rose-900',
  'from-emerald-700 to-emerald-900',
]

export default function RazorpayOffers() {
  const t = useTranslations('checkout')
  const [offers, setOffers] = useState<PublicOffer[]>([])

  useEffect(() => {
    let cancelled = false
    fetch('/api/razorpay/offers')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!cancelled && Array.isArray(d?.offers)) setOffers(d.offers)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  if (offers.length === 0) return null

  const subtitle = (o: PublicOffer) => {
    // i18n-keys: checkout.offers.methods.*
    const methods = o.methods.map(m => (t.has(`offers.methods.${m}`) ? t(`offers.methods.${m}`) : m))
    return [...o.issuers, ...methods].join(' · ')
  }

  return (
    <div className="mt-4">
      <div className="flex items-center gap-2 mb-2">
        <svg
          className="w-3.5 h-3.5 text-accent-500 shrink-0"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2} aria-hidden="true">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z"
          />
        </svg>
        <span className="ui-heading text-[10px] font-semibold text-foreground-secondary uppercase tracking-wide">
          {t('offers.heading')}
        </span>
      </div>

      {/* Each slide links to the T&C, so the dots no longer sit inside a link. */}
      <Slides
        layout="fade"
        ariaLabel={t('offers.ariaLabel')}
        itemLabel="offer"
        autoplay={AUTO_MS}
        className="ui-card relative rounded-lg overflow-hidden h-11 sm:h-10"
        slideClassName="duration-500"
        dots={{ size: 'sm', label: i => t('offers.dot', { number: i + 1 }), className: 'absolute right-2 bottom-1.5 z-20' }}
      >
        {offers.map((offer, i) => (
          <LocaleLink
            key={offer.id}
            href="/legal/terms-and-conditions#5a-bank-offers-cashback"
            title={t('offers.terms')}
            className={`absolute inset-0 flex items-center gap-3 px-3 bg-gradient-to-r ${GRADIENTS[i % GRADIENTS.length]}`}
          >
            <svg
              className="w-3.5 h-3.5 text-white/70 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2} aria-hidden="true">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z"
              />
            </svg>
            <span className="text-[11px] text-white/90 truncate">{offer.title}</span>
            {subtitle(offer) && (
              <span className="text-[10px] text-white/60 shrink-0 ml-auto hidden sm:block">{subtitle(offer)}</span>
            )}
          </LocaleLink>
        ))}
      </Slides>
    </div>
  )
}

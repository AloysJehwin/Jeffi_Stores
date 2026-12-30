'use client'

import { updateChannelsLabel, useMessagingChannels } from '@/hooks/useStoreFlags'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import Link from '@/components/i18n/LocaleLink'
import { useLocale, useTranslations } from 'next-intl'
import { formatList } from '@jeffi/i18n'
import { useShopperPrices } from '@/components/visitor/useShopperPrices'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import ProductImageGallery from './ProductImageGallery'
import { ownerRibbon } from '@/lib/catalog/ribbon'
import { isEuropeanStore } from '@/lib/legals/europe'
import dynamic from 'next/dynamic'
import { DocumentList } from '@/components/media/MediaItemView'

import ProductActions from './ProductActions'
import BusinessPriceBadge from './BusinessPriceBadge'
import RazorpayOffers from './RazorpayOffers'
import ProductWarningBadges from '@/components/shared/ProductWarningBadges'
import ReviewSummaryLink from './pdp/ReviewSummaryLink'
import {
  ProductPageProvider,
  useProductPage,
  type PolicyProps,
  type ProductPageInput,
  type ProductPageState,
} from './pdp/ProductPageProvider'

// Players and 3D load only when a product has such media.
const ProductMediaGallery = dynamic(() => import('@/components/media/ProductMediaGallery'), { ssr: false })

export const DeliveryInfo = ({
  returnAllowed,
  returnDays,
  replacementAllowed,
  replacementDays,
  isCodAllowed,
  freeShippingThreshold = 500,
}: PolicyProps) => {
  const t = useTranslations('storefront.product.delivery')
  const tc = useTranslations('common')
  const locale = useLocale()
  const channels = useMessagingChannels()
  const updatesVia =
    locale === 'en'
      ? updateChannelsLabel(channels)
      : formatList([channels.whatsapp && 'WhatsApp', channels.sms && 'SMS', t('email')].filter(Boolean) as string[], locale)
  const threshold = useShopperPrices().plain(freeShippingThreshold)
  // UPI, net banking and wallets are India's; abroad the payment card keeps only the secure-checkout lines.
  const abroad = useStoreConfig().region?.isIndia === false
  // No courier collects returns abroad, and in Europe a shopper may send goods back without their packaging and has
  // more than 48 hours to report a fault.
  const europe = isEuropeanStore(useStoreConfig().region?.country)
  const storeEmail = useStoreConfig().identity?.email
  const [activePolicy, setActivePolicy] = useState<null | {
    label: string
    sub: string
    detail: string
    bullets: string[]
    color: string
    href: string
    hrefLabel: string
    icon: React.ReactNode
  }>(null)

  const items = [
    {
      icon: (
        <svg
          className="w-7 h-7"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round" aria-hidden="true">
          <path d="M9 17a2 2 0 11-4 0 2 2 0 014 0zM19 17a2 2 0 11-4 0 2 2 0 014 0z" />
          <path d="M13 16V5a1 1 0 00-1-1H4a1 1 0 00-1 1v11m10 0h-3M6 16H3m4-7h6l3 5" />
        </svg>
      ),
      label: t('free.label'),
      sub: t('free.subAbove', { amount: threshold }),
      detail: t('free.detailAbove', { amount: threshold }),
      bullets: [t('free.time'), t('free.sameDay'), t('free.tracking', { channels: updatesVia }), t('free.areas')],
      color: 'bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400',
      href: '/legal/shipping-policy',
      hrefLabel: t('free.link'),
    },
    {
      icon: (
        <svg
          className="w-7 h-7"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round" aria-hidden="true">
          <path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
        </svg>
      ),
      label: returnAllowed ? t('returns.label') : t('returns.labelNo'),
      sub: returnAllowed ? t('returns.sub', { days: returnDays }) : t('returns.subNo'),
      detail: returnAllowed ? t('returns.detail', { days: returnDays }) : t('returns.detailNo'),
      bullets: returnAllowed
        ? [t('returns.raise', { days: returnDays }), ...(europe ? [] : [t('returns.unused')]), ...(abroad ? [] : [t('returns.refund'), t('returns.pickup')])]
        : [t('returns.review'), ...(europe ? [] : [t('returns.damaged')]), t('returns.wrong'), t('returns.team')],
      color: returnAllowed
        ? 'bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400'
        : 'bg-red-50 dark:bg-red-900/20 text-red-500 dark:text-red-400',
      href: '/legal/return-refund-policy',
      hrefLabel: t('returns.link'),
    },
    {
      icon: (
        <svg
          className="w-7 h-7"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round" aria-hidden="true">
          <path d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" />
        </svg>
      ),
      label: replacementAllowed ? t('replacement.label') : t('replacement.labelNo'),
      sub: replacementAllowed ? t('replacement.sub', { days: replacementDays }) : t('replacement.subNo'),
      detail: replacementAllowed ? t('replacement.detail', { days: replacementDays }) : t('replacement.detailNo'),
      bullets: replacementAllowed
        ? [
            t('replacement.request', { days: replacementDays }),
            t('replacement.defects'),
            t('replacement.photos'),
            t('replacement.dispatch'),
          ]
        : [
            t('replacement.damaged'),
            t('replacement.incorrect'),
            t('replacement.warranty'),
            ...(storeEmail ? [t('replacement.contact', { email: storeEmail })] : []),
          ],
      color: replacementAllowed
        ? 'bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400'
        : 'bg-red-50 dark:bg-red-900/20 text-red-500 dark:text-red-400',
      href: '/legal/return-refund-policy',
      hrefLabel: t('returns.link'),
    },
    {
      icon: (
        <svg
          className="w-7 h-7"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round" aria-hidden="true">
          <path d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
        </svg>
      ),
      label: t('genuine.label'),
      sub: t('genuine.sub'),
      detail: t('genuine.detail'),
      bullets: [t('genuine.sourced'), t('genuine.noFakes'), t('genuine.inspection'), t('genuine.warranty')],
      color: 'bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400',
      href: '/legal/warranty-policy',
      hrefLabel: t('genuine.link'),
    },
    {
      icon: (
        <svg
          className="w-7 h-7"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round" aria-hidden="true">
          <path d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
        </svg>
      ),
      label: t('payment.label'),
      sub: t('payment.sub'),
      detail: t('payment.detail'),
      bullets: [
        t('payment.ssl'),
        ...(abroad ? [] : [t('payment.methods')]),
        // "Prepaid only" sets a product apart from India's cash on delivery.
        ...(isCodAllowed ? [t('payment.cod')] : abroad ? [] : [t('payment.prepaid')]),
        t('payment.confirm'),
      ],
      color: 'bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400',
      href: '/legal/terms',
      hrefLabel: t('payment.link'),
    },
  ]

  // In Europe faulty goods go by the law, not by a number of days, and nobody has set a guarantee, an inspection or an
  // authorised dealer: the replacement tile says only what applies, and "100% Genuine" stays away.
  const tiles = europe
    ? [
        items[0],
        items[1],
        {
          ...items[2],
          label: t('faulty.label'),
          sub: t('faulty.sub'),
          detail: t('faulty.detail'),
          bullets: storeEmail ? [t('replacement.contact', { email: storeEmail })] : [],
          color: 'bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400',
        },
      ]
    : items.slice(0, 4)
  // With no free-delivery threshold (lib/shipping/delivery-settings) nothing is free, so the "free above" tile is left
  // out, as on the front page (honestTrustTiles); an odd last tile spans the row.
  const grid = freeShippingThreshold <= 0 ? tiles.slice(1) : tiles

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 items-stretch">
        {grid.map((item, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setActivePolicy(item)}
            className={`ui-btn flex flex-col sm:flex-row items-start gap-2.5 p-3 rounded-xl border border-border-default bg-surface hover:bg-surface-secondary hover:border-accent-300 transition-colors group h-full overflow-hidden text-start w-full${grid.length % 2 && i === grid.length - 1 ? ' col-span-2' : ''}`}
          >
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${item.color}`}>
              {item.icon}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground leading-tight group-hover:text-accent-600 transition-colors">
                {item.label}
              </p>
              <p className="text-[11px] text-foreground-muted leading-snug mt-0.5">{item.sub}</p>
            </div>
          </button>
        ))}
      </div>

      {/* Policy popup modal — rendered via portal to avoid z-index/overflow clipping */}
      {activePolicy &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
            onClick={() => setActivePolicy(null)}
          >
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
            <div
              className="ui-raised relative bg-surface rounded-2xl border border-border-default shadow-2xl w-full max-w-sm p-5 max-md:p-4 space-y-4"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${activePolicy.color}`}>
                  {activePolicy.icon}
                </div>
                <div>
                  <p className="ui-heading text-base font-semibold text-foreground">{activePolicy.label}</p>
                  <p className="text-xs text-foreground-muted">{activePolicy.sub}</p>
                </div>
              </div>
              <p className="text-sm text-foreground-secondary leading-relaxed">{activePolicy.detail}</p>
              <ul className="space-y-2 empty:hidden">
                {activePolicy.bullets.map((b: string, i: number) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-foreground-secondary">
                    <svg
                      className="w-4 h-4 mt-0.5 shrink-0 text-accent-500"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2.5} aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                    {b}
                  </li>
                ))}
              </ul>
              <div className="flex items-center justify-between pt-1">
                <Link
                  href={activePolicy.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm font-medium text-accent-600 hover:underline flex items-center gap-1"
                >
                  {activePolicy.hrefLabel}
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"
                    />
                  </svg>
                </Link>
                <button
                  type="button"
                  onClick={() => setActivePolicy(null)}
                  className="ui-btn text-xs text-foreground-muted hover:text-foreground transition-colors px-3 py-1.5 max-md:min-h-control rounded-lg hover:bg-surface-secondary"
                >
                  {tc('actions.close')}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      <button
        type="button"
        onClick={() => setActivePolicy(items[4])}
        className="ui-btn w-full flex items-center gap-2.5 px-3 py-2.5 max-md:min-h-control rounded-xl border border-border-default bg-surface hover:bg-surface-secondary hover:border-accent-300 transition-colors group text-start"
      >
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${items[4].color}`}>
          {items[4].icon}
        </div>
        {/* The narrow column is for the Indian badges beside it; abroad, without them, the words keep one line. */}
        <span className={`text-[11px] font-medium text-foreground-muted group-hover:text-accent-600 transition-colors leading-tight shrink-0 ${abroad ? 'whitespace-nowrap' : 'w-10 max-md:w-min max-md:break-normal'}`}>
          {t('payment.label')}
        </span>
        <div className="flex items-center gap-1 flex-wrap ms-2">
          {!abroad && ['UPI', t('payment.cards'), t('payment.netBanking'), t('payment.wallets')].map(m => (
            <span
              key={m}
              className="ui-badge text-[10px] font-semibold text-foreground-secondary bg-surface-secondary border border-border-default px-1 py-0.5 rounded whitespace-nowrap"
            >
              {m}
            </span>
          ))}
          {isCodAllowed && (
            <span className="ui-badge text-[10px] font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700 px-1 py-0.5 rounded whitespace-nowrap">
              {t('payment.codBadge')}
            </span>
          )}
        </div>
      </button>
    </div>
  )
}

interface PincodeCheckerProps {
  pincode: string
  setPincode: (v: string) => void
  pincodeResult: { ok: boolean; message: string } | null
  setPincodeResult: (v: { ok: boolean; message: string } | null) => void
  pincodeChecking: boolean
  checkPincode: () => void
  pincodeRef: React.RefObject<HTMLInputElement>
}

export const PincodeChecker = ({
  pincode,
  setPincode,
  pincodeResult,
  setPincodeResult,
  pincodeChecking,
  checkPincode,
  pincodeRef,
}: PincodeCheckerProps) => {
  const t = useTranslations('storefront.product.delivery')
  // The check asks the courier about an Indian PIN code; stores abroad show none.
  const abroad = useStoreConfig().region?.isIndia === false
  if (abroad) return null
  return (
    <div className="ui-card mt-3 p-3 rounded-xl border border-border-default bg-surface-elevated">
      <p className="ui-heading text-xs font-semibold text-foreground-secondary mb-2 uppercase tracking-wide">{t('checkTitle')}</p>
      <div className="flex gap-2">
        <input
          ref={pincodeRef}
          type="text"
          inputMode="numeric"
          value={pincode}
          onChange={e => {
            setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))
            setPincodeResult(null)
          }}
          onKeyDown={e => e.key === 'Enter' && checkPincode()}
          placeholder={t('pincodePlaceholder')}
          autoComplete="postal-code"
          enterKeyHint="go"
          className="ui-input flex-1 min-w-0 text-base sm:text-sm px-3 py-2.5 max-md:h-control sm:py-2 rounded-lg border border-border-default bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent"
        />
        <button
          onClick={checkPincode}
          disabled={pincodeChecking}
          className="ui-btn shrink-0 min-h-[44px] max-md:min-h-control xl:min-h-0 text-sm font-semibold px-4 py-2 max-md:py-1.5 rounded-lg border border-border-default bg-surface hover:bg-surface-secondary text-foreground transition-colors disabled:opacity-60"
        >
          {pincodeChecking ? t('checking') : t('check')}
        </button>
      </div>
      {pincodeResult && (
        <p
          className={`text-xs mt-2 font-medium ${pincodeResult.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}
        >
          {pincodeResult.ok ? '✓ ' : '✗ '}
          {pincodeResult.message}
        </p>
      )}
    </div>
  )
}

/** The picture gallery, then the product's videos/3D and documents. */
export function PdpGallery({ page }: { page: ProductPageState }) {
  const { product } = page
  return (
    <>
      <ProductImageGallery
        images={page.images}
        productName={product.name}
        variantImages={page.variantImages}
        discountPct={product.discount_pct != null ? Number(product.discount_pct) : null}
        ribbon={ownerRibbon(product)}
      />

      <PdpMediaExtras page={page} />
    </>
  )
}

/** The selection's videos, 3D models and documents. */
export function PdpMediaExtras({ page }: { page: ProductPageState }) {
  const t = useTranslations('storefront.product.media')
  const { extras, docs } = page
  return (
    <>
      {extras.length > 0 && (
        <div className="mt-4">
          <p className="ui-heading mb-2 text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('extras')}</p>
          <ProductMediaGallery items={extras} ar aspect="aspect-video" />
        </div>
      )}
      {docs.length > 0 && (
        <div className="mt-4">
          <DocumentList items={docs} title={t('documents')} />
        </div>
      )}
    </>
  )
}

/** The pincode check, wired to the page's state. */
export function PdpPincodeChecker({ page }: { page: ProductPageState }) {
  return (
    <PincodeChecker
      pincode={page.pincode}
      setPincode={page.setPincode}
      pincodeResult={page.pincodeResult}
      setPincodeResult={page.setPincodeResult}
      pincodeChecking={page.pincodeChecking}
      checkPincode={page.checkPincode}
      pincodeRef={page.pincodeRef}
    />
  )
}

export function PdpWishlistButton({ page }: { page: ProductPageState }) {
  const t = useTranslations('storefront.product.wishlist')
  const { isInWishlist } = page
  return (
    <button
      onClick={page.handleWishlist}
      disabled={page.wishlistLoading}
      aria-label={isInWishlist ? t('remove') : t('add')}
      className="ui-btn w-11 max-md:w-control h-11 max-md:h-control rounded-full border border-border-secondary bg-surface-elevated hover:bg-surface-secondary flex items-center justify-center transition-all hover:scale-110 active:scale-95 disabled:opacity-60"
    >
      <svg
        className={`w-5 h-5 transition-transform duration-300 ${isInWishlist ? 'animate-heart-pulse' : ''}`}
        fill={isInWishlist ? 'currentColor' : 'none'}
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
        style={{ color: isInWishlist ? '#ef4444' : undefined }} aria-hidden="true">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
        />
      </svg>
    </button>
  )
}

export function PdpShareButton({ page }: { page: ProductPageState }) {
  const t = useTranslations('storefront.share')
  return (
    <button
      onClick={page.handleShare}
      aria-label={t('product')}
      className="ui-btn w-11 max-md:w-control h-11 max-md:h-control rounded-full border border-border-secondary bg-surface-elevated hover:bg-surface-secondary flex items-center justify-center text-foreground-secondary hover:text-accent-500 transition-colors"
    >
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z"
        />
      </svg>
    </button>
  )
}

/** Low-stock urgency, and the back-in-stock form for an out-of-stock product. */
export function PdpStockNotice({ page }: { page: ProductPageState }) {
  const t = useTranslations('storefront.product.stock')
  const { product } = page
  return (
    <div className="mb-4">
      {product.stock_status === 'Low Stock' && (
        <span className="ui-badge text-xs font-semibold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-700 px-2 py-0.5 rounded-full">
          {t('lowStock')}
        </span>
      )}
      {product.stock_status === 'Out of Stock' && (
        <div className="space-y-3">
          {page.notifySubmitted ? (
            <div className="flex items-center gap-2 text-sm text-green-700 dark:text-green-400 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-700 px-3 py-2 rounded-lg">
              <svg className="w-4 h-4 shrink-0" fill="currentColor" viewBox="0 0 20 20" aria-hidden="true">
                <path
                  fillRule="evenodd"
                  d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                  clipRule="evenodd"
                />
              </svg>
              {t('notifyDone')}
            </div>
          ) : (
            <div className="flex gap-2">
              <input
                type="email"
                value={page.notifyEmail}
                onChange={e => page.setNotifyEmail(e.target.value)}
                placeholder={t('emailPlaceholder')}
                className="ui-input flex-1 min-w-0 text-sm px-3 py-2 max-md:h-control rounded-lg border border-border-default bg-surface-elevated text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              />
              <button
                onClick={page.handleNotifyMe}
                className="ui-btn shrink-0 text-sm font-semibold px-4 py-2 max-md:min-h-control rounded-lg bg-primary-500 hover:bg-primary-600 text-white transition-colors"
              >
                {t('notifyMe')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** The built-in product details: gallery and delivery on one side, title, price and the buy buttons on the other. */
function ProductDetailBody({ page }: { page: ProductPageState }) {
  const t = useTranslations('storefront.product.delivery')
  // Razorpay's bank offers are Indian: abroad neither the strip nor its request runs.
  const abroad = useStoreConfig().region?.isIndia === false
  const { product, reviewSummary, isDigital, policy } = page
  return (
    <>
      {/* Image column — order-1 on mobile, natural on desktop */}
      <div className="order-1 lg:order-none">
        <PdpGallery page={page} />

        <div className="hidden lg:block mt-4">
          {isDigital ? (
            <div className="ui-card rounded-lg border border-border-default bg-surface-secondary/40 p-4 text-sm text-foreground-secondary">
              {t('digitalNote')}
            </div>
          ) : (
            <>
              <DeliveryInfo {...policy} />
              <PdpPincodeChecker page={page} />
            </>
          )}
        </div>
      </div>

      {/* Product info column — order-2 on mobile, natural on desktop */}
      <div className="order-2 lg:order-none">
        <div className="flex items-start justify-between gap-3 mb-4">
          <h1 className="ui-heading text-2xl sm:text-3xl font-bold text-foreground flex-1">{product.name}</h1>
          <div className="flex items-center gap-2 shrink-0 mt-1">
            {' '}
            <PdpWishlistButton page={page} />
            <PdpShareButton page={page} />
          </div>
        </div>

        {reviewSummary && <ReviewSummaryLink summary={reviewSummary} className="-mt-2 mb-4" />}

        <ProductWarningBadges fragile={product.fragile} hazardous={product.hazardous} flammable={product.flammable} />

        {/* Low stock urgency + notify me for out-of-stock */}
        <PdpStockNotice page={page} />

        {!page.hasVariants && <BusinessPriceBadge price={page.displayPrice} categoryId={product.categories?.id} />}

        <ProductActions s={page.purchase} />

        {!abroad && <RazorpayOffers />}

        {/* Product Specifications — rendered in page.tsx Specifications card */}
      </div>

      <div className="order-3 lg:hidden">
        <DeliveryInfo {...policy} />
        <PdpPincodeChecker page={page} />
      </div>
    </>
  )
}

function MountedProductDetail() {
  const page = useProductPage()
  return page ? <ProductDetailBody page={page} /> : null
}

/**
 * The product details. Inside a page's ProductPageProvider it reads that; on its own it mounts one from `product`.
 */
export default function ProductDetailClient(props: Partial<ProductPageInput>) {
  const mounted = useProductPage()
  if (mounted) return <ProductDetailBody page={mounted} />
  if (!props.product) return null
  return (
    <ProductPageProvider {...(props as ProductPageInput)}>
      <MountedProductDetail />
    </ProductPageProvider>
  )
}

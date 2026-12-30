'use client'

import { useTranslations } from 'next-intl'
import LocaleLink from '@/components/i18n/LocaleLink'
import { useCheckoutParts, type CheckoutParts } from './context'
import {
  BackToReview,
  CheckoutError,
  CheckoutMobileBar,
  CheckoutUpiDialog,
  DeliveryAddress,
  OrderItemsList,
  OrderNotes,
  PaymentMethod,
  PlaceOrderButton,
  SummaryLines,
} from './pieces'
import { demoTotal, type DemoLine } from '../cart/demo'
import { DemoTotals } from '../cart/demo-ui'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { DeliverySpeedPicker, OptionChargeNote } from '@/components/shared/DeliverySpeed'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { isEuropeanStore } from '@/lib/legals/europe'
import { sampleShopper } from '@/lib/site/sample-shopper'

// The checkout parts an AI checkout page places. They read the page's one checkout state (CheckoutProvider); only
// PaymentStep submits, through the checkout's own form, button and payment flow. With no checkout (the studio
// preview) each shows sample content, inert.

/** The checkout state once the order can be shown (null while it loads), and whether there is no checkout at all. */
function useReady(): { c: CheckoutParts | null; outside: boolean } {
  const c = useCheckoutParts()
  return { c: c?.phase === 'ready' ? c : null, outside: c === null }
}

const DEMO_SHOPPER = { name: 'Asha Verma', address: ['12, Lake View Road, Indiranagar', 'Bengaluru, Karnataka 560038'], phone: '+91 98450 12345', email: 'asha@example.com' }
const DEMO_METHODS = ['UPI', 'Cards, netbanking and wallets', 'Cash on delivery']
const DEMO_METHODS_ABROAD = ['Card', 'PayPal', 'Bank transfer']

/** The store's country when it is outside India, else null. */
function useAbroad(): string | null {
  const region = useStoreConfig().region
  return region?.isIndia === false ? region.country : null
}

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-foreground-muted">{label}</dt>
      <dd className="mt-1 text-sm font-medium text-foreground break-words">{value || '—'}</dd>
    </div>
  )
}

/** The shopper's contact details for this order: name and phone from the delivery address, email from the account. */
export function ContactFormPart({ className, demo = false }: { className?: string; demo?: boolean }) {
  const { c, outside } = useReady()
  const t = useTranslations('checkout')
  const abroad = useAbroad()
  if (!c && !(outside && demo)) return null
  const sample = abroad ? sampleShopper(abroad) : DEMO_SHOPPER
  const name = c ? c.address?.full_name || [c.user?.firstName, c.user?.lastName].filter(Boolean).join(' ') : sample.name
  return (
    <div className={className}>
      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Field label={t('parts.contactName')} value={name} />
        <Field label={t('parts.contactEmail')} value={c ? c.user?.email : sample.email} />
        <Field label={t('parts.contactPhone')} value={c ? c.address?.phone || c.user?.phone : sample.phone} />
      </dl>
      <LocaleLink href="/checkout/review" className="inline-flex items-center min-h-11 sm:min-h-0 mt-3 text-sm font-medium text-accent-600 dark:text-accent-400 hover:text-accent-700">
        {t('parts.change')}
      </LocaleLink>
    </div>
  )
}

/** The delivery address chosen on the review step, with Change back to it. */
export function AddressFormPart({ className, demo = false }: { className?: string; demo?: boolean }) {
  const { c, outside } = useReady()
  const abroad = useAbroad()
  if (c)
    return (
      <div className={className}>
        <DeliveryAddress c={c} />
      </div>
    )
  if (!outside || !demo) return null
  const sample = abroad ? sampleShopper(abroad) : DEMO_SHOPPER
  return (
    <div className={className}>
      <div className="flex justify-between items-center mb-4">
        {/* i18n-ignore */}
        <h2 className="ui-heading text-xl font-bold text-foreground">Delivery Address</h2>
        {/* i18n-ignore */}
        <span className="text-accent-600 dark:text-accent-400 text-sm font-medium">Change</span>
      </div>
      <div className="ui-card bg-surface p-4 rounded-lg">
        <p className="font-semibold text-foreground">{sample.name}</p>
        {sample.address.map((line, i) => (
          <p key={line} className={`text-foreground-secondary${i ? '' : ' mt-2'}`}>{line}</p>
        ))}
        <p className="text-foreground-secondary mt-2">Phone: {sample.phone}</p>
      </div>
    </div>
  )
}

/** Delivery for this address (the charge the store's rates give, any COD fee, the fast-delivery choice) and the order notes field. */
export function DeliveryOptionsPart({ notes = true, className, demo = false }: { notes?: boolean; className?: string; demo?: boolean }) {
  const { c, outside } = useReady()
  const t = useTranslations('checkout')
  const money = useStoreFormatters().money
  if (!c && !(outside && demo)) return null
  const charge = c ? c.shippingCharge : 0
  return (
    <div className={className}>
      <div className="space-y-2 text-sm">
        <div className="flex justify-between gap-4">
          <span className="text-foreground-secondary">{t('parts.delivery')}</span>
          <span className="shrink-0 whitespace-nowrap font-medium text-foreground">{charge == null ? t('parts.calculating') : charge === 0 ? t('parts.free') : money(charge)}</span>
        </div>
        {c && !!charge && <OptionChargeNote amount={c.optionCharge} />}
        {c && c.paymentMethod === 'cod' && c.codFee > 0 && (
          <div className="flex justify-between gap-4">
            <span className="text-foreground-secondary">{t('parts.codFee')}</span>
            <span className="shrink-0 whitespace-nowrap font-medium text-foreground">{money(c.codFee)}</span>
          </div>
        )}
      </div>
      {c?.fast?.quote && c.standardShippingCharge != null && (
        <DeliverySpeedPicker
          quote={c.fast.quote}
          chosen={c.fast.chosen}
          onChoose={c.fast.choose}
          disabled={c.isSubmitting}
          standardPrice={c.standardShippingCharge === 0 ? t('parts.free') : money(c.standardShippingCharge)}
        />
      )}
      {notes &&
        (c ? (
          <div className="mt-4">
            <OrderNotes c={c} />
          </div>
        ) : (
          <div className="mt-4">
            {/* i18n-ignore */}
            <h2 className="ui-heading text-xl font-bold text-foreground mb-4">Order Notes (Optional)</h2>
            <div className="ui-input w-full h-24 px-4 py-2 border border-border-secondary rounded-lg bg-surface text-foreground-muted">
              {/* i18n-ignore */}
              Any special instructions or requests...
            </div>
          </div>
        ))}
    </div>
  )
}

/** The lines being paid for and the totals (subtotal, GST, coupon, delivery, COD fee, total). */
export function OrderSummaryPart({ items = true, className, demo = [] }: { items?: boolean; className?: string; demo?: DemoLine[] }) {
  const { c, outside } = useReady()
  const money = useStoreFormatters().money
  if (c)
    return (
      <div className={className}>
        {items && (
          <div className="mb-6">
            <OrderItemsList c={c} />
          </div>
        )}
        <SummaryLines c={c} />
      </div>
    )
  if (!outside || !demo.length) return null
  return (
    <div className={className}>
      {items && (
        <div className="space-y-4 mb-6">
          {demo.map(l => (
            <div key={l.id} className="flex gap-4 pb-4 border-b border-border-default last:border-b-0">
              <div className="ui-media w-20 h-20 bg-surface-secondary rounded-lg overflow-hidden flex-shrink-0 border border-border-default">
                {l.image && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={l.image} alt={l.name} className="w-full h-full object-cover" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="ui-heading font-semibold text-foreground">{l.name}</h3>
                <p className="text-sm text-foreground-secondary mt-1">
                  {money(l.price)} × {l.qty}
                </p>
                <p className="text-sm font-semibold text-foreground mt-1">{money(l.price * l.qty)}</p>
              </div>
            </div>
          ))}
        </div>
      )}
      <DemoTotals lines={demo} delivery />
    </div>
  )
}

/** At checkout the coupon comes from the cart: show it when one applies, else point back to the cart. */
export function CheckoutCoupon({ c, className }: { c: CheckoutParts; className?: string }) {
  const t = useTranslations('checkout')
  const money = useStoreFormatters().money
  if (c.phase !== 'ready') return null
  if (c.couponCode && c.discountAmount > 0)
    return (
      <div className={className}>
        <div className="ui-card flex items-center justify-between gap-3 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg px-3 py-2">
          <p className="text-sm font-semibold text-green-700 dark:text-green-400">{t('parts.couponApplied', { code: c.couponCode })}</p>
          <span className="shrink-0 whitespace-nowrap text-sm font-medium text-green-700 dark:text-green-400">−{money(c.discountAmount)}</span>
        </div>
      </div>
    )
  if (c.isBuyNow) return null
  return (
    <div className={className}>
      <p className="text-sm text-foreground-secondary">
        {t.rich('parts.haveCoupon', {
          link: chunks => (
            <LocaleLink href="/cart" className="relative hit-44 font-medium text-accent-600 dark:text-accent-400 hover:text-accent-700">
              {chunks}
            </LocaleLink>
          ),
        })}
      </p>
    </div>
  )
}

/**
 * The locked payment step: the store's own payment choices, the place-order / pay button, the phone bottom bar and the
 * UPI dialog, in the checkout's one form. It takes no settings, so nothing in a design changes how an order is paid.
 */
export function PaymentStepPart({ demo = [] }: { demo?: DemoLine[] }) {
  const { c, outside } = useReady()
  const money = useStoreFormatters().money
  const abroad = useAbroad()
  if (c?.builtInPayment) return null
  if (c)
    return (
      <div data-payment-step>
        <form onSubmit={c.handleSubmitOrder}>
          <CheckoutError c={c} />
          <div className="mb-6">
            <PaymentMethod c={c} />
          </div>
          <PlaceOrderButton c={c} />
          <BackToReview />
          <CheckoutMobileBar c={c} />
        </form>
        <CheckoutUpiDialog c={c} />
      </div>
    )
  if (!outside) return null
  const total = demoTotal(demo)
  return (
    <div data-payment-step aria-hidden>
      {/* i18n-ignore */}
      <h2 className="ui-heading text-xl font-bold text-foreground mb-4">Payment Method</h2>
      <div className="space-y-3">
        {(abroad ? DEMO_METHODS_ABROAD : DEMO_METHODS).map((label, i) => (
          <div key={label} className={`flex items-center gap-3 rounded-lg border px-4 py-3 ${i === 0 ? 'border-accent-500 bg-accent-50 dark:bg-accent-900/20' : 'border-border-default'}`}>
            <span className={`w-4 h-4 rounded-full border-2 ${i === 0 ? 'border-accent-500 bg-accent-500' : 'border-border-secondary'}`} />
            <span className="text-sm font-medium text-foreground">{label}</span>
          </div>
        ))}
      </div>
      <span className="ui-btn mt-6 w-full bg-accent-500 text-white px-6 py-3 rounded-lg font-semibold flex items-center justify-center">
        {isEuropeanStore(abroad) ? 'Order and pay' : total > 0 ? `Pay ${money(total)}` : 'Place Order'}
      </span>
    </div>
  )
}

'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowRight } from 'lucide-react'
import { TIME_ZONE, intlTag } from '@jeffi/i18n'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import Toggle from '@/components/ui/Toggle'
import type { MultilingualState } from '@controller/lib/ecom/multilingual-state'
import { Card } from '../../_components/Card'
import { LineCouponNote } from '../../../_ui/CouponBill'
import { priceOf, withPrice, type Priced } from '../../../_ui/shown-price'

// The add-on's end is Jeffi's billing, on Indian time like the billing page.
const fmtDate = (iso: string, locale: string) => new Date(iso).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short', year: 'numeric', timeZone: TIME_ZONE })

/** The Multilingual add-on of one site: what it does and in which languages, its price, and a switch once it can be turned on.
 *  Until a monthly payment runs it can't: `lead` is the way there (the page's payment step), instead of a dead switch. */
export default function MultilingualCard({
  siteId,
  tenantSlug,
  initial,
  languages,
  lead = null,
  startsOn = null,
  onChange,
}: {
  siteId: string
  tenantSlug: string
  initial: MultilingualState & Priced
  /** The languages visitors can pick, in their own script. */
  languages: string
  lead?: { label: string; href: string } | null
  /** A line taken along in the site's free days starts with its first payment, on this day. */
  startsOn?: string | null
  /** After a change: the page's own payment step may have moved with it. */
  onChange?: (next: MultilingualState & Priced) => void
}) {
  const t = useTranslations('controller.ecom.showcaseMultilingual')
  const locale = useLocale()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [s, setS] = useState(initial)
  const [busy, setBusy] = useState(false)
  const price = t('price', { amount: priceOf(s).text })

  // Still in the free days: taken out, they end at once.
  const free = s.lineStatus === 'trial'

  async function act(action: 'add' | 'remove') {
    setBusy(true)
    let leaving = false
    try {
      const res = await fetch(`/api/ecom/showcase/${siteId}/multilingual?tenant=${encodeURIComponent(tenantSlug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(data.error || t('error'), 'error')
        return
      }
      if (data.checkoutUrl) {
        leaving = true
        window.location.href = data.checkoutUrl
        return
      }
      const next = withPrice(data as MultilingualState & Priced, s.price)
      setS(next)
      onChange?.(next)
      showToast(action === 'add' ? t('added') : free ? t('removedNow') : t('removed'), 'success')
    } catch {
      showToast(t('error'), 'error')
    } finally {
      if (!leaving) setBusy(false)
    }
  }

  async function change(next: boolean) {
    if (next) return act('add')
    const ok = await confirm({ title: t('confirmTitle'), message: free ? t('confirmMessageNow') : t('confirmMessage'), confirmLabel: t('confirmLabel'), variant: 'danger' })
    if (ok) await act('remove')
  }

  const on = s.lineStatus === 'active' || s.lineStatus === 'trial' || s.lineStatus === 'awaiting_payment'
  const locked = !on && !s.canAdd
  const note =
    s.lineStatus === 'trial' && startsOn
      ? t('startsOn', { date: fmtDate(startsOn, locale) })
      : s.lineStatus === 'awaiting_payment'
      ? t('waiting', { price })
      : s.lineStatus === 'ending'
        ? s.endsAt
          ? t('ending', { date: fmtDate(s.endsAt, locale) })
          : t('endingSoon')
        : on
          ? s.active
            ? t('on')
            : t('onUnpaid')
          : locked
            ? lead
              ? t('addWhenPaying')
              : t('needAutopay')
            : t('offer', { price })

  return (
    <Card title={t('heading')}>
      <p className="text-sm text-foreground-secondary [text-wrap:pretty]">{t('what', { languages })}</p>
      <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-border-default pt-4">
        <p className="min-w-[min(100%,16rem)] flex-1 text-sm text-foreground">{note}</p>
        {s.lineStatus === 'awaiting_payment' && s.checkoutUrl && (
          // Secondary: the page's one main button is its payment step.
          <a href={s.checkoutUrl} className="inline-flex max-w-full items-center justify-center rounded-full border border-border-default px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-surface-secondary max-md:min-h-control max-md:py-1.5">
            {t('approve')}
          </a>
        )}
        <span className="text-sm font-semibold tabular-nums text-foreground">{price}</span>
        {locked ? (
          lead && (
            // The page's own payment step: a plain anchor, so the browser scrolls and moves focus there.
            <a href={lead.href} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border-default px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-surface-secondary max-md:min-h-control max-md:py-1.5">
              <span className="min-w-0 break-words">{lead.label}</span> <ArrowRight className="h-4 w-4 shrink-0 rtl:rotate-180" aria-hidden />
            </a>
          )
        ) : (
          <Toggle checked={on} onChange={change} disabled={busy} ariaLabel={t('toggleAria')} />
        )}
      </div>
      <LineCouponNote coupon={s.coupon} className="mt-3 text-sm text-foreground-secondary" />
    </Card>
  )
}

'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { TIME_ZONE, intlTag } from '@jeffi/i18n'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import Toggle from '@/components/ui/Toggle'
import type { MultilingualState } from '@controller/lib/ecom/multilingual-state'
import { Card } from '../../_components/Card'
import { LineCouponNote } from '../../../_ui/CouponBill'

const inr = (n: number) => formatPlatformMoney(n, { fractionDigits: Number.isInteger(n) ? 0 : 2 })
// The add-on's end is Jeffi's billing, on Indian time like the billing page.
const fmtDate = (iso: string, locale: string) => new Date(iso).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short', year: 'numeric', timeZone: TIME_ZONE })

/** The Multilingual add-on of one site: a switch, its price and where it stands on the subscription. */
export default function MultilingualCard({ siteId, tenantSlug, initial }: { siteId: string; tenantSlug: string; initial: MultilingualState }) {
  const t = useTranslations('controller.ecom.showcaseMultilingual')
  const locale = useLocale()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [s, setS] = useState(initial)
  const [busy, setBusy] = useState(false)
  const price = t('price', { amount: inr(s.priceInr) })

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
      setS(data)
      showToast(action === 'add' ? t('added') : t('removed'), 'success')
    } catch {
      showToast(t('error'), 'error')
    } finally {
      if (!leaving) setBusy(false)
    }
  }

  async function change(next: boolean) {
    if (next) return act('add')
    const ok = await confirm({ title: t('confirmTitle'), message: t('confirmMessage'), confirmLabel: t('confirmLabel'), variant: 'danger' })
    if (ok) await act('remove')
  }

  const on = s.lineStatus === 'active' || s.lineStatus === 'trial' || s.lineStatus === 'awaiting_payment'
  const note =
    s.lineStatus === 'awaiting_payment'
      ? t('waiting', { price })
      : s.lineStatus === 'ending'
        ? s.endsAt
          ? t('ending', { date: fmtDate(s.endsAt, locale) })
          : t('endingSoon')
        : on
          ? s.active
            ? t('on')
            : t('onUnpaid')
          : !s.canAdd
            ? t('needAutopay')
            : t('offer', { price })

  return (
    <Card title={t('heading')}>
      <div className="flex flex-wrap items-center gap-4">
        <p className="min-w-[min(100%,16rem)] flex-1 text-sm text-foreground-secondary">{note}</p>
        {s.lineStatus === 'awaiting_payment' && s.checkoutUrl && (
          <a href={s.checkoutUrl} className="inline-flex items-center justify-center rounded-full border border-transparent ecom-accent-bg ecom-sheen px-5 py-2 max-md:py-1.5 max-md:min-h-control text-sm font-semibold text-white">
            {t('approve')}
          </a>
        )}
        <span className="text-sm font-semibold text-foreground">{price}</span>
        <Toggle checked={on} onChange={change} disabled={busy || (!on && !s.canAdd)} ariaLabel={t('toggleAria')} />
      </div>
      <LineCouponNote coupon={s.coupon} className="mt-3 text-sm text-foreground-secondary" />
    </Card>
  )
}

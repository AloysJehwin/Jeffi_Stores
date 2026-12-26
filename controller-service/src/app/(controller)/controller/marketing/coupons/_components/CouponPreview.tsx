'use client'

import { useLocale, useTranslations } from 'next-intl'
import { TIME_ZONE, formatDate } from '@jeffi/i18n'
import { AlertTriangle, TicketPercent } from 'lucide-react'
import { FormSection, count } from '@/components/admin/kit'
import { AI_DESIGN_COST_INR, dearestPlan, freeAiDesign, mostOffInr, mostOwners, type CouponPrices } from '@controller/lib/platform-coupons/cost'
import { benefitWords } from '@controller/lib/platform-coupons/terms'
import type { CouponBenefit } from '@controller/lib/platform-coupons/types'
import { useRupees } from './shared'

const DAY = 86_400_000

/** The coupon as an owner who takes it today reads it: the portal's words (its CouponField). */
export function CouponPreview({ code, benefits, useWithinDays }: { code: string; benefits: CouponBenefit[]; useWithinDays: number | null }) {
  const t = useTranslations('controller.console')
  const portal = useTranslations('controller.ecom')
  const locale = useLocale()
  const rupees = useRupees()
  return (
    <FormSection title={t('coupons.preview.title')}>
      <div className="flex items-start gap-2.5 rounded-2xl border border-dashed border-accent-500 px-3.5 py-2.5 text-sm">
        <TicketPercent className="mt-0.5 h-4 w-4 shrink-0 text-accent-500" aria-hidden />
        <div className="min-w-0 flex-1">
          <bdi className="break-words font-mono font-semibold text-foreground">{code || '…'}</bdi>
          {benefits.map((b, i) => {
            const { key, values } = benefitWords(b, rupees)
            // i18n-keys: controller.ecom.coupons.gives.*
            return <p key={i} className="break-words text-foreground-secondary">{portal(`coupons.gives.${key}`, values)}</p>
          })}
          {!benefits.length && <p className="text-foreground-muted">{t('coupons.preview.empty')}</p>}
          {useWithinDays != null && (
            <p className="text-xs text-foreground-muted">{portal('coupons.until', { date: formatDate(Date.now() + useWithinDays * DAY, locale, { day: 'numeric', month: 'long', year: 'numeric' }, TIME_ZONE) })}</p>
          )}
        </div>
      </div>
    </FormSection>
  )
}

/** What the coupon can cost at most, in a sentence. */
export function CouponCost({ benefits, maxClaims, emails, prices }: { benefits: CouponBenefit[]; maxClaims: number | null; emails: string[]; prices: CouponPrices }) {
  const t = useTranslations('controller.console')
  const rupees = useRupees()
  const each = benefits.reduce((n, b) => n + mostOffInr(b, prices), 0)
  const owners = mostOwners({ maxClaims, emails })
  // A share comes off plan and servers; an amount is what it says.
  const plan = benefits.map(b => (b.kind === 'plan' && b.percentOff ? dearestPlan(b, prices) : null)).find(Boolean)
  return (
    <FormSection title={t('coupons.cost.title')}>
      <p className="break-words text-sm text-foreground">
        {!benefits.length
          ? t('coupons.cost.nothing')
          : owners == null
            ? t('coupons.cost.each', { amount: rupees(each) })
            : t('coupons.cost.all', { count: owners, owners: count(owners), amount: rupees(each * owners) })}
      </p>
      {plan?.servers && <p className="break-words text-sm text-foreground-muted">{t('coupons.cost.planAndServers', { plan: plan.name, amount: rupees(plan.monthlyInr) })}</p>}
      {owners == null && benefits.some(freeAiDesign) && (
        <p role="status" className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm text-foreground">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden />
          <span className="min-w-0 break-words">{t('coupons.cost.aiDesign', { from: rupees(AI_DESIGN_COST_INR.from), to: rupees(AI_DESIGN_COST_INR.to) })}</span>
        </p>
      )}
    </FormSection>
  )
}

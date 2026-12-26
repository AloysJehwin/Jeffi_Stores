'use client'

import { useId, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Plus, X } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { FormButton, FormField, SegmentedControl } from '@/components/admin/kit'
import IconButton from '@/components/ui/IconButton'
import type { CouponPrices } from '@controller/lib/platform-coupons/cost'
import { BenefitInput } from '@controller/lib/platform-coupons/schema'
import { COUPON_ADDONS, COUPON_LIMITS, type CouponAddon } from '@controller/lib/platform-coupons/types'
import { COUPON_PICKS, benefitOf, withPick, type BenefitForm } from './form-state'
import { NumberField } from './NumberField'
import { pairCls, useGives, useRupees } from './shared'

// What a coupon gives: quick picks that add it filled in, and a card of fields for each.

interface Props {
  value: BenefitForm[]
  onChange: (value: BenefitForm[]) => void
  plans: CouponPrices['plans']
  /** The words for what is wrong with a field ('0.percentOff'). */
  problem: (field: string) => ReactNode
  /** Nothing can be added. */
  locked: boolean
}

export default function BenefitFields({ value, onChange, plans, problem, locked }: Props) {
  const t = useTranslations('controller.console')
  const gives = useGives()
  const full = value.length >= COUPON_LIMITS.benefits
  return (
    <div className="space-y-4">
      {!locked && (
        // i18n-keys: controller.console.coupons.form.picks.*
        <div role="group" aria-label={t('coupons.form.pick')} className="flex flex-wrap gap-2">
          {COUPON_PICKS.map(pick => {
            const next = withPick(value, pick)
            return (
              <FormButton key={pick} type="button" variant="secondary" disabled={full && next.length > value.length} onClick={() => onChange(next)}>
                <Plus aria-hidden className="h-4 w-4 shrink-0" />
                {t(`coupons.form.picks.${pick}`)}
              </FormButton>
            )
          })}
        </div>
      )}
      {value.map((b, i) => {
        const read = BenefitInput.safeParse(benefitOf(b))
        // i18n-keys: controller.console.coupons.form.kinds.*
        const what = read.success ? gives(read.data) : t(`coupons.form.kinds.${b.kind}`)
        return (
          <div key={b.key} role="group" aria-label={what} className="space-y-3 rounded-lg border border-border-default p-3 sm:p-4">
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 break-words text-sm font-semibold text-foreground">{what}</p>
              {!locked && <IconButton size="sm" label={t('coupons.form.remove', { what })} icon={X} onClick={() => onChange(value.filter(x => x.key !== b.key))} />}
            </div>
            <Fields b={b} plans={plans} problem={field => problem(`${i}.${field}`)} set={p => onChange(value.map(x => (x.key === b.key ? { ...x, ...p } : x)))} />
            {problem(String(i)) && <p className="break-words text-xs text-red-600 dark:text-red-400">{problem(String(i))}</p>}
          </div>
        )
      })}
    </div>
  )
}

function Fields({ b, plans, problem, set }: { b: BenefitForm; plans: Props['plans']; problem: Props['problem']; set: (p: Partial<BenefitForm>) => void }) {
  const t = useTranslations('controller.console')
  const rupees = useRupees()
  const id = useId()
  const months = (max: number, label: string) => (
    <NumberField id={`${id}-months`} label={label} hint={t('coupons.form.upTo', { max })} error={problem('months')} value={b.months} onChange={v => set({ months: v })} />
  )
  const percent = (label: string) => (
    <NumberField id={`${id}-percent`} label={label} hint={t('coupons.form.percentHint')} error={problem('percentOff')} value={b.percent} onChange={v => set({ percent: v })} />
  )

  // i18n-keys: controller.console.coupons.form.designs.*
  if (b.kind === 'design')
    return (
      <div className={pairCls}>
        <FormField label={t('coupons.form.design')}>
          <SegmentedControl
            ariaLabel={t('coupons.form.design')}
            value={b.design}
            options={(['ai', 'theme', 'any'] as const).map(d => ({ value: d, label: t(`coupons.form.designs.${d}`) }))}
            onChange={design => set({ design })}
          />
        </FormField>
        {percent(t('coupons.form.percent'))}
      </div>
    )

  // i18n-keys: controller.console.billing.lineKinds.*
  if (b.kind === 'addon')
    return (
      <div className={pairCls}>
        <FormField label={t('coupons.form.addon')}>
          <AdminSelect md ariaLabel={t('coupons.form.addon')} value={b.addon} options={COUPON_ADDONS.map(a => ({ value: a, label: t(`billing.lineKinds.${a}`) }))} onChange={a => set({ addon: a as CouponAddon })} />
        </FormField>
        {months(COUPON_LIMITS.addonMonths, t('coupons.form.freeMonths'))}
      </div>
    )

  if (b.kind === 'wallet_credit')
    return (
      <div className={pairCls}>
        <NumberField
          id={`${id}-amount`}
          label={t('coupons.form.amount')}
          hint={t('coupons.form.amountHint', { max: rupees(COUPON_LIMITS.walletInr) })}
          error={problem('amountInr')}
          value={b.rupees}
          onChange={v => set({ rupees: v })}
        />
      </div>
    )

  // A plan that has gone since stays listed, so it can be taken out.
  const listed = [...plans, ...(b.plans ?? []).filter(slug => !plans.some(p => p.slug === slug)).map(slug => ({ slug, name: slug }))]
  return (
    <>
      <div className={pairCls}>
        <FormField label={t('coupons.form.by')}>
          <SegmentedControl
            ariaLabel={t('coupons.form.by')}
            value={b.by}
            options={[
              { value: 'percent', label: t('coupons.form.byPercent') },
              { value: 'rupees', label: t('coupons.form.byRupees') },
            ]}
            onChange={by => set({ by })}
          />
        </FormField>
        {b.by === 'percent' ? (
          percent(t('coupons.form.percent'))
        ) : (
          <NumberField id={`${id}-rupees`} label={t('coupons.form.rupees')} error={problem('amountOffInr')} value={b.rupees} onChange={v => set({ rupees: v })} />
        )}
        {months(COUPON_LIMITS.planMonths, t('coupons.form.months'))}
        <FormField label={t('coupons.form.plans')} error={problem('plans')}>
          <SegmentedControl
            ariaLabel={t('coupons.form.plans')}
            value={b.plans ? 'some' : 'any'}
            options={[
              { value: 'any', label: t('coupons.form.anyPlan') },
              { value: 'some', label: t('coupons.form.somePlans') },
            ]}
            onChange={v => set({ plans: v === 'any' ? null : (b.plans ?? []) })}
          />
        </FormField>
      </div>
      {b.plans && (
        <div role="group" aria-label={t('coupons.form.plans')} className="flex flex-wrap gap-x-5">
          {listed.map(p => (
            <label key={p.slug} className="flex min-h-control items-center gap-2 text-sm text-foreground">
              <input type="checkbox" checked={b.plans!.includes(p.slug)} onChange={e => set({ plans: e.target.checked ? [...b.plans!, p.slug] : b.plans!.filter(x => x !== p.slug) })} />
              {p.name}
            </label>
          ))}
        </div>
      )}
    </>
  )
}

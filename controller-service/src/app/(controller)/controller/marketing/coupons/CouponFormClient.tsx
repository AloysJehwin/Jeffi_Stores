'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { TIME_ZONE, zonedToday } from '@jeffi/i18n'
import { FormButton, FormField, FormFooter, FormSection, LockedFieldset, SegmentedControl, TextArea, TextInput, count, stickyAboveFooter, useActionToast } from '@/components/admin/kit'
import { api } from '@/components/admin/kit/core'
import DatePicker from '@/components/ui/DatePicker'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { AdminCoupon } from '@controller/lib/platform-coupons/admin'
import type { CouponPrices } from '@controller/lib/platform-coupons/cost'
import { BenefitInput, COUPON_FORM_LIMITS, COUPON_PROBLEMS, CouponInput, couponProblems, makeCode, type CouponProblem } from '@controller/lib/platform-coupons/schema'
import { COUPON_LIMITS, cleanCouponCode } from '@controller/lib/platform-coupons/types'
import BenefitFields from './_components/BenefitFields'
import { CouponCost, CouponPreview } from './_components/CouponPreview'
import { NumberField } from './_components/NumberField'
import { addressesOf, benefitOf, formOf, inputOf, num, type CouponForm } from './_components/form-state'
import { API, HOME, pairCls, useRupees } from './_components/shared'

/** What the server refused. */
interface Refusal {
  problem: CouponProblem
  field?: string
  taken?: number
}

const wholeOrNull = (typed: string) => {
  const n = num(typed)
  return n != null && Number.isInteger(n) && n > 0 ? n : null
}

/** Makes a coupon, or changes one (`coupon`). Once an owner took it, its code and what it gives stay as they are. */
export default function CouponFormClient({ coupon = null, prices }: { coupon?: AdminCoupon | null; prices: CouponPrices }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const router = useRouter()
  const toast = useActionToast()
  const canWrite = useCanWrite('marketing:write')
  const rupees = useRupees()
  const id = useId()
  const [start] = useState(() => formOf(coupon))
  const [form, setForm] = useState(start)
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  const [failures, setFailures] = useState(0)
  const [saving, setSaving] = useState(false)
  const box = useRef<HTMLFormElement>(null)

  const taken = coupon?.taken ?? 0
  const locked = taken > 0
  const set = (p: Partial<CouponForm>) => {
    setForm(f => ({ ...f, ...p }))
    setRefusal(null)
  }

  // From the first try to save on, every problem shows at its field until it is put right.
  const checked = CouponInput.safeParse(inputOf(form))
  const problems: Record<string, CouponProblem> = failures && !checked.success ? couponProblems(checked.error) : {}
  if (refusal?.field) problems[refusal.field] = refusal.problem
  useEffect(() => {
    if (failures) box.current?.querySelector('[data-problem]')?.scrollIntoView?.({ block: 'center' })
  }, [failures])

  // i18n-keys: controller.console.coupons.problems.*
  const words = (p: CouponProblem, more: { email?: string; taken?: number } = {}) =>
    t(`coupons.problems.${p}`, {
      ...COUPON_LIMITS,
      useDays: count(COUPON_FORM_LIMITS.useDays),
      owners: count(COUPON_FORM_LIMITS.owners),
      from: rupees(1),
      maxOff: rupees(COUPON_FORM_LIMITS.offInr),
      maxCredit: rupees(COUPON_LIMITS.walletInr),
      email: more.email ?? '',
      taken: more.taken ?? taken,
    })
  const problem = (field: string) => problems[field] && <span data-problem="">{words(problems[field], { taken: refusal?.taken })}</span>
  const addresses = addressesOf(form.emails)
  const wrongAddress = Object.keys(problems).find(k => k.startsWith('emails'))

  async function save(e: FormEvent) {
    e.preventDefault()
    if (saving) return
    if (!checked.success) {
      setFailures(n => n + 1)
      return toast.error(t('coupons.form.check'))
    }
    const { code: _code, benefits: _benefits, ...rest } = checked.data
    setSaving(true)
    const r = await api(coupon ? `${API}/${coupon.id}` : API, { method: coupon ? 'PATCH' : 'POST', json: locked ? rest : checked.data })
    setSaving(false)
    if (r.ok) {
      toast.success(t('coupons.form.saved', { code: r.data.coupon.code }))
      return router.push(`${HOME}/${r.data.coupon.id}`)
    }
    const why = COUPON_PROBLEMS.find(p => p === r.data.problem)
    if (!why) return toast.result({ ok: false, data: r.data })
    setRefusal({ problem: why, field: r.data.field, taken: r.data.taken })
    setFailures(n => n + 1)
    toast.error(words(why, { taken: r.data.taken }))
  }

  const benefits = form.benefits.flatMap(b => {
    const read = BenefitInput.safeParse(benefitOf(b))
    return read.success ? [read.data] : []
  })
  const today = zonedToday(TIME_ZONE)

  return (
    <form ref={box} onSubmit={e => void save(e)} noValidate className="space-y-4">
      <LockedFieldset readOnly={!canWrite}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="min-w-0 space-y-4 lg:col-span-2">
            <FormSection title={t('coupons.form.basics')} description={locked ? t('coupons.form.locked', { taken }) : undefined}>
              <div className={pairCls}>
                <LockedFieldset readOnly={locked}>
                  <FormField label={t('coupons.form.code')} htmlFor={`${id}-code`} required hint={t('coupons.form.codeHint')} error={problem('code')}>
                    <div className="flex gap-2">
                      <TextInput
                        id={`${id}-code`}
                        value={form.code}
                        onChange={e => set({ code: e.target.value.toUpperCase() })}
                        maxLength={COUPON_LIMITS.codeMax}
                        autoComplete="off"
                        autoCapitalize="characters"
                        spellCheck={false}
                        dir="ltr"
                        aria-invalid={!!problems.code}
                        className="min-w-0 flex-1 font-mono rtl:text-end"
                      />
                      <FormButton type="button" variant="secondary" className="shrink-0" onClick={() => set({ code: makeCode() })}>{t('coupons.form.makeCode')}</FormButton>
                    </div>
                  </FormField>
                </LockedFieldset>
                <FormField label={t('coupons.form.name')} htmlFor={`${id}-name`} required hint={t('coupons.form.nameHint')} error={problem('name')}>
                  <TextInput id={`${id}-name`} value={form.name} onChange={e => set({ name: e.target.value })} aria-invalid={!!problems.name} />
                </FormField>
              </div>
              <FormField label={t('coupons.form.note')} htmlFor={`${id}-note`} error={problem('note')}>
                <TextArea id={`${id}-note`} rows={2} value={form.note} onChange={e => set({ note: e.target.value })} aria-invalid={!!problems.note} />
              </FormField>
            </FormSection>

            <FormSection title={t('coupons.form.benefits')} description={t('coupons.form.benefitsHint', { max: COUPON_LIMITS.benefits })}>
              <LockedFieldset readOnly={locked}>
                <BenefitFields value={form.benefits} onChange={v => set({ benefits: v })} plans={prices.plans} problem={f => problem(`benefits.${f}`)} locked={locked} />
              </LockedFieldset>
              {problem('benefits') && <p className="break-words text-xs text-red-600 dark:text-red-400">{problem('benefits')}</p>}
            </FormSection>

            <FormSection title={t('coupons.form.limits')}>
              <div className={pairCls}>
                <NumberField
                  id={`${id}-owners`}
                  label={t('coupons.form.owners')}
                  hint={locked ? t('coupons.form.ownersTaken', { count: taken, taken: count(taken) }) : t('coupons.form.ownersHint')}
                  error={problem('maxClaims')}
                  value={form.maxClaims}
                  onChange={v => set({ maxClaims: v })}
                />
                <NumberField id={`${id}-days`} label={t('coupons.form.useDays')} hint={t('coupons.form.useDaysHint')} error={problem('useWithinDays')} value={form.useWithinDays} onChange={v => set({ useWithinDays: v })} />
                <FormField label={t('coupons.form.firstDay')} hint={t('coupons.form.firstDayHint')} error={problem('startsOn')}>
                  <DatePicker aria-label={t('coupons.form.firstDay')} value={form.startsOn} onChange={v => set({ startsOn: v })} clearable />
                </FormField>
                <FormField label={t('coupons.form.lastDay')} hint={t('coupons.form.lastDayHint')} error={problem('endsOn')}>
                  <DatePicker aria-label={t('coupons.form.lastDay')} value={form.endsOn} min={form.startsOn > today ? form.startsOn : today} onChange={v => set({ endsOn: v })} clearable />
                </FormField>
              </div>
            </FormSection>

            {/* i18n-keys: controller.console.coupons.audiences.* */}
            {/* i18n-keys: controller.console.coupons.regions.* */}
            <FormSection title={t('coupons.form.who')}>
              <div className={pairCls}>
                <FormField label={t('coupons.form.audience')}>
                  <SegmentedControl ariaLabel={t('coupons.form.audience')} value={form.audience} options={(['everyone', 'new'] as const).map(a => ({ value: a, label: t(`coupons.audiences.${a}`) }))} onChange={audience => set({ audience })} />
                </FormField>
                <FormField label={t('coupons.form.region')}>
                  <SegmentedControl ariaLabel={t('coupons.form.region')} value={form.region} options={(['any', 'india', 'abroad'] as const).map(r => ({ value: r, label: t(`coupons.regions.${r}`) }))} onChange={region => set({ region })} />
                </FormField>
              </div>
              <FormField
                label={t('coupons.form.emails')}
                htmlFor={`${id}-emails`}
                hint={t('coupons.form.emailsHint')}
                error={wrongAddress && <span data-problem="">{words(problems[wrongAddress], { email: addresses[Number(wrongAddress.split('.')[1])] })}</span>}
              >
                <TextArea id={`${id}-emails`} rows={3} dir="ltr" inputMode="email" autoCapitalize="none" spellCheck={false} value={form.emails} onChange={e => set({ emails: e.target.value })} aria-invalid={!!wrongAddress} className="rtl:text-end" />
              </FormField>
              <label className="flex items-start gap-2 text-sm text-foreground">
                <input type="checkbox" className="mt-0.5" checked={form.offered} onChange={e => set({ offered: e.target.checked })} />
                <span>
                  {t('coupons.form.offered')}
                  <span className="block text-xs text-foreground-muted">{t('coupons.form.offeredHint')}</span>
                </span>
              </label>
            </FormSection>
          </div>

          <aside className="admin-sticky-pane min-w-0 space-y-4 lg:self-start" style={stickyAboveFooter}>
            <CouponPreview code={cleanCouponCode(form.code)} benefits={benefits} useWithinDays={wholeOrNull(form.useWithinDays)} />
            <CouponCost benefits={benefits} maxClaims={wholeOrNull(form.maxClaims)} emails={addresses} prices={prices} />
          </aside>
        </div>
      </LockedFieldset>
      {canWrite && <FormFooter submitLabel={tc('actions.save')} pending={saving} dirty={form !== start} cancelHref={coupon ? `${HOME}/${coupon.id}` : HOME} />}
    </form>
  )
}

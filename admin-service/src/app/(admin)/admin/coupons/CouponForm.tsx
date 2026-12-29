'use client'

import { useRouter } from 'next/navigation'
import { useState, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { currencySymbol } from '@jeffi/i18n'
import { ap } from '@/lib/shared/admin-path'
import AdminSelect from '@/components/admin/AdminSelect'
import Toggle from '@/components/ui/Toggle'
import DateTimePicker from '@/components/ui/DateTimePicker'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import AIFillForm from '@/components/admin/AIFillForm'
import CouponUserSelector from '@/components/admin/CouponUserSelector'
import { useEditSession } from '@/hooks/useEditSession'
import { useActionSubmit } from '@/hooks/useActionSubmit'
import { Badge, DraftLockBanner, FormButton, FormField, FormFooter, FormSection, LockedFieldset, fieldInputCls, stickyAboveFooter, useActionToast } from '@/components/admin/kit'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { useDraftLock } from '@/hooks/useDraftLock'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { moneyCurrency } from '@/lib/orders/store-money'
import type { DraftLockState } from '@/lib/client/draft-lock-client'

interface CouponFormProps {
  action: (formData: FormData) => Promise<void>
  submitLabel?: string
  isDraft?: boolean
  showUserSelector?: boolean
  backUrl?: string
  couponId?: string
  /** Server action to discard the draft (receives FormData with intent=discard). */
  discardAction?: (formData: FormData) => Promise<void>
  /** Draft lock state from the server (initialDraftLock), so a non-holder renders read-only. */
  initialLock?: DraftLockState | null
  /** The draft being edited (its lock id). */
  lockId?: string | null
  /** The coupon is live. Only then is there an Active switch: a new coupon goes live active when it is published. */
  published?: boolean
  defaultValues?: {
    code?: string
    discount_type?: string
    discount_value?: number
    min_purchase_amount?: number | null
    max_discount_amount?: number | null
    usage_limit?: number | null
    usage_limit_per_user?: number | null
    valid_from?: string
    valid_until?: string
    description?: string | null
    is_active?: boolean
  }
}

const inputClass = fieldInputCls

export default function CouponForm({
  action,
  submitLabel,
  isDraft = false,
  showUserSelector = false,
  backUrl,
  couponId,
  discardAction,
  initialLock,
  lockId,
  published = false,
  defaultValues: d = {},
}: CouponFormProps) {
  const router = useRouter()
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const india = useStoreIsIndia()
  const sign = currencySymbol(moneyCurrency(useStoreConfig().region?.currency))
  const discountTypeOptions = [
    { value: 'percentage', label: t('coupons.form.percentageOption') },
    { value: 'fixed', label: india ? t('coupons.form.fixedOption') : t('coupons.form.fixedOptionCurrency', { currency: sign }) },
  ]
  const [isActive, setIsActive] = useState<boolean>(d.is_active !== false)
  const [validFrom, setValidFrom] = useState(d.valid_from ?? '')
  const [validUntil, setValidUntil] = useState(d.valid_until ?? '')
  const [couponDescription, setCouponDescription] = useState(d.description ?? '')
  const [discountType, setDiscountType] = useState(d.discount_type || 'percentage')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const toast = useActionToast()
  // A refused save (a code already taken, say) answers here and keeps what was typed.
  const { submit } = useActionSubmit(action, () => {
    toast.error(t(couponId ? 'coupons.errors.updateFailed' : 'coupons.errors.createFailed'))
    setIsSubmitting(false)
  })
  const lockKey = lockId ?? couponId ?? null
  const lock = useDraftLock({ resourceType: 'coupon', resourceId: lockKey, initial: initialLock })
  const edit = useEditSession({ resourceType: 'coupon', resourceId: lockKey, lock })

  function setInput(name: string, value: string) {
    const el = formRef.current?.elements.namedItem(name) as HTMLInputElement | null
    if (el) {
      el.value = value
    }
  }

  function handleAIFill(values: Record<string, unknown>) {
    if (values.code) setInput('code', String(values.code).toUpperCase())
    if (values.discount_type) setDiscountType(String(values.discount_type))
    if (values.discount_value != null) setInput('discount_value', String(values.discount_value))
    if (values.max_discount_amount != null) setInput('max_discount_amount', String(values.max_discount_amount))
    if (values.min_purchase_amount != null) setInput('min_purchase_amount', String(values.min_purchase_amount))
    if (values.usage_limit != null) setInput('usage_limit', String(values.usage_limit))
    if (values.usage_limit_per_user != null) setInput('usage_limit_per_user', String(values.usage_limit_per_user))
    if (values.description) setCouponDescription(String(values.description))
    if (values.is_active != null) setIsActive(Boolean(values.is_active))
  }

  const listHref = ap(backUrl ?? '/admin/coupons')
  const viewHref = couponId ? ap(`/admin/coupons/${couponId}/view`) : listHref

  // Discard: fire the server action with intent=discard; the action redirects to view.
  async function handleDiscard() {
    if (!discardAction) return
    setIsSubmitting(true)
    try {
      const fd = new FormData()
      fd.set('intent', 'discard')
      if (backUrl) fd.set('_back', backUrl)
      await discardAction(fd)
    } catch (err: any) {
      if (err?.digest?.startsWith('NEXT_REDIRECT')) throw err
      setIsSubmitting(false)
    }
  }

  // Cancel: roll the draft back to the session snapshot, then return to the view page.
  async function handleCancel() {
    const ok = await edit.cancel()
    if (ok) router.push(viewHref)
  }

  return (
    // Busy once the form is really sent: a button that switches itself off in its own click never sends it.
    <form
      ref={formRef}
      onSubmit={e => {
        setIsSubmitting(true)
        submit(e)
      }}
      className="space-y-4"
    >
      {backUrl && <input type="hidden" name="_back" value={backUrl} />}
      <DraftLockBanner lock={lock} scope="coupons:write" />
      <LockedFieldset readOnly={lock.readOnly} className="space-y-4">
        <AIFillForm
          // Field labels and context go to the AI prompt, so they stay English.
          fields={[
            { name: 'code', label: 'Coupon Code', type: 'text' },
            { name: 'discount_type', label: 'Discount Type (percentage or fixed)', type: 'text' },
            { name: 'discount_value', label: 'Discount Value', type: 'number' },
            { name: 'max_discount_amount', label: `Max Discount Amount (${sign})`, type: 'number' },
            { name: 'min_purchase_amount', label: `Min Purchase Amount (${sign})`, type: 'number' },
            { name: 'usage_limit', label: 'Total Usage Limit', type: 'number' },
            { name: 'usage_limit_per_user', label: 'Per-User Limit', type: 'number' },
            { name: 'description', label: 'Description', type: 'textarea' },
            ...(published ? [{ name: 'is_active', label: 'Active', type: 'boolean' as const }] : []),
          ]}
          onFill={handleAIFill}
          scope="coupons:write"
          context="Discount coupon for this store"
        />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-4">
            <FormSection title={t('coupons.form.codeAndDiscount')}>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <FormField label={t('coupons.form.code')} required>
                  <input
                    name="code"
                    required
                    defaultValue={d.code}
                    className={inputClass}
                    placeholder={t('coupons.form.codePlaceholder')}
                    style={{ textTransform: 'uppercase' }}
                  />
                </FormField>
                <FormField label={t('coupons.form.discountType')} required>
                  <AdminSelect
                    name="discount_type"
                    options={discountTypeOptions}
                    value={discountType}
                    onChange={setDiscountType}
                    required
                  />
                </FormField>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <FormField label={t('coupons.form.discountValue')} required>
                  <input
                    name="discount_value"
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    defaultValue={d.discount_value}
                    className={inputClass}
                    placeholder={t('coupons.form.valuePlaceholder')}
                  />
                </FormField>
                <FormField label={india ? t('coupons.form.maxDiscount') : t('coupons.form.maxDiscountCurrency', { currency: sign })}>
                  <input
                    name="max_discount_amount"
                    type="number"
                    step="0.01"
                    min="0"
                    defaultValue={d.max_discount_amount ?? ''}
                    className={inputClass}
                    placeholder={t('coupons.form.optionalCap')}
                  />
                </FormField>
              </div>
            </FormSection>

            <FormSection title={t('coupons.form.limits')}>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <FormField label={india ? t('coupons.form.minPurchase') : t('coupons.form.minPurchaseCurrency', { currency: sign })}>
                  <input
                    name="min_purchase_amount"
                    type="number"
                    step="0.01"
                    min="0"
                    defaultValue={d.min_purchase_amount ?? ''}
                    className={inputClass}
                    placeholder={t('coupons.form.optional')}
                  />
                </FormField>
                <FormField label={t('coupons.form.totalUsageLimit')}>
                  <input
                    name="usage_limit"
                    type="number"
                    min="1"
                    defaultValue={d.usage_limit ?? ''}
                    className={inputClass}
                    placeholder={t('coupons.form.unlimited')}
                  />
                </FormField>
                <FormField label={t('coupons.form.perUserLimit')}>
                  <input
                    name="usage_limit_per_user"
                    type="number"
                    min="1"
                    defaultValue={d.usage_limit_per_user ?? ''}
                    className={inputClass}
                    placeholder={t('coupons.form.unlimited')}
                  />
                </FormField>
              </div>
            </FormSection>

            <FormSection title={t('coupons.form.description')}>
              <AIEnrichButton
                fieldLabel="Coupon Description"
                value={couponDescription}
                onChange={setCouponDescription}
                scope="coupons:write"
                context={`Coupon code: ${d.code ?? 'new coupon'}`}
                multiline
              >
                <textarea
                  name="description"
                  rows={3}
                  value={couponDescription}
                  onChange={e => setCouponDescription(e.target.value)}
                  className={`${inputClass} pe-8`}
                  placeholder={t('coupons.form.descriptionPlaceholder')}
                />
              </AIEnrichButton>
            </FormSection>
          </div>

          <aside className="space-y-4 lg:self-start admin-sticky-pane" style={stickyAboveFooter}>
            {published && (
              <FormSection title={t('coupons.form.status')}>
                <input type="hidden" name="is_active" value={isActive ? 'true' : 'false'} />
                <Toggle id="is_active" checked={isActive} onChange={setIsActive} label={t('coupons.form.active')} />
                <p className="text-xs text-foreground-muted mt-2">
                  {isActive ? t('coupons.form.activeHint') : t('coupons.form.pausedHint')}
                </p>
              </FormSection>
            )}

            <FormSection title={t('coupons.form.validity')}>
              <FormField label={t('coupons.form.validFrom')}>
                <DateTimePicker name="valid_from" value={validFrom} onChange={setValidFrom} className="w-full" />
              </FormField>
              <FormField label={t('coupons.form.validUntil')}>
                <DateTimePicker name="valid_until" value={validUntil} onChange={setValidUntil} className="w-full" />
              </FormField>
              <p className="text-xs text-foreground-muted">{t('coupons.form.noTimeLimit')}</p>
            </FormSection>
          </aside>
        </div>

        {showUserSelector && (
          <FormSection
            title={t('coupons.eligible.title')}
            description={t('coupons.form.eligibleHint')}
          >
            <CouponUserSelector name="eligible_user_ids" />
          </FormSection>
        )}
      </LockedFieldset>

      {/* Shared editor bottom bar — see infra/docs/plans/EDITOR_SESSION_SEMANTICS.md.
          No top chrome: cancel, discard, save-as-draft, publish all live here. */}
      <FormFooter
        sticky
        lock={lock}
        draftBadge={isDraft ? <Badge tone="amber">{t('coupons.form.draftPending')}</Badge> : null}
        discard={isDraft && discardAction ? handleDiscard : undefined}
        cancel={edit.sessionId ? handleCancel : undefined}
        cancelHref={edit.sessionId ? undefined : listHref}
      >
        {isDraft ? (
          <RequireWrite scope="coupons:write">
            <FormButton
              variant="secondary"
              name="intent"
              value="draft"
              formNoValidate
              disabled={isSubmitting}
            >
              {isSubmitting ? tc('status.saving') : t('coupons.form.saveAsDraft')}
            </FormButton>
            <FormButton
              name="intent"
              value="publish"
              disabled={isSubmitting}
            >
              {isSubmitting ? tc('status.saving') : t('coupons.form.updateAndPublish')}
            </FormButton>
          </RequireWrite>
        ) : (
          <RequireWrite scope="coupons:write">
            <FormButton disabled={isSubmitting}>
              {isSubmitting ? tc('status.saving') : submitLabel || t('coupons.form.saveChanges')}
            </FormButton>
          </RequireWrite>
        )}
      </FormFooter>
    </form>
  )
}

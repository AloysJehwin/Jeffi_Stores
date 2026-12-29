'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import ImageUrlInput from '@/components/admin/ImageUrlInput'
import { ap } from '@/lib/shared/admin-path'
import Toggle from '@/components/ui/Toggle'
import AIEnrichButton from './AIEnrichButton'
import AIFillForm from './AIFillForm'
import EntityProfileFields from './EntityProfileFields'
import { BRAND_PROFILE_FIELDS, BRAND_SECTIONS } from '@/lib/catalog/brand-fields'
import { useEditSession } from '@/hooks/useEditSession'
import { Badge, DraftLockBanner, FormField, FormFooter, FormGrid, FormSection, LockedFieldset, TextArea, TextInput, NumberInput, fieldInputCls, useActionToast } from '@/components/admin/kit'
import { useDraftLock } from '@/hooks/useDraftLock'
import { useOffSaleConfirm } from '@/hooks/useOffSaleConfirm'
import type { DraftLockState } from '@/lib/client/draft-lock-client'
import { submittedData } from '@/lib/client/submitted-data'

// Catalog key for each spec section's title and help line.
const BRAND_SECTION_KEYS: Record<(typeof BRAND_SECTIONS)[number], string> = {
  Profile: 'profile',
  Media: 'media',
  'Origin & legal': 'origin',
  'Warranty & service': 'warranty',
  SEO: 'seo',
}

interface BrandFormProps {
  action: (formData: FormData) => Promise<void>
  brand?: any
  backUrl?: string
  isDraft?: boolean
  submitLabel?: string
  hasReturns?: boolean // false = Basic plan, hides return/replacement policy section
  /** Server action to discard the draft (receives FormData with intent=discard). */
  discardAction?: (formData: FormData) => Promise<void>
  /** Draft lock state from the server (initialDraftLock), so a non-holder renders read-only. */
  initialLock?: DraftLockState | null
  /** The draft being edited (its lock id); the brand id for a create-draft. */
  lockId?: string | null
  /** Products on sale that go off with the brand. */
  onSale?: number
}

export default function BrandForm({
  action,
  brand,
  backUrl,
  isDraft = false,
  submitLabel,
  hasReturns = true,
  discardAction,
  initialLock,
  lockId,
  onSale = 0,
}: BrandFormProps) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [logoUrl, setLogoUrl] = useState(brand?.logo_url || '')
  const [brandName, setBrandName] = useState<string>(brand?.name || '')
  const [description, setDescription] = useState<string>(brand?.description || '')
  const [isActive, setIsActive] = useState<boolean>(brand?.is_active ?? true)
  const [returnAllowed, setReturnAllowed] = useState<boolean>(brand?.return_allowed ?? true)
  const [returnDays, setReturnDays] = useState<number>(brand?.return_window_days ?? 7)
  const [replacementAllowed, setReplacementAllowed] = useState<boolean>(brand?.replacement_allowed ?? true)
  const [replacementDays, setReplacementDays] = useState<number>(brand?.replacement_window_days ?? 7)
  const confirmOffSale = useOffSaleConfirm()
  const formRef = useRef<HTMLFormElement>(null)
  const toast = useActionToast()
  const router = useRouter()
  const lockKey = lockId ?? brand?.id ?? null
  const lock = useDraftLock({ resourceType: 'brand', resourceId: lockKey, initial: initialLock })
  const edit = useEditSession({ resourceType: 'brand', resourceId: lockKey, lock })

  function setInput(name: string, value: string) {
    const el = formRef.current?.elements.namedItem(name) as HTMLInputElement | null
    if (el) el.value = value
  }

  function handleAIFill(values: Record<string, unknown>) {
    if (values.name) setBrandName(String(values.name))
    if (values.slug)
      setInput(
        'slug',
        String(values.slug)
          .toLowerCase()
          .replace(/[^a-z0-9-]/g, '-')
      )
    if (values.description) setDescription(String(values.description))
    if (values.website) setInput('website', String(values.website))
    if (values.is_active != null) setIsActive(Boolean(values.is_active))
    if (values.return_allowed != null) setReturnAllowed(Boolean(values.return_allowed))
    if (values.return_window_days != null) setReturnDays(Number(values.return_window_days))
    if (values.replacement_allowed != null) setReplacementAllowed(Boolean(values.replacement_allowed))
    if (values.replacement_window_days != null) setReplacementDays(Number(values.replacement_window_days))
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = submittedData(e)
    if (!isActive && data.get('intent') !== 'draft' && !(await confirmOffSale(brandName, onSale))) return
    setIsSubmitting(true)

    try {
      await action(data)
    } catch (err: any) {
      if (err?.digest?.startsWith('NEXT_REDIRECT')) throw err
      toast.error(t('brandForm.errors.saveFailed'))
      setIsSubmitting(false)
    }
  }

  function generateSlug(name: string) {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="space-y-5 max-md:space-y-4">
      {backUrl && <input type="hidden" name="_back" value={backUrl} />}
      <DraftLockBanner lock={lock} scope="brands:write" />
      <LockedFieldset readOnly={lock.readOnly} className="space-y-5 max-md:space-y-4">
        <FormSection title={t('brandForm.sections.brand.title')} description={t('brandForm.sections.brand.description')}>
          <AIFillForm
            fields={[
              { name: 'name', label: 'Brand Name', type: 'text' },
              { name: 'slug', label: 'URL Slug', type: 'text' },
              { name: 'description', label: 'Description', type: 'textarea' },
              { name: 'website', label: 'Website URL', type: 'text' },
              { name: 'is_active', label: 'Active', type: 'boolean' },
              { name: 'return_allowed', label: 'Returns Allowed', type: 'boolean' },
              { name: 'return_window_days', label: 'Return Window Days', type: 'number' },
              { name: 'replacement_allowed', label: 'Replacement Allowed', type: 'boolean' },
              { name: 'replacement_window_days', label: 'Replacement Window Days', type: 'number' },
            ]}
            onFill={handleAIFill}
            scope="brands:write"
            context="Product brand carried by this store"
          />
          <FormGrid>
            <FormField label={t('brandForm.fields.name')} htmlFor="name" required>
              <TextInput
                id="name"
                name="name"
                required
                value={brandName}
                onChange={e => {
                  setBrandName(e.target.value)
                  const slugInput = document.getElementById('slug') as HTMLInputElement
                  if (slugInput && !brand) {
                    slugInput.value = generateSlug(e.target.value)
                  }
                }}
                placeholder={t('brandForm.placeholders.name')}
              />
            </FormField>

            <FormField label={t('brandForm.fields.slug')} htmlFor="slug" required hint={t('brandForm.hints.slug')}>
              <TextInput id="slug" name="slug" required defaultValue={brand?.slug} placeholder={t('brandForm.placeholders.slug')} />
            </FormField>

            <FormField label={t('brandForm.fields.website')} htmlFor="website">
              {/* i18n-ignore */}
              <TextInput type="url" id="website" name="website" defaultValue={brand?.website || ''} placeholder="https://example.com" />
            </FormField>

            <FormField label={t('brandForm.fields.logo')}>
              <ImageUrlInput
                name="logo_url"
                value={logoUrl}
                onChange={setLogoUrl}
                className={fieldInputCls}
                placeholder={t('brandForm.placeholders.logo')}
                ai={{
                  feature: 'brand_image',
                  size: ['square', 'landscape'],
                  defaultPrompt: brandName
                    ? `Clean, flat logo mark for the brand ${brandName} on a plain white background`
                    : undefined,
                  usageRef: brand?.id,
                }}
              />
            </FormField>

            <FormField label={t('brandForm.fields.description')} htmlFor="description" span={2}>
              <AIEnrichButton
                fieldLabel="Description"
                value={description}
                onChange={setDescription}
                scope="brands:write"
                context={`Brand: ${brandName}`}
                multiline
              >
                <TextArea
                  id="description"
                  name="description"
                  rows={3}
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  className="pe-8"
                  placeholder={t('brandForm.placeholders.description')}
                />
              </AIEnrichButton>
            </FormField>

            <div className="md:col-span-2 flex items-center">
              <input type="hidden" name="is_active" value={isActive ? 'true' : ''} />
              <Toggle id="is_active" checked={isActive} onChange={setIsActive} label={tc('status.active')} />
            </div>
          </FormGrid>
        </FormSection>

        {hasReturns && (
          <FormSection title={t('brandForm.sections.returns.title')} description={t('brandForm.sections.returns.description')}>
            <FormGrid>
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <input type="hidden" name="return_allowed" value={returnAllowed ? 'true' : 'false'} />
                  <Toggle id="return_allowed" checked={returnAllowed} onChange={setReturnAllowed} label={t('brandForm.fields.returnsAllowed')} />
                </div>
                {returnAllowed && (
                  <FormField label={t('brandForm.fields.returnDays')} htmlFor="return_window_days">
                    <NumberInput
                      id="return_window_days"
                      name="return_window_days"
                      min={1}
                      max={90}
                      value={returnDays}
                      onChange={e => setReturnDays(Math.max(1, parseInt(e.target.value) || 1))}
                    />
                  </FormField>
                )}
              </div>
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <input type="hidden" name="replacement_allowed" value={replacementAllowed ? 'true' : 'false'} />
                  <Toggle id="replacement_allowed" checked={replacementAllowed} onChange={setReplacementAllowed} label={t('brandForm.fields.replacementAllowed')} />
                </div>
                {replacementAllowed && (
                  <FormField label={t('brandForm.fields.replacementDays')} htmlFor="replacement_window_days">
                    <NumberInput
                      id="replacement_window_days"
                      name="replacement_window_days"
                      min={1}
                      max={90}
                      value={replacementDays}
                      onChange={e => setReplacementDays(Math.max(1, parseInt(e.target.value) || 1))}
                    />
                  </FormField>
                )}
              </div>
            </FormGrid>
          </FormSection>
        )}

        {BRAND_SECTIONS.map(section => (
          // i18n-keys: admin.commerce.brandForm.sections.*
          <FormSection key={section} title={t(`brandForm.sections.${BRAND_SECTION_KEYS[section]}.title`)} description={t(`brandForm.sections.${BRAND_SECTION_KEYS[section]}.description`)} collapsible>
            <EntityProfileFields specs={BRAND_PROFILE_FIELDS} section={section} values={brand} />
          </FormSection>
        ))}
      </LockedFieldset>

      {/* Shared editor bottom bar. See infra/docs/plans/EDITOR_SESSION_SEMANTICS.md. */}
      <FormFooter
        sticky
        lock={lock}
        draftBadge={isDraft ? <Badge tone="amber">{t('brandForm.status.draftPending')}</Badge> : undefined}
        discard={
          isDraft && discardAction
            ? () => {
                const fd = new FormData()
                fd.set('intent', 'discard')
                void discardAction(fd)
              }
            : undefined
        }
        cancel={
          edit.sessionId
            ? async () => {
                const ok = await edit.cancel()
                if (ok) router.push(ap(backUrl && backUrl.startsWith('/admin/brands') ? backUrl : '/admin/brands'))
              }
            : undefined
        }
        cancelHref={edit.sessionId ? undefined : ap(backUrl && backUrl.startsWith('/admin/brands') ? backUrl : '/admin/brands')}
      >
        {isDraft ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="submit"
              name="intent"
              value="draft"
              formNoValidate
              disabled={isSubmitting}
              className="control-md border border-border-secondary bg-surface text-foreground hover:bg-surface-secondary font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting ? t('brandForm.actions.saving') : t('brandForm.actions.saveDraft')}
            </button>
            <button
              type="submit"
              name="intent"
              value="publish"
              disabled={isSubmitting}
              className="control-md bg-accent-500 hover:bg-accent-600 text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting ? t('brandForm.actions.publishing') : brand ? t('brandForm.actions.updatePublish') : t('brandForm.actions.savePublish')}
            </button>
          </div>
        ) : (
          <button
            type="submit"
            disabled={isSubmitting}
            className="control-md bg-accent-500 hover:bg-accent-600 text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isSubmitting ? tc('status.saving') : submitLabel || (brand ? t('brandForm.actions.update') : t('brandForm.actions.create'))}
          </button>
        )}
      </FormFooter>
    </form>
  )
}

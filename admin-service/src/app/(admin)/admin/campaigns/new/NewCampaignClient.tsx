'use client'

import {
  renderConditionals,
  renderTemplate as renderVars,
  sampleVariableMap,
  stripDoubleBraceTokens,
} from '@/lib/templates/variables-shared'
import { useState, useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useToast } from '@/contexts/ToastContext'
import EmailComposer from '@/components/admin/email-composer/EmailComposer'
import { CAMPAIGN_VARIABLES } from '@/components/admin/email-composer/campaign-variables'
import AdminSelect, { type SelectOption } from '@/components/admin/AdminSelect'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import { ap } from '@/lib/shared/admin-path'
import { FormButton, FormFooter, stickyAboveFooter } from '@/components/admin/kit/form'
import { RequireWrite, RequireAi } from '@/contexts/AdminScopesContext'

interface CouponOption {
  id: string
  code: string
  discount_type: string
  discount_value: number
  description: string | null
}

interface ScenarioOption {
  kind: string
  name: string
  description: string
  trigger?: string
  default_parameters: Record<string, number | boolean | string>
}

const SAMPLE_VARS: Record<string, string | number> = {
  firstName: 'Sample',
  itemCount: 3,
  cartItems: '<ul><li>2 × Widget (₹500)</li><li>1 × Gadget (₹1200)</li></ul>',
  orderNumber: 'TEST-12345',
  total: '2200.00',
  discountPercent: 10,
  couponCode: 'BACK-AB12CD',
  productName: 'Sample Product',
  productImageUrl: 'https://placehold.co/400x300/f5f5f5/999999?text=Product',
  oldPrice: '999',
  newPrice: '799',
  ctaUrl: '#',
}

// Same pipeline as the send: scenario vars, then registered variables (samples), then unset vars collapse.
function renderTemplate(template: string, vars: Record<string, string | number>, country?: string | null): string {
  const samples = sampleVariableMap(undefined, country)
  const filled = renderVars(renderVars(renderConditionals(template || '', { ...samples, ...vars }), vars), samples)
  return stripDoubleBraceTokens(filled).replace(/\{(\w+)\}/g, (_m, k) => (vars[k] != null ? String(vars[k]) : ''))
}

const campaignVarKeys = CAMPAIGN_VARIABLES.map(v => v.key)

const EMPTY = {
  name: '',
  kind: '',
  description: '',
  delay_hours: 0,
  discount_percent: 0,
  coupon_id: null as string | null,
  scenario_kind: '' as string,
  subject_template: '',
  body_template: '',
}

export default function NewCampaignClient() {
  const t = useTranslations('admin.customers')
  // Coupon amounts and the sample cart read in the store's currency abroad; India's as before.
  const india = useStoreIsIndia()
  const country = useStoreConfig().region?.country
  const sf = useStoreFormatters()
  const sampleVars = india ? SAMPLE_VARS : { ...SAMPLE_VARS, cartItems: `<ul><li>2 × Widget (${sf.money(500)})</li><li>1 × Gadget (${sf.money(1200)})</li></ul>` }
  const router = useRouter()
  const searchParams = useSearchParams()
  const { showToast } = useToast()
  const [form, setForm] = useState(EMPTY)
  const [coupons, setCoupons] = useState<CouponOption[]>([])
  const [couponsLoaded, setCouponsLoaded] = useState(false)
  const [scenarios, setScenarios] = useState<ScenarioOption[]>([])
  const [creating, setCreating] = useState(false)
  const [aiPrompt, setAiPrompt] = useState('')
  const [aiGenerating, setAiGenerating] = useState(false)
  const [aiError, setAiError] = useState<string | null>(null)

  useEffect(() => {
    loadCoupons()
    loadScenarios()
  }, [])

  useEffect(() => {
    const presetScenario = searchParams.get('scenario')
    if (presetScenario && scenarios.some(s => s.kind === presetScenario)) {
      setForm(f => (f.scenario_kind ? f : { ...f, scenario_kind: presetScenario }))
    }
  }, [searchParams, scenarios])

  async function loadScenarios() {
    const res = await fetch('/api/admin/campaigns/scenarios', { credentials: 'include' })
    if (res.ok) {
      const data = await res.json()
      setScenarios(data.scenarios || [])
    }
  }

  async function loadCoupons() {
    if (couponsLoaded) return
    const res = await fetch('/api/admin/campaigns/coupons', { credentials: 'include' })
    if (res.ok) {
      const data = await res.json()
      setCoupons(data.coupons || [])
    }
    setCouponsLoaded(true)
  }

  async function generateWithAI() {
    if (!aiPrompt.trim()) return
    setAiGenerating(true)
    setAiError(null)
    try {
      const scenario = scenarios.find(s => s.kind === form.scenario_kind)
      const res = await fetch('/api/admin/campaigns/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          prompt: aiPrompt.trim(),
          campaignName: form.name,
          scenarioKind: form.scenario_kind || null,
          scenarioName: scenario?.name || null,
          scenarioDescription: scenario?.description || null,
          scenarioTrigger: scenario?.trigger || null,
          discountPercent: form.discount_percent || 0,
        }),
      })
      const data = await res.json()
      if (res.ok) {
        setForm(f => ({
          ...f,
          name: f.name.trim() ? f.name : data.name || f.name,
          kind: f.kind.trim() ? f.kind : data.kind || f.kind,
          subject_template: data.subject_template,
          body_template: data.body_template,
        }))
        showToast(t('campaigns.new.templateGenerated'), 'success')
      } else {
        setAiError(data.error || t('campaigns.editor.generationFailed'))
      }
    } catch {
      setAiError(t('campaigns.editor.generationRetry'))
    } finally {
      setAiGenerating(false)
    }
  }

  async function create() {
    if (!form.name.trim() || !form.kind.trim()) {
      showToast(t('campaigns.new.nameKindRequired'), 'error')
      return
    }
    setCreating(true)
    try {
      const res = await fetch('/api/admin/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(form),
      })
      const data = await res.json()
      if (res.ok) {
        showToast(t('campaigns.new.created'), 'success')
        router.push(ap(`/admin/campaigns/${data.kind}`))
      } else {
        showToast(data.error || t('campaigns.new.createFailed'), 'error')
      }
    } finally {
      setCreating(false)
    }
  }

  const selectedCoupon = coupons.find(c => c.id === form.coupon_id)
  const couponOptions: import('@/components/admin/AdminSelect').SelectOption[] = [
    { value: '', label: t('campaigns.editor.noCoupon') },
    ...coupons.map(c => {
      const off =
        c.discount_type === 'percentage'
          ? t('campaigns.percentOff', { percent: String(c.discount_value) })
          : india
            ? t('campaigns.editor.amountOff', { amount: String(c.discount_value) })
            : t('campaigns.abroad.amountOff', { amount: sf.money(Number(c.discount_value)) })
      return { value: c.id, label: `${c.code} — ${off}${c.description ? ` (${c.description})` : ''}` }
    }),
  ]
  const previewVars = selectedCoupon
    ? {
        ...sampleVars,
        couponCode: selectedCoupon.code,
        discountPercent: selectedCoupon.discount_type === 'percentage' ? selectedCoupon.discount_value : 0,
      }
    : sampleVars
  const previewSubject = renderTemplate(form.subject_template || t('campaigns.new.subjectPreview'), previewVars, country)
  const previewBody = renderTemplate(
    form.body_template || `<p style="color:#888;font-family:sans-serif">${t('campaigns.new.bodyPreview')}</p>`,
    previewVars,
    country
  )

  return (
    <div className="space-y-5 max-md:space-y-4">
      <RequireWrite scope="campaigns:write">
        <RequireAi scope="mailer:write">
          <div className="bg-surface-elevated rounded-xl border border-border-default p-5 max-md:p-4 space-y-3">
            <p className="text-sm font-semibold text-foreground uppercase tracking-wide">
              {t('campaigns.form.generateAi')}
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={aiPrompt}
                onChange={e => setAiPrompt(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && generateWithAI()}
                placeholder={t('campaigns.new.aiPlaceholder')}
                className="min-w-0 flex-1 field-normal border border-border-secondary bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500"
              />
              <button
                type="button"
                onClick={generateWithAI}
                disabled={aiGenerating || !aiPrompt.trim()}
                className="px-4 h-control whitespace-nowrap bg-secondary-500 hover:bg-secondary-600 text-white rounded-lg text-sm font-semibold transition-all active:scale-95 disabled:opacity-50 shrink-0"
              >
                {aiGenerating ? t('campaigns.editor.generating') : t('campaigns.editor.generate')}
              </button>
            </div>
            {aiError && <p className="text-xs text-red-600 dark:text-red-400">{aiError}</p>}
            <p className="text-[10px] text-foreground-muted">
              {t('campaigns.new.aiHint')}
            </p>
          </div>
        </RequireAi>
      </RequireWrite>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-md:gap-4">
        <div className="min-w-0 bg-surface-elevated rounded-xl border border-border-default p-5 max-md:p-4 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
                {t('campaigns.form.campaignName')}
              </label>
              <input
                type="text"
                value={form.name}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                placeholder={t('campaigns.new.namePlaceholder')}
                className="w-full field-normal border border-border-secondary bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
                {t('campaigns.form.kindSlug')}
              </label>
              <input
                type="text"
                value={form.kind}
                onChange={e => setForm(f => ({ ...f, kind: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') }))}
                placeholder={t('campaigns.new.slugPlaceholder')}
                className="w-full field-normal border border-border-secondary bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500"
              />
              <p className="text-[10px] text-foreground-muted mt-1">
                {t('campaigns.new.slugHint')}
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
              {t('campaigns.form.descriptionOptional')}
            </label>
            <AIEnrichButton
              fieldLabel="Campaign description"
              value={form.description}
              onChange={v => setForm(f => ({ ...f, description: v }))}
              scope="campaigns:write"
              format="plain"
              write
              context={`A one-line internal description of an automated store campaign.${form.name ? ` Campaign name: "${form.name}".` : ''}${form.subject_template ? ` Subject: "${form.subject_template}".` : ''}`}
            >
              <input
                type="text"
                value={form.description}
                onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                className="w-full px-3 pe-9 h-control text-sm border border-border-secondary rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500"
              />
            </AIEnrichButton>
          </div>

          <div>
            <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
              {t('campaigns.form.scenarioTrigger')}
            </label>
            <AdminSelect
              value={form.scenario_kind}
              options={[
                { value: '', label: t('campaigns.editor.noScenario') },
                ...scenarios.map(s => ({ value: s.kind, label: `${s.name} — ${s.description}` })),
              ]}
              onChange={v => setForm(f => ({ ...f, scenario_kind: v }))}
            />
            <p className="text-[10px] text-foreground-muted mt-1">
              {t('campaigns.form.scenarioHint')}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
                {t('campaigns.form.delayHours')}
              </label>
              <input
                type="number"
                min={0}
                max={720}
                value={form.delay_hours}
                onChange={e => setForm(f => ({ ...f, delay_hours: parseInt(e.target.value || '0', 10) }))}
                className="w-full field-normal border border-border-secondary bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500"
              />
              <p className="text-[10px] text-foreground-muted mt-1">{t('campaigns.new.delayHint')}</p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
                {t('campaigns.form.discountPercent')}
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={form.discount_percent}
                onChange={e => setForm(f => ({ ...f, discount_percent: parseInt(e.target.value || '0', 10) }))}
                className="w-full field-normal border border-border-secondary bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500"
              />
              <p className="text-[10px] text-foreground-muted mt-1">
                {t('campaigns.new.discountHint')}
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
              {t('campaigns.form.assignCoupon')}
            </label>
            <AdminSelect
              value={form.coupon_id || ''}
              options={couponOptions}
              onChange={v => setForm(f => ({ ...f, coupon_id: v || null }))}
            />
            {selectedCoupon && (
              <p className="text-[10px] text-accent-500 mt-1">
                {t('campaigns.form.couponInjected', { token: '{couponCode}' })}
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
              {t('campaigns.form.subjectLine')}
            </label>
            <AIEnrichButton
              fieldLabel="Subject line"
              value={form.subject_template}
              onChange={v => setForm(f => ({ ...f, subject_template: v }))}
              scope="campaigns:write"
              format="subject"
              variables={campaignVarKeys}
              write
              context={`Campaign: ${form.name || 'new campaign'}${form.description ? ` (${form.description})` : ''}.`}
            >
              <input
                type="text"
                value={form.subject_template}
                onChange={e => setForm(f => ({ ...f, subject_template: e.target.value }))}
                className="w-full px-3 pe-8 h-control text-sm border border-border-secondary rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500"
              />
            </AIEnrichButton>
          </div>

          <div>
            <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
              {t('campaigns.form.emailBody')}
            </label>
            <div className="relative">
              <EmailComposer
                value={form.body_template}
                onChange={v => setForm(f => ({ ...f, body_template: v }))}
                extraVariables={CAMPAIGN_VARIABLES}
                ctaHref="{ctaUrl}"
                minHeight={260}
              />
              <AIEnrichButton
                placement="in-field"
                anchorClassName="absolute end-3 bottom-3 z-10"
                fieldLabel="Email body (HTML)"
                value={form.body_template}
                onChange={v => setForm(f => ({ ...f, body_template: v }))}
                scope="campaigns:write"
                format="html"
                variables={campaignVarKeys}
                write
                context={`Campaign: ${form.name || 'new campaign'}. Subject: "${form.subject_template}". One call-to-action button linking to {ctaUrl}.`}
              />
            </div>
            <p className="text-[10px] text-foreground-muted mt-1">
              {t('campaigns.new.variables')} <code dir="ltr" className="px-1 bg-surface-secondary rounded">{'{firstName}'}</code>{' '}
              <code dir="ltr" className="px-1 bg-surface-secondary rounded">{'{orderNumber}'}</code>{' '}
              <code dir="ltr" className="px-1 bg-surface-secondary rounded">{'{couponCode}'}</code>{' '}
              <code dir="ltr" className="px-1 bg-surface-secondary rounded">{'{discountPercent}'}</code>{' '}
              <code dir="ltr" className="px-1 bg-surface-secondary rounded">{'{productName}'}</code>{' '}
              <code dir="ltr" className="px-1 bg-surface-secondary rounded">{'{productImageUrl}'}</code>{' '}
              <code dir="ltr" className="px-1 bg-surface-secondary rounded">{'{ctaUrl}'}</code>
            </p>
          </div>
        </div>

        <div className="min-w-0 bg-surface-elevated rounded-xl border border-border-default p-5 max-md:p-4 lg:self-start admin-sticky-pane" style={stickyAboveFooter}>
          <h3 className="text-sm font-semibold text-foreground uppercase tracking-wide mb-3">{t('campaigns.form.preview')}</h3>
          <div className="border border-border-default rounded-lg overflow-hidden">
            <div className="px-4 py-2 bg-surface-secondary border-b border-border-default text-xs break-words">
              <span className="text-foreground-muted">{t('campaigns.form.subject')}</span>{' '}
              <span className="font-semibold text-foreground">{previewSubject}</span>
            </div>
            <div className="overflow-x-auto p-4 bg-white text-zinc-900" dangerouslySetInnerHTML={{ __html: previewBody }} />
          </div>
        </div>
      </div>

      <FormFooter cancelHref={ap('/admin/campaigns')}>
        <RequireWrite scope="campaigns:write">
          <FormButton
            type="button"
            onClick={create}
            disabled={!form.name.trim() || !form.kind.trim()}
            pending={creating}
            pendingLabel={t('campaigns.new.creating')}
          >
            {t('campaigns.form.saveDraft')}
          </FormButton>
        </RequireWrite>
      </FormFooter>
    </div>
  )
}

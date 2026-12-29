'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Plus, Sparkles } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import AdminSelect from '@/components/admin/AdminSelect'
import AIEnrichButton, { controllerEnrichEndpoint } from '@/components/admin/AIEnrichButton'
import DateTimePicker from '@/components/ui/DateTimePicker'
import { Banner, Card, ErrorState, FormButton, FormField, FormSkeleton, NumberInput, SegmentedControl, TextInput, api } from '@/components/admin/kit'
import type { MergeContact } from '@controller/lib/ecom-campaigns/render'
import { CAMPAIGN_KINDS, type Campaign, type CampaignKind, type Segment, type Step } from '@controller/lib/ecom-campaigns/types'
import type { CouponRow } from '@controller/lib/platform-coupons/admin'
import { API as COUPONS } from '../coupons/_components/shared'
import StepEditor, { type Brief, type Templates } from './_components/StepEditor'
import { API, HOME, HOUR_OPTIONS, isoToIst, istToIso, useLoad } from './_components/shared'

interface Form {
  name: string
  kind: CampaignKind
  segment_id: string
  steps: Step[]
  start: string
  quiet_start: number
  quiet_end: number
  rate_per_minute: number
  daily_limit: number | null
  require_consent: boolean
}

const AI_ENDPOINT = controllerEnrichEndpoint('marketing')
const BRIEF_CTX = 'This is part of the brief an AI uses to plan an outreach campaign for Jeffi Stores, an ecom platform for store owners in India.'

const SAMPLE: MergeContact = { name: 'Asha Verma', email: 'asha@example.com', phone: '+919800000000', company: 'Asha Hardware', city: 'Chennai', fields: {} }
const newStep = (i: number): Step => ({ id: Math.random().toString(36).slice(2, 10), delayHours: i === 0 ? 0 : 48, when: i === 0 ? 'all' : 'not_opened', email: { subject: '', body: '' } })
const EDITABLE = ['draft', 'scheduled', 'paused']

const fromCampaign = (c: Campaign): Form => ({
  name: c.name, kind: c.kind, segment_id: c.segment_id ?? '', steps: c.steps, start: isoToIst(c.start_at),
  quiet_start: c.quiet_start, quiet_end: c.quiet_end, rate_per_minute: c.rate_per_minute, daily_limit: c.daily_limit, require_consent: c.require_consent,
})

// i18n-keys: controller.marketing.campaigns.kinds.*
// i18n-keys: controller.marketing.campaigns.kindHints.*
export default function CampaignEditorClient({ id }: { id?: string }) {
  const t = useTranslations('controller.marketing')
  const router = useRouter()
  const { showToast } = useToast()
  const canWrite = useCanWrite('marketing')
  const segments = useLoad<{ segments: Segment[] }>(`${API}/segments`)
  const existing = useLoad<{ campaign: Campaign }>(id ? `${API}/${id}` : null)
  const coupons = useLoad<{ coupons: CouponRow[] }>(COUPONS)
  const [form, setForm] = useState<Form | null>(id ? null : { name: '', kind: 'broadcast', segment_id: '', steps: [newStep(0)], start: '', quiet_start: 21, quiet_end: 9, rate_per_minute: 60, daily_limit: null, require_consent: false })
  const [brief, setBrief] = useState<Brief>({ goal: '', audience: '', tone: '', offer: '' })
  const [templates, setTemplates] = useState<Templates>({})
  const [saving, setSaving] = useState(false)
  const [planning, setPlanning] = useState(false)

  useEffect(() => {
    if (existing.data?.campaign && !form) setForm(fromCampaign(existing.data.campaign))
  }, [existing.data, form])

  const asked = useRef(new Set<string>())
  const needTemplates = useCallback((c: 'whatsapp' | 'sms') => {
    if (asked.current.has(c)) return
    asked.current.add(c)
    api(`${API}/templates?channel=${c}`).then(r => setTemplates(x => ({ ...x, [c]: r.ok ? r.data.templates : [] })))
  }, [])

  useEffect(() => {
    if (!form) return
    if (form.steps.some(s => s.whatsapp)) needTemplates('whatsapp')
    if (form.steps.some(s => s.sms)) needTemplates('sms')
  }, [form, needTemplates])

  if (id && existing.error) return <ErrorState body={existing.error} />
  if (!form) return <FormSkeleton sections={3} />

  const status = existing.data?.campaign.status ?? 'draft'
  const readOnly = !canWrite || !EDITABLE.includes(status)
  const patch = (p: Partial<Form>) => setForm(f => (f ? { ...f, ...p } : f))
  const setStep = (i: number, s: Step) => patch({ steps: form.steps.map((x, j) => (j === i ? s : x)) })

  async function plan() {
    setPlanning(true)
    const r = await api(`${API}/ai`, { method: 'POST', json: { task: 'sequence', ...brief, kind: form!.kind, steps: Math.max(3, form!.steps.length) } })
    setPlanning(false)
    if (!r.ok) return showToast(r.data.error || t('campaigns.ai.failed'), 'error')
    const plan = r.data.result as { name: string; steps: { delayHours: number; when: Step['when']; subject: string; preheader?: string; body: string; ctaLabel?: string }[] }
    patch({
      name: form!.name || plan.name,
      steps: plan.steps.map((s, i) => ({ ...newStep(i), delayHours: s.delayHours, when: s.when, email: { subject: s.subject, preheader: s.preheader, body: s.body, ctaLabel: s.ctaLabel } })),
    })
  }

  async function save() {
    setSaving(true)
    const payload = {
      name: form!.name, kind: form!.kind, segment_id: form!.segment_id || null, steps: form!.steps, start_at: istToIso(form!.start),
      quiet_start: form!.quiet_start, quiet_end: form!.quiet_end, rate_per_minute: form!.rate_per_minute, daily_limit: form!.daily_limit, require_consent: form!.require_consent,
    }
    const r = await api(id ? `${API}/${id}` : API, { method: id ? 'PATCH' : 'POST', json: payload })
    setSaving(false)
    if (!r.ok) return showToast(r.data.error || t('campaigns.common.failed'), 'error')
    showToast(t('campaigns.editor.saved'), 'success')
    router.push(`${HOME}/${r.data.campaign.id}`)
  }

  const sequence = form.kind !== 'broadcast'
  const scenario = !!existing.data?.campaign.scenario
  return (
    <div className="space-y-4">
      {id && !EDITABLE.includes(status) && <Banner ok={false}>{t('campaigns.editor.pauseToEdit')}</Banner>}
      <Card title={t('campaigns.editor.basics')}>
        <div className="space-y-4">
          <FormField label={t('campaigns.editor.name')} required>
            <TextInput value={form.name} disabled={readOnly} onChange={e => patch({ name: e.target.value })} />
          </FormField>
          {scenario ? <p className="text-sm text-foreground-muted">{t('campaigns.scenarios.editorHint')}</p> : (
            <>
              <FormField label={t('campaigns.editor.kind')} hint={t(`campaigns.kindHints.${form.kind}`)}>
                <SegmentedControl
                  ariaLabel={t('campaigns.editor.kind')}
                  value={form.kind}
                  options={CAMPAIGN_KINDS.map(k => ({ value: k, label: t(`campaigns.kinds.${k}`) }))}
                  onChange={k => !readOnly && patch({ kind: k, steps: k === 'broadcast' ? form.steps.slice(0, 1) : form.steps })}
                />
              </FormField>
              <FormField label={t('campaigns.editor.segment')} hint={t('campaigns.editor.segmentHint')}>
                <AdminSelect
                  value={form.segment_id}
                  disabled={readOnly}
                  placeholder={t('campaigns.editor.pickSegment')}
                  onChange={v => patch({ segment_id: v })}
                  options={(segments.data?.segments ?? []).map(s => ({ value: s.id, label: s.name }))}
                />
              </FormField>
            </>
          )}
        </div>
      </Card>

      {!readOnly && (
        <Card title={t('campaigns.ai.briefTitle')} hint={t('campaigns.ai.briefHint')}>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label={t('campaigns.ai.goal')}>
              <AIEnrichButton fieldLabel={t('campaigns.ai.goal')} value={brief.goal} onChange={v => setBrief({ ...brief, goal: v })} scope="campaigns:write" endpoint={AI_ENDPOINT} format="plain" write context={`${BRIEF_CTX} This field is the campaign goal: what the outreach should achieve. Other brief fields: goal "${brief.goal}", audience "${brief.audience}", offer "${brief.offer}", tone "${brief.tone}".`}>
                <TextInput className="pe-9" value={brief.goal} placeholder={t('campaigns.ai.goalPlaceholder')} onChange={e => setBrief({ ...brief, goal: e.target.value })} />
              </AIEnrichButton>
            </FormField>
            <FormField label={t('campaigns.ai.audience')}>
              <AIEnrichButton fieldLabel={t('campaigns.ai.audience')} value={brief.audience} onChange={v => setBrief({ ...brief, audience: v })} scope="campaigns:write" endpoint={AI_ENDPOINT} format="plain" write context={`${BRIEF_CTX} This field is who the campaign is aimed at. Other brief fields: goal "${brief.goal}", audience "${brief.audience}", offer "${brief.offer}", tone "${brief.tone}".`}>
                <TextInput className="pe-9" value={brief.audience} placeholder={t('campaigns.ai.audiencePlaceholder')} onChange={e => setBrief({ ...brief, audience: e.target.value })} />
              </AIEnrichButton>
            </FormField>
            <FormField label={t('campaigns.ai.offer')}>
              <AIEnrichButton fieldLabel={t('campaigns.ai.offer')} value={brief.offer} onChange={v => setBrief({ ...brief, offer: v })} scope="campaigns:write" endpoint={AI_ENDPOINT} format="plain" write context={`${BRIEF_CTX} This field is the offer or hook the campaign promotes. Other brief fields: goal "${brief.goal}", audience "${brief.audience}", offer "${brief.offer}", tone "${brief.tone}".`}>
                <TextInput className="pe-9" value={brief.offer} onChange={e => setBrief({ ...brief, offer: e.target.value })} />
              </AIEnrichButton>
            </FormField>
            <FormField label={t('campaigns.ai.tone')}>
              <AIEnrichButton fieldLabel={t('campaigns.ai.tone')} value={brief.tone} onChange={v => setBrief({ ...brief, tone: v })} scope="campaigns:write" endpoint={AI_ENDPOINT} format="plain" write context={`${BRIEF_CTX} This field is the voice the copy should use. Other brief fields: goal "${brief.goal}", audience "${brief.audience}", offer "${brief.offer}", tone "${brief.tone}".`}>
                <TextInput className="pe-9" value={brief.tone} placeholder={t('campaigns.ai.tonePlaceholder')} onChange={e => setBrief({ ...brief, tone: e.target.value })} />
              </AIEnrichButton>
            </FormField>
          </div>
          {sequence && (
            <div className="mt-3">
              <FormButton type="button" variant="secondary" icon={Sparkles} pending={planning} onClick={plan}>
                {t('campaigns.ai.plan')}
              </FormButton>
            </div>
          )}
        </Card>
      )}

      {form.steps.map((s, i) => (
        <StepEditor
          key={s.id}
          step={s}
          index={i}
          brief={brief}
          templates={templates}
          coupons={coupons.data?.coupons ?? null}
          sample={SAMPLE}
          disabled={readOnly}
          onChange={x => setStep(i, x)}
          onRemove={form.steps.length > 1 ? () => patch({ steps: form.steps.filter((_, j) => j !== i) }) : undefined}
          onNeedTemplates={needTemplates}
        />
      ))}
      {sequence && !readOnly && form.steps.length < 10 && (
        <FormButton type="button" variant="secondary" icon={Plus} onClick={() => patch({ steps: [...form.steps, newStep(form.steps.length)] })}>
          {t('campaigns.editor.addStep')}
        </FormButton>
      )}

      <Card title={t('campaigns.editor.schedule')}>
        <div className="grid gap-4 sm:grid-cols-2">
          {!scenario && (
            <FormField label={t('campaigns.editor.start')} hint={t('campaigns.editor.startHint')}>
              <DateTimePicker value={form.start} disabled={readOnly} onChange={v => patch({ start: v })} />
            </FormField>
          )}
          <FormField label={t('campaigns.editor.rate')} hint={t('campaigns.editor.rateHint')}>
            <NumberInput min={1} max={600} value={form.rate_per_minute} disabled={readOnly} onChange={e => patch({ rate_per_minute: Number(e.target.value) || 1 })} />
          </FormField>
          <FormField label={t('campaigns.editor.daily')} hint={t('campaigns.editor.dailyHint')}>
            <NumberInput min={1} value={form.daily_limit ?? ''} disabled={readOnly} onChange={e => patch({ daily_limit: Number(e.target.value) || null })} />
          </FormField>
          <FormField label={t('campaigns.editor.quietStart')} hint={t('campaigns.editor.quietHint')}>
            <AdminSelect value={String(form.quiet_start)} disabled={readOnly} onChange={v => patch({ quiet_start: Number(v) })} options={HOUR_OPTIONS} />
          </FormField>
          <FormField label={t('campaigns.editor.quietEnd')}>
            <AdminSelect value={String(form.quiet_end)} disabled={readOnly} onChange={v => patch({ quiet_end: Number(v) })} options={HOUR_OPTIONS} />
          </FormField>
        </div>
        <label className="mt-4 flex items-start gap-2 text-sm text-foreground">
          <input type="checkbox" className="mt-0.5" checked={form.require_consent} disabled={readOnly} onChange={e => patch({ require_consent: e.target.checked })} />
          <span>
            {t('campaigns.editor.requireConsent')}
            <span className="block text-xs text-foreground-muted">{t('campaigns.editor.requireConsentHint')}</span>
          </span>
        </label>
      </Card>

      {!readOnly && (
        <div className="flex justify-end gap-2">
          <FormButton type="button" variant="secondary" onClick={() => router.push(id ? `${HOME}/${id}` : HOME)}>
            {t('campaigns.common.cancel')}
          </FormButton>
          <FormButton type="button" pending={saving} disabled={!form.name.trim()} onClick={save}>
            {t('campaigns.editor.save')}
          </FormButton>
        </div>
      )}
    </div>
  )
}

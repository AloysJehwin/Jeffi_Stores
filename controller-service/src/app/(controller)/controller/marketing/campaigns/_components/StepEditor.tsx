'use client'

import { useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Mail, MessageCircle, MessageSquare, Sparkles, Trash2 } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import AdminSelect from '@/components/admin/AdminSelect'
import AIEnrichButton, { controllerEnrichEndpoint } from '@/components/admin/AIEnrichButton'
import { Card, FormButton, FormField, NumberInput, TextArea, TextInput, api } from '@/components/admin/kit'
import { bodyHtml, ctaButton, MERGE_FIELDS, mergeVars, namesCoupon, renderMerge, type MergeContact } from '@controller/lib/ecom-campaigns/render'
import type { CampaignTemplate } from '@controller/lib/ecom-campaigns/templates'
import { STEP_CONDITIONS, type Channel, type Step, type TemplateContent } from '@controller/lib/ecom-campaigns/types'
import type { CouponRow } from '@controller/lib/platform-coupons/admin'
import { useGives } from '../../coupons/_components/shared'
import { API, languageName } from './shared'

export interface Brief {
  goal: string
  audience: string
  tone: string
  offer: string
}

export type Templates = Partial<Record<'whatsapp' | 'sms', CampaignTemplate[]>>

const AI_ENDPOINT = controllerEnrichEndpoint('marketing')
const ICONS = { email: Mail, whatsapp: MessageCircle, sms: MessageSquare }

// i18n-keys: controller.marketing.campaigns.step.when.*
// i18n-keys: controller.console.coupons.states.*
// i18n-keys: controller.console.coupons.regions.*
export default function StepEditor(p: {
  step: Step
  index: number
  brief: Brief
  templates: Templates
  /** The platform's coupons; null while they load. */
  coupons: CouponRow[] | null
  sample: MergeContact
  disabled?: boolean
  onChange: (s: Step) => void
  onRemove?: () => void
  onNeedTemplates: (c: 'whatsapp' | 'sms') => void
}) {
  const t = useTranslations('controller.marketing')
  const tc = useTranslations('controller.console')
  const gives = useGives()
  const page = useLocale()
  const { showToast } = useToast()
  const { step, index } = p
  const [busy, setBusy] = useState<string | null>(null)
  const [subjects, setSubjects] = useState<string[]>([])
  const body = useRef<HTMLTextAreaElement>(null)
  const set = (patch: Partial<Step>) => p.onChange({ ...step, ...patch })

  function toggle(c: Channel) {
    if (step[c]) return set({ [c]: undefined } as Partial<Step>)
    if (c === 'email') return set({ email: { subject: '', body: '' } })
    p.onNeedTemplates(c)
    set({ [c]: { slug: '', vars: {} } } as Partial<Step>)
  }

  async function ai(task: string, extra: Record<string, unknown>) {
    setBusy(task)
    const r = await api(`${API}/ai`, { method: 'POST', json: { task, ...p.brief, ...extra } })
    setBusy(null)
    if (!r.ok) showToast(r.data.error || t('campaigns.ai.failed'), 'error')
    return r.ok ? r.data.result : null
  }

  async function writeCopy() {
    const offer = [p.brief.offer, coupon && `${coupon.benefits.map(gives).join(', ')} with the coupon code {coupon} (write it exactly like that)`].filter(Boolean).join('. ')
    const r = await ai('copy', { current: step.email?.body, offer })
    if (r) set({ email: { ...step.email!, subject: r.subject, preheader: r.preheader || step.email?.preheader, body: r.body, ctaLabel: r.ctaLabel || step.email?.ctaLabel } })
  }

  async function suggestSubjects() {
    const r = await ai('subjects', { body: step.email?.body })
    if (r) setSubjects(r.subjects ?? [])
  }

  async function fillSlots(c: 'whatsapp' | 'sms', tmpl: CampaignTemplate) {
    const r = await ai('template_vars', { body: tmpl.body, slots: tmpl.slots })
    if (r?.vars) set({ [c]: { ...step[c]!, vars: { ...step[c]!.vars, ...r.vars } } } as Partial<Step>)
  }

  function insert(field: string) {
    const el = body.current
    const token = `{${field}}`
    const text = step.email?.body ?? ''
    const at = el ? el.selectionStart : text.length
    set({ email: { ...step.email!, body: text.slice(0, at) + token + text.slice(at) } })
  }

  const email = step.email
  const coupon = p.coupons?.find(c => c.id === step.coupon)
  const limits = (c: CouponRow) => [
    c.named > 0 && t('campaigns.step.couponNamed', { n: c.named }),
    c.audience === 'new' && tc('coupons.audiences.new'),
    c.region !== 'any' && tc(`coupons.regions.${c.region}`),
  ].filter(Boolean).join(', ')
  const couponHint = [step.coupon && t('campaigns.step.couponHint', { field: '{coupon}' }), coupon && limits(coupon) && t('campaigns.step.couponOnly', { who: limits(coupon) })].filter(Boolean).join(' ')
  const couponProblem = step.coupon ? !!p.coupons && coupon?.state !== 'active' && t('campaigns.step.couponOff') : namesCoupon(step) && t('campaigns.step.couponMissing', { field: '{coupon}' })
  const briefCtx = [p.brief.goal && `Goal: ${p.brief.goal}.`, p.brief.audience && `Audience: ${p.brief.audience}.`, p.brief.offer && `Offer: ${p.brief.offer}.`, p.brief.tone && `Tone: ${p.brief.tone}.`].filter(Boolean).join(' ')
  const mergeNames = MERGE_FIELDS.filter(f => f !== 'unsubscribeUrl' && (f !== 'coupon' || step.coupon))
  const sampleVars = mergeVars(p.sample, { ctaUrl: email?.ctaUrl || '', unsubscribeUrl: '#', coupon: coupon?.code })
  const preview = email ? renderMerge(bodyHtml(email.body), sampleVars, true) + (email.ctaLabel && email.ctaUrl ? ctaButton(renderMerge(email.ctaLabel, sampleVars, false), email.ctaUrl) : '') : ''

  function templateBlock(c: 'whatsapp' | 'sms', content: TemplateContent) {
    const list = p.templates[c]
    const tmpl = list?.find(x => x.slug === content.slug)
    const text = tmpl ? tmpl.body.replace(/\{\{\s*(\d{1,2})\s*\}\}/g, (_m, n: string) => renderMerge(content.vars[n] ?? '', sampleVars, false) || `{{${n}}}`) : ''
    return (
      <div className="space-y-3">
        <FormField label={t('campaigns.step.template')} hint={tmpl && !tmpl.approved ? t('campaigns.step.notApproved') : c === 'whatsapp' ? t('campaigns.step.waHint') : undefined}>
          <AdminSelect
            value={content.slug}
            disabled={p.disabled || !list}
            placeholder={list ? t('campaigns.step.pickTemplate') : t('campaigns.common.loading')}
            onChange={slug => {
              const next = list?.find(x => x.slug === slug)
              set({ [c]: { slug, vars: Object.fromEntries((next?.slots ?? []).map(s => [s, content.vars[s] ?? ''])), buttonUrl: content.buttonUrl } } as Partial<Step>)
            }}
            options={(list ?? []).map(x => ({ value: x.slug, label: x.approved ? x.name : `${x.name} (${t('campaigns.step.unapproved')})`, hint: x.category ?? undefined }))}
          />
        </FormField>
        {tmpl && tmpl.slots.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {tmpl.slots.map(s => (
              <FormField key={s} label={`{{${s}}}`}>
                <AIEnrichButton fieldLabel={`{{${s}}}`} value={content.vars[s] ?? ''} onChange={v => set({ [c]: { ...content, vars: { ...content.vars, [s]: v } } } as Partial<Step>)} scope="campaigns:write" endpoint={AI_ENDPOINT} format="plain" write broadcast variables={mergeNames} maxLength={120} context={`Value for slot {{${s}}} of an approved ${c === 'whatsapp' ? 'WhatsApp' : 'SMS'} template from Jeffi Stores (an ecom platform for store owners in India), sent to many recipients; it may use merge fields written {name}. Template text: ${tmpl.body.slice(0, 400)} ${briefCtx}`}>
                  <TextInput className="pe-9" value={content.vars[s] ?? ''} disabled={p.disabled} onChange={e => set({ [c]: { ...content, vars: { ...content.vars, [s]: e.target.value } } } as Partial<Step>)} />
                </AIEnrichButton>
              </FormField>
            ))}
          </div>
        )}
        {tmpl && c === 'whatsapp' && tmpl.hasButton && (
          <FormField label={t('campaigns.step.buttonUrl')} hint={t('campaigns.step.buttonUrlHint')}>
            <TextInput value={content.buttonUrl ?? ''} disabled={p.disabled} placeholder={"https://"} onChange={e => set({ [c]: { ...content, buttonUrl: e.target.value } } as Partial<Step>)} />
          </FormField>
        )}
        {tmpl && c === 'whatsapp' && tmpl.approved && (
          <p className="text-xs text-foreground-muted">
            {tmpl.languages.length
              ? t('campaigns.step.languages', { list: new Intl.ListFormat(page, { type: 'conjunction' }).format(tmpl.languages.map(l => languageName(l, page))) })
              : t('campaigns.step.englishOnly')}
          </p>
        )}
        {tmpl && (
          <div className="flex flex-wrap items-start gap-3">
            <p className="min-w-0 flex-1 whitespace-pre-wrap rounded-lg bg-surface-secondary p-3 text-sm text-foreground">{text}</p>
            {tmpl.slots.length > 0 && !p.disabled && (
              <FormButton type="button" variant="secondary" icon={Sparkles} pending={busy === 'template_vars'} onClick={() => fillSlots(c, tmpl)}>
                {t('campaigns.ai.fillSlots')}
              </FormButton>
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <Card
      title={t('campaigns.step.title', { n: index + 1 })}
      action={p.onRemove && !p.disabled ? (
        <button type="button" onClick={p.onRemove} aria-label={t('campaigns.step.remove')} title={t('campaigns.step.remove')} className="inline-flex items-center justify-center max-md:h-11 max-md:w-11 text-foreground-muted hover:text-red-600">
          <Trash2 className="h-4 w-4" />
        </button>
      ) : undefined}
    >
      <div className="space-y-4">
        {index > 0 && (
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label={t('campaigns.step.delay')} hint={t('campaigns.step.delayHint')}>
              <NumberInput min={0} max={2160} value={step.delayHours} disabled={p.disabled} onChange={e => set({ delayHours: Math.max(0, Number(e.target.value) || 0) })} />
            </FormField>
            <FormField label={t('campaigns.step.whenLabel')}>
              <AdminSelect value={step.when} disabled={p.disabled} onChange={v => set({ when: v as Step['when'] })} options={STEP_CONDITIONS.map(w => ({ value: w, label: t(`campaigns.step.when.${w}`) }))} />
            </FormField>
          </div>
        )}
        <FormField label={t('campaigns.step.coupon')} hint={couponHint || undefined} error={couponProblem || undefined}>
          <AdminSelect
            value={step.coupon ?? ''}
            disabled={p.disabled || !p.coupons}
            placeholder={t('campaigns.step.noCoupon')}
            onChange={v => set({ coupon: v || undefined })}
            options={[
              { value: '', label: t('campaigns.step.noCoupon') },
              ...(p.coupons ?? []).filter(c => c.state === 'active' || c.state === 'notStarted' || c.id === step.coupon)
                .map(c => ({ value: c.id, label: c.state === 'active' ? c.code : `${c.code} (${tc(`coupons.states.${c.state}`)})`, hint: [limits(c), c.benefits.map(gives).join(', ')].filter(Boolean).join(' · ') })),
            ]}
          />
        </FormField>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('campaigns.step.channels')}>
          {(['email', 'whatsapp', 'sms'] as const).map(c => {
            const Icon = ICONS[c]
            const on = !!step[c]
            return (
              <button
                key={c}
                type="button"
                aria-pressed={on}
                disabled={p.disabled}
                onClick={() => toggle(c)}
                className={`inline-flex h-control items-center gap-1.5 rounded-lg border px-3 text-sm ${on ? 'border-accent-500 bg-accent-500/10 text-accent-600' : 'border-border-default text-foreground-muted hover:text-foreground'}`}
              >
                <Icon className="h-4 w-4" />
                {t(`campaigns.channels.${c}`)}
              </button>
            )
          })}
        </div>

        {email && (
          <section className="space-y-3 rounded-lg border border-border-default p-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1">
                <FormField label={t('campaigns.step.subject')}>
                  <AIEnrichButton fieldLabel={t('campaigns.step.subject')} value={email.subject} onChange={v => set({ email: { ...email, subject: v } })} scope="campaigns:write" endpoint={AI_ENDPOINT} format="subject" write broadcast variables={mergeNames} context={`Subject line of an outreach email from Jeffi Stores (an ecom platform for store owners in India). ${briefCtx} Email body: ${email.body.slice(0, 400)}`}>
                    <TextInput className="pe-9" value={email.subject} disabled={p.disabled} onChange={e => set({ email: { ...email, subject: e.target.value } })} />
                  </AIEnrichButton>
                </FormField>
              </div>
              {!p.disabled && (
                <FormButton type="button" variant="secondary" icon={Sparkles} pending={busy === 'subjects'} onClick={suggestSubjects}>
                  {t('campaigns.ai.subjects')}
                </FormButton>
              )}
            </div>
            {subjects.length > 0 && (
              <ul className="flex flex-wrap gap-2" aria-label={t('campaigns.ai.subjectsList')}>
                {subjects.map(s => (
                  <li key={s}>
                    <button type="button" onClick={() => (set({ email: { ...email, subject: s } }), setSubjects([]))} className="rounded-full border border-border-default px-3 py-1 text-xs max-md:min-h-control text-foreground hover:border-accent-500">
                      {s}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <FormField label={t('campaigns.step.preheader')} hint={t('campaigns.step.preheaderHint')}>
              <AIEnrichButton fieldLabel={t('campaigns.step.preheader')} value={email.preheader ?? ''} onChange={v => set({ email: { ...email, preheader: v } })} scope="campaigns:write" endpoint={AI_ENDPOINT} format="plain" write broadcast variables={mergeNames} maxLength={110} context={`Preheader: the short preview line shown after the subject in the inbox, for an outreach email from Jeffi Stores (an ecom platform for store owners in India). ${briefCtx} Subject: ${email.subject}`}>
                <TextInput className="pe-9" value={email.preheader ?? ''} disabled={p.disabled} onChange={e => set({ email: { ...email, preheader: e.target.value } })} />
              </AIEnrichButton>
            </FormField>
            <FormField label={t('campaigns.step.body')} hint={t('campaigns.step.bodyHint')}>
              <AIEnrichButton fieldLabel={t('campaigns.step.body')} value={email.body} onChange={v => set({ email: { ...email, body: v } })} scope="campaigns:write" endpoint={AI_ENDPOINT} format="plain" multiline write broadcast variables={mergeNames} context={`Body of an outreach email from Jeffi Stores (an ecom platform for store owners in India), sent to many recipients; merge fields are written {name} and must stay as they are. ${briefCtx} Subject: ${email.subject}`}>
                <TextArea ref={body} rows={10} value={email.body} disabled={p.disabled} onChange={e => set({ email: { ...email, body: e.target.value } })} />
              </AIEnrichButton>
            </FormField>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-foreground-muted">{t('campaigns.step.insert')}</span>
              {mergeNames.map(f => (
                <button key={f} type="button" disabled={p.disabled} onClick={() => insert(f)} className="rounded border border-border-default px-1.5 py-0.5 font-mono text-xs max-md:min-h-control max-md:px-2.5 text-foreground-muted hover:text-foreground">
                  {`{${f}}`}
                </button>
              ))}
              {!p.disabled && (
                <span className="ms-auto">
                  <FormButton type="button" variant="secondary" icon={Sparkles} pending={busy === 'copy'} onClick={writeCopy}>
                    {email.body.trim() ? t('campaigns.ai.improve') : t('campaigns.ai.write')}
                  </FormButton>
                </span>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label={t('campaigns.step.ctaLabel')}>
                <AIEnrichButton fieldLabel={t('campaigns.step.ctaLabel')} value={email.ctaLabel ?? ''} onChange={v => set({ email: { ...email, ctaLabel: v } })} scope="campaigns:write" endpoint={AI_ENDPOINT} format="label" write context={`Call-to-action button text in an outreach email from Jeffi Stores (an ecom platform for store owners in India). ${briefCtx} Subject: ${email.subject}`}>
                  <TextInput className="pe-9" value={email.ctaLabel ?? ''} disabled={p.disabled} onChange={e => set({ email: { ...email, ctaLabel: e.target.value } })} />
                </AIEnrichButton>
              </FormField>
              <FormField label={t('campaigns.step.ctaUrl')} hint={t('campaigns.step.ctaUrlHint')}>
                <TextInput value={email.ctaUrl ?? ''} disabled={p.disabled} placeholder={"https://"} onChange={e => set({ email: { ...email, ctaUrl: e.target.value } })} />
              </FormField>
            </div>
            {email.body.trim() && (
              <div>
                <p className="mb-1 text-xs font-medium text-foreground-muted">{t('campaigns.step.preview')}</p>
                <iframe title={t('campaigns.step.preview')} sandbox="" srcDoc={`<div style="font-family:system-ui,sans-serif;font-size:15px;color:#111827;padding:12px">${preview}</div>`} className="h-72 w-full rounded-lg border border-border-default bg-white" />
              </div>
            )}
          </section>
        )}

        {step.whatsapp && (
          <section className="space-y-2 rounded-lg border border-border-default p-3">
            <h4 className="text-sm font-medium text-foreground">{t('campaigns.channels.whatsapp')}</h4>
            {templateBlock('whatsapp', step.whatsapp)}
          </section>
        )}
        {step.sms && (
          <section className="space-y-2 rounded-lg border border-border-default p-3">
            <h4 className="text-sm font-medium text-foreground">{t('campaigns.channels.sms')}</h4>
            {templateBlock('sms', step.sms)}
          </section>
        )}
      </div>
    </Card>
  )
}

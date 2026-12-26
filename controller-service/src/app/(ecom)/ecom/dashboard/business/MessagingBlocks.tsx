'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import AIEnrichButton, { ECOM_ENRICH_ENDPOINT } from '@/components/admin/AIEnrichButton'
import { useToast } from '@/contexts/ToastContext'
import { MESSAGING_POLICY_VERSION, MESSAGING_PURPOSES, MESSAGING_VOLUMES, websiteProblem } from '@controller/lib/kyb/requirements'
import type { KybView } from '@controller/lib/kyb/view'
import { useStoreZone } from '@controller/components/ecom/StoreRegion'
import { ChoiceChips } from '../../_ui'
import { fieldInput, fieldLabel } from '../../onboard/ui'
import { putKyb } from './api'
import { Block, Field, SaveRow, TextField, described, errCls } from './parts'

// The website and how the business will message people, for a store outside India whose Messaging service asks for
// them (India's page has the same two sections inline).

type Profile = KybView['profile']
type Section = 'website' | 'messaging'
type Usage = { purposes: string[]; volume: string; optIn: string; sample: string; accept: boolean }

const POLICY = ['consent', 'offers', 'honest', 'pause'] as const

const usageFrom = (p: Profile): Usage => {
  const m = p.messagingUse ?? {}
  return { purposes: m.purposes ?? [], volume: m.volume ?? '', optIn: m.optIn ?? '', sample: m.sample ?? '', accept: m.policyVersion === MESSAGING_POLICY_VERSION && !!m.acceptedAt }
}
const usageKey = (u: Usage) => JSON.stringify([[...u.purposes].sort(), u.volume, u.optIn.trim(), u.sample.trim(), u.accept])
const touches = (k: string, keys: string[]) => keys.some(x => k === x || k.startsWith(`${x}.`))

// i18n-keys: controller.ecom.business.purposes.*, controller.ecom.business.volumes.*, controller.ecom.business.messaging.policy.*, controller.ecom.business.apiError.*
export default function MessagingBlocks({ kyb, onKyb, order }: { kyb: KybView; onKyb: (next: KybView) => void; order: number }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const zone = useStoreZone()
  const { showToast } = useToast()
  const p = kyb.profile
  const [website, setWebsite] = useState(p.website ?? '')
  const [usage, setUsage] = useState(() => usageFrom(p))
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState<Section | null>(null)
  const clear = (...keys: string[]) => setErrs(e => Object.fromEntries(Object.entries(e).filter(([k]) => !touches(k, keys))))

  async function save(section: Section, body: Record<string, unknown>, keys: string[], done: string): Promise<KybView | null> {
    setSaving(section)
    const r = await putKyb(body)
    setSaving(null)
    clear(...keys)
    if (!r.ok) {
      setErrs(e => ({ ...e, ...r.fields }))
      if (!Object.keys(r.fields).some(k => touches(k, keys))) showToast(r.fallback ? t(`business.apiError.${r.fallback}`) : r.error, 'error')
      return null
    }
    onKyb(r.kyb)
    showToast(done, 'success')
    return r.kyb
  }

  const websiteDirty = website.trim() !== (p.website ?? '')
  async function saveWebsite() {
    const w = website.trim()
    if (websiteProblem(w)) return setErrs(e => ({ ...e, website: t(w ? 'business.website.invalid' : 'business.website.missing') }))
    const next = await save('website', { website: w }, ['website'], t('business.saved.website'))
    if (next) setWebsite(next.profile.website ?? '')
  }

  const savedUsage = usageFrom(p)
  const usageDirty = usageKey(usage) !== usageKey(savedUsage)
  const setU = <K extends keyof Usage>(k: K, v: Usage[K]) => {
    setUsage(u => ({ ...u, [k]: v }))
    clear(`messagingUse.${k}`, 'messagingUse')
  }
  async function saveUsage() {
    const bad: Record<string, string> = {}
    if (!usage.purposes.length) bad['messagingUse.purposes'] = t('business.errors.purposes')
    if (!usage.volume) bad['messagingUse.volume'] = t('business.errors.volume')
    if (usage.optIn.trim().length < 15) bad['messagingUse.optIn'] = t('business.errors.optIn')
    if (usage.sample.trim().length < 10) bad['messagingUse.sample'] = t('business.errors.sample')
    if (!usage.accept) bad['messagingUse.accept'] = t('business.errors.accept')
    if (Object.keys(bad).length) return setErrs(e => ({ ...e, ...bad }))
    const next = await save('messaging', { messagingUse: { ...usage, optIn: usage.optIn.trim(), sample: usage.sample.trim() } }, ['messagingUse'], t('business.saved.messaging'))
    if (next) setUsage(usageFrom(next.profile))
  }

  return (
    <>
      <Block id="kyb-website" order={order} title={t('business.items.website')} item={kyb.items.website} description={t('business.website.description')}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            id="kyb-website-url"
            label={t('business.website.label')}
            value={website}
            error={errs.website}
            hint={t('business.website.hint')}
            input={{ type: 'url', inputMode: 'url', autoComplete: 'url', placeholder: 'https://yourbusiness.com', maxLength: 255 }}
            onChange={v => {
              setWebsite(v)
              clear('website')
            }}
          />
        </div>
        <SaveRow dirty={websiteDirty} busy={saving === 'website'} onSave={saveWebsite} />
      </Block>

      <Block id="kyb-messaging" order={order + 1} title={t('business.items.messaging_use')} item={kyb.items.messaging_use} description={t('business.messaging.description')}>
        <div className="space-y-5 max-md:space-y-4">
          <div>
            <p className={fieldLabel}>{t('business.messaging.whatSend')}</p>
            <ChoiceChips<string>
              multiple
              ariaLabel={t('business.messaging.whatSend')}
              size="md"
              value={usage.purposes}
              onChange={v => setU('purposes', v)}
              options={MESSAGING_PURPOSES.map(o => ({ value: o.id, label: t(`business.purposes.${o.id}`) }))}
            />
            {errs['messagingUse.purposes'] && <p className={errCls}>{errs['messagingUse.purposes']}</p>}
          </div>
          <div>
            <p className={fieldLabel}>{t('business.messaging.perMonth')}</p>
            <ChoiceChips<string>
              ariaLabel={t('business.messaging.perMonth')}
              size="md"
              value={usage.volume || null}
              onChange={v => setU('volume', v)}
              options={MESSAGING_VOLUMES.map(o => ({ value: o.id, label: t(`business.volumes.${o.id}`) }))}
            />
            {errs['messagingUse.volume'] && <p className={errCls}>{errs['messagingUse.volume']}</p>}
          </div>
          <Field id="kyb-optin" label={t('business.messaging.optInLabel')} error={errs['messagingUse.optIn']} hint={t('business.messaging.optInHint')}>
            {/* Improve only: how customers opt in is the owner's fact to state. */}
            <AIEnrichButton fieldLabel={t('business.messaging.optInLabel')} value={usage.optIn} onChange={v => setU('optIn', v)} scope="mailer:write" endpoint={ECOM_ENRICH_ENDPOINT} format="plain" literal multiline maxLength={1000} context="For the business's message sender registration: how its customers agree to receive its messages. Keep every fact the owner gave; make it clear and specific.">
              <textarea
                id="kyb-optin"
                rows={3}
                maxLength={1000}
                className={`${fieldInput} pe-8`}
                value={usage.optIn}
                onChange={e => setU('optIn', e.target.value)}
                {...described('kyb-optin', errs['messagingUse.optIn'], true)}
              />
            </AIEnrichButton>
          </Field>
          <Field id="kyb-sample" label={t('business.messaging.sampleLabel')} error={errs['messagingUse.sample']} hint={t('business.messaging.sampleHint')}>
            <AIEnrichButton fieldLabel={t('business.messaging.sampleLabel')} value={usage.sample} onChange={v => setU('sample', v)} scope="mailer:write" endpoint={ECOM_ENRICH_ENDPOINT} format="plain" multiline write maxLength={1000} context={`A sample of a message the business will send its customers, for its message sender registration.${usage.purposes.length ? ` Purposes: ${usage.purposes.join(', ')}.` : ''}`}>
              <textarea
                id="kyb-sample"
                rows={3}
                maxLength={1000}
                className={`${fieldInput} pe-8`}
                value={usage.sample}
                placeholder={t('business.messaging.samplePlaceholder')}
                onChange={e => setU('sample', e.target.value)}
                {...described('kyb-sample', errs['messagingUse.sample'], true)}
              />
            </AIEnrichButton>
          </Field>
          <div data-card="" className="rounded-xl bg-surface-secondary p-4">
            <label className="flex items-start gap-3 text-sm text-foreground">
              <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={usage.accept} onChange={e => setU('accept', e.target.checked)} aria-describedby="kyb-policy" />
              <span>
                <span className="font-semibold">{t('business.messaging.accept')}</span>
                {savedUsage.accept && p.messagingUse?.acceptedAt && (
                  <span className="text-foreground-muted">
                    {' '}
                    {t('business.messaging.acceptedOn', { date: formatDate(p.messagingUse.acceptedAt, locale, { day: 'numeric', month: 'short', year: 'numeric' }, zone) })}
                  </span>
                )}
              </span>
            </label>
            <ul id="kyb-policy" className="ms-7 mt-2 list-disc space-y-1 ps-4 text-xs text-foreground-secondary">
              {POLICY.map(line => (
                <li key={line}>{t(`business.messaging.policy.${line}`)}</li>
              ))}
            </ul>
            {errs['messagingUse.accept'] && <p className={`${errCls} ms-7`}>{errs['messagingUse.accept']}</p>}
          </div>
        </div>
        <SaveRow dirty={usageDirty} busy={saving === 'messaging'} onSave={saveUsage} error={errs.messagingUse} />
      </Block>
    </>
  )
}

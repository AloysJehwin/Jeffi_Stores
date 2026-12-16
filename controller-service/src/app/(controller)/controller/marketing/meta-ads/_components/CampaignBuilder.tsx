'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { api } from '@/components/admin/kit/core'
import { FormButton, FormField, FormGrid, MoneyInput, TextArea, TextInput } from '@/components/admin/kit/form'
import { Dialog } from '@/components/admin/kit/dialog'
import DatePicker from '@/components/ui/DatePicker'
import AiMediaButton from '@/components/admin/ai/AiMediaButton'
import AIEnrichButton, { controllerEnrichEndpoint } from '@/components/admin/AIEnrichButton'
import { AI_SIZE_PRESETS } from '@/lib/ai/media-features'
import { CTA_LABELS, CTA_TYPES, TEXT_LIMITS, type CtaType } from '@/lib/meta-ads/creative-spec'
import { MIN_DAILY, type GeoTarget, type MadsCampaignInput, type MadsWizardBootstrap } from '@/lib/meta-ads/campaign-spec'
import { money } from '@/lib/google-ads/format'
import { API } from './ConnectionPanel'
import GeoSearch from './GeoSearch'
import { ECOM_AD_IMAGE_PRESETS, ECOM_AD_IMAGE_PROMPT, ECOM_AI_IMAGE_API } from '@controller/lib/marketing/ai-images'

export interface BuilderBootstrap {
  origin: string
  brand: string
  bootstrap: MadsWizardBootstrap
}

interface Outcome {
  ok: boolean
  summary: string
  problems: string[]
  after?: Record<string, unknown>
  created?: boolean
  validated?: boolean
  error?: string
}

// IST, as in the store wizard: a date picked here starts at midnight and ends at the close of its day.
const at = (date: string, end: boolean) => (date ? `${date}T${end ? '23:59:00' : '00:00:00'}+05:30` : null)

/**
 * New Traffic image-ad campaign for ecom (Engagement boosts a post: Promote on Social posts), inline on the Campaigns tab. Check it first; Create makes it
 * paused (or only validates it in validate mode). Launching is a separate, confirmed step on the campaign.
 */
export default function CampaignBuilder({
  bootstrap,
  writeMode,
  onClose,
  onCreated,
}: {
  bootstrap: BuilderBootstrap
  writeMode: 'live' | 'validate'
  onClose: () => void
  onCreated: (message: string) => void
}) {
  const t = useTranslations('controller.marketing')
  const [name, setName] = useState('')
  const [budget, setBudget] = useState(String(MIN_DAILY))
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [locations, setLocations] = useState<GeoTarget[]>([bootstrap.bootstrap.defaultLocation])
  const [imageUrl, setImageUrl] = useState('')
  const [link, setLink] = useState(bootstrap.origin)
  const [message, setMessage] = useState('')
  const [headline, setHeadline] = useState('')
  const [cta, setCta] = useState<CtaType>('LEARN_MORE')
  const [busy, setBusy] = useState<'preview' | 'create' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [checked, setChecked] = useState(false)

  useEffect(() => setChecked(false), [name, budget, start, end, locations, imageUrl, link, message, headline, cta])

  const spec = (): MadsCampaignInput => ({
    name: name.trim(),
    objective: 'OUTCOME_TRAFFIC',
    goal: null,
    bidStrategy: 'LOWEST_COST_WITHOUT_CAP',
    costCap: null,
    budget: { level: 'campaign', type: 'daily', amount: Number(budget) },
    schedule: { start: at(start, false), end: at(end, true) },
    audience: { locations, ageMin: 18, ageMax: 65, gender: 'all', advantage: true },
    placements: { automatic: true, platforms: [] },
    creative: { kind: 'image', productId: null, imageUrl: imageUrl.trim(), link: link.trim(), message: message.trim(), headline: headline.trim(), description: '', cta },
  })

  const send = async (mode: 'preview' | 'create') => {
    setBusy(mode)
    setError(null)
    const r = await api<Outcome>(`${API}/campaigns`, { method: 'POST', json: { mode, spec: spec() } })
    setBusy(null)
    if (!r.ok) return setError(r.data.error ?? null)
    setOutcome(r.data)
    if (mode === 'preview') return setChecked(r.data.ok)
    if (r.data.ok) onCreated(r.data.validated ? t('metaAds.builder.validatedOnly') : t('metaAds.builder.created'))
  }

  const aiContext = [`Facebook and Instagram traffic ad for ${bootstrap.brand}`, name.trim() && `Campaign: ${name.trim()}`, link.trim() && `Landing page: ${link.trim()}`, headline.trim() && `Headline: ${headline.trim()}`, message.trim() && `Primary text: ${message.trim()}`]
    .filter(Boolean)
    .join('. ')
  const ready = !!name.trim() && Number(budget) >= MIN_DAILY && locations.length > 0 && !!imageUrl.trim() && !!link.trim() && !!message.trim() && !!headline.trim()

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('metaAds.builder.title')}
      description={t('metaAds.builder.hint')}
      size="xl"
      dismissible={false}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>
            {t('metaAds.builder.close')}
          </FormButton>
          <FormButton type="button" variant="secondary" pending={busy === 'preview'} disabled={!ready || !!busy} onClick={() => send('preview')}>
            {t('metaAds.builder.preview')}
          </FormButton>
          <FormButton type="button" pending={busy === 'create'} disabled={!checked || !!busy} onClick={() => send('create')}>
            {t('metaAds.builder.create')}
          </FormButton>
        </>
      }
    >
      <div className="space-y-4">
        <FormGrid>
          <FormField label={t('metaAds.builder.name')} htmlFor="mads-name" required>
            <TextInput id="mads-name" value={name} maxLength={200} onChange={e => setName(e.target.value)} />
          </FormField>
          <FormField label={t('metaAds.builder.objective')} hint={t('metaAds.builder.engagementHint')}>
            <p className="text-sm">{t('metaAds.builder.traffic')} · {t('metaAds.builder.trafficHint')}</p>
          </FormField>
          <FormField label={t('metaAds.builder.budget')} htmlFor="mads-budget" hint={t('metaAds.builder.budgetHint', { min: money(MIN_DAILY, bootstrap.bootstrap.currency) })} required>
            <MoneyInput id="mads-budget" min={MIN_DAILY} value={budget} onChange={e => setBudget(e.target.value)} />
          </FormField>
          <FormField label={t('metaAds.builder.schedule')} hint={t('metaAds.builder.scheduleHint')}>
            <div className="flex flex-wrap items-center gap-2 text-xs text-foreground-muted">
              <DatePicker value={start} max={end || undefined} clearable placeholder={t('metaAds.builder.start')} aria-label={t('metaAds.builder.start')} onChange={setStart} />
              {t('metaAds.range.to')}
              <DatePicker value={end} min={start || undefined} clearable placeholder={t('metaAds.builder.end')} aria-label={t('metaAds.builder.end')} onChange={setEnd} />
            </div>
          </FormField>
          <FormField label={t('metaAds.builder.locations')} span={2}>
            <GeoSearch value={locations} onChange={setLocations} />
          </FormField>
        </FormGrid>

        <FormGrid>
          <FormField label={t('metaAds.builder.imageUrl')} htmlFor="mads-image" hint={t('metaAds.builder.imageHint')} required span={2}>
            <div className="flex items-center gap-2">
              <TextInput id="mads-image" className="min-w-0 flex-1" value={imageUrl} inputMode="url" placeholder="https://" onChange={e => setImageUrl(e.target.value)} />
              <AiMediaButton
                feature="meta_ads_image"
                api={ECOM_AI_IMAGE_API}
                presets={ECOM_AD_IMAGE_PRESETS}
                defaultPrompt={ECOM_AD_IMAGE_PROMPT}
                sizes={[AI_SIZE_PRESETS.square, AI_SIZE_PRESETS.portrait, AI_SIZE_PRESETS.story]}
                onPick={img => setImageUrl(img.url)}
              />
            </div>
            {/^https?:\/\//.test(imageUrl.trim()) && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imageUrl.trim()} alt="" className="mt-2 h-28 w-auto rounded-lg border border-border-default object-cover" />
            )}
          </FormField>
          <FormField label={t('metaAds.builder.link')} htmlFor="mads-link" hint={t('metaAds.builder.linkHint', { origin: bootstrap.origin })} required span={2}>
            <TextInput id="mads-link" value={link} inputMode="url" onChange={e => setLink(e.target.value)} />
          </FormField>
          <FormField label={t('metaAds.builder.message')} htmlFor="mads-message" hint={`${message.length}/${TEXT_LIMITS.message.recommended}`} required span={2}>
            <AIEnrichButton fieldLabel={t('metaAds.builder.message')} value={message} onChange={setMessage} scope="meta_ads_campaigns:write" endpoint={controllerEnrichEndpoint('marketing')} format="ad_text" maxLength={TEXT_LIMITS.message.recommended} context={aiContext} write multiline>
              <TextArea id="mads-message" value={message} maxLength={TEXT_LIMITS.message.max} onChange={e => setMessage(e.target.value)} />
            </AIEnrichButton>
          </FormField>
          <FormField label={t('metaAds.builder.headline')} htmlFor="mads-headline" hint={`${headline.length}/${TEXT_LIMITS.headline}`} required>
            <AIEnrichButton fieldLabel={t('metaAds.builder.headline')} value={headline} onChange={v => setHeadline(v.slice(0, TEXT_LIMITS.headline))} scope="meta_ads_campaigns:write" endpoint={controllerEnrichEndpoint('marketing')} format="ad_headline" maxLength={TEXT_LIMITS.headline} context={aiContext} write>
              <TextInput id="mads-headline" value={headline} maxLength={TEXT_LIMITS.headline} onChange={e => setHeadline(e.target.value)} />
            </AIEnrichButton>
          </FormField>
          <FormField label={t('metaAds.builder.cta')}>
            <AdminSelect sm ariaLabel={t('metaAds.builder.cta')} value={cta} options={CTA_TYPES.map(c => ({ value: c, label: CTA_LABELS[c] }))} onChange={v => setCta(v as CtaType)} />
          </FormField>
        </FormGrid>

        {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
        {outcome && (
          <div className="rounded-lg border border-border-default p-3 space-y-1">
            <p className="text-sm text-foreground">{outcome.summary}</p>
            {outcome.problems?.map(p => (
              <p key={p} role="alert" className="text-xs text-red-600">
                {p}
              </p>
            ))}
            {outcome.ok && <p className="text-xs text-foreground-muted">{t(writeMode === 'live' ? 'metaAds.builder.previewLive' : 'metaAds.builder.previewValidate')}</p>}
          </div>
        )}
      </div>
    </Dialog>
  )
}

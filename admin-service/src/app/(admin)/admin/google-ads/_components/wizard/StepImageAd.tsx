'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import type { WizardBootstrap } from '@/lib/google-ads/manage-data'
import { CALL_TO_ACTIONS, type ImageAdSpec } from '@/lib/google-ads/campaign-spec'
import { COUNTS, LIMITS } from '@/lib/google-ads/limits'
import { postJson, errorText } from '../ManageContext'
import type { Draft } from './draft'
import { AiAssetImage } from './AiAssetImage'
import { YouTubeVideoPicker } from '@/components/admin/google-ads/YouTubeVideoPicker'
import { AiButton, Field, LimitedInput, TextList, inputCls, storeAdAi } from '@/components/admin/google-ads/fields'
import type { EnrichFormat } from '@/lib/ai/enrich-field'

// The Demand Gen multi-asset ad / Display responsive display ad: copy, catalogue images, logo,
// button text, and (Demand Gen) channels and audiences.

type Patch = (p: Partial<Draft>) => void

export interface CampaignOptions {
  currency: string
  demandGenMinimum: number
  demandGenMinimumFromGoogle: boolean
  audiences: { id: string; name: string }[]
  audiencesError: string | null
}

const CHANNELS: { value: ImageAdSpec['channels']; key: string }[] = [
  { value: 'ALL_CHANNELS', key: 'all' },
  { value: 'ALL_OWNED_AND_OPERATED_CHANNELS', key: 'owned' },
  { value: 'YOUTUBE_ONLY', key: 'youtube' },
]

export function ImageAdEditor({
  d,
  set,
  b,
  canAi,
  options,
}: {
  d: Draft
  set: Patch
  b: WizardBootstrap
  canAi: boolean
  options: CampaignOptions | null
}) {
  const t = useTranslations('admin.marketing')
  const a = d.imageAd
  const dg = d.type === 'DEMAND_GEN'
  const video = dg && a.format === 'video'
  const [aiBusy, setAiBusy] = useState(false)
  const [aiNote, setAiNote] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const upd = (p: Partial<Draft['imageAd']>) => set({ imageAd: { ...a, ...p } })
  const maxImages = COUNTS.imageAdImages[1]
  const headCount = dg ? COUNTS.demandGenHeadlines : COUNTS.displayHeadlines
  const descCount = dg ? COUNTS.demandGenDescriptions : COUNTS.displayDescriptions
  const textAi = (f: EnrichFormat) =>
    canAi
      ? storeAdAi(f, [
          dg ? `Google Demand Gen ${video ? 'video' : 'image'} ad (YouTube, Discover, Gmail)` : 'Google Display image ad',
          a.finalUrl && `Landing page: ${a.finalUrl}`,
          b.facts.length > 0 && `Store facts: ${b.facts.join('; ')}`,
        ])
      : undefined

  async function write() {
    setAiBusy(true)
    setAiNote(null)
    const { ok, data } = await postJson('/api/admin/google-ads/manage/ai-copy', { kind: 'pmax', context: { category: null, finalUrl: a.finalUrl, facts: b.facts, brand: null } })
    setAiBusy(false)
    if (!ok) return setAiNote(errorText(data, t('googleAds.wizard.copy.aiFailed')))
    upd({
      headlines: data.headlines?.length ? data.headlines.slice(0, headCount[1]) : a.headlines,
      longHeadline: data.longHeadlines?.[0] ?? a.longHeadline,
      descriptions: data.descriptions?.length ? data.descriptions.slice(0, descCount[1]) : a.descriptions,
    })
  }

  const [aiImages, setAiImages] = useState<WizardBootstrap['images']>([])
  const images = [...aiImages, ...b.images].filter(i => !filter || i.productName.toLowerCase().includes(filter.toLowerCase())).slice(0, 48)
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('googleAds.wizard.imageAd.adGroupName')}>
          {/* The placeholder is the name the server gives the ad group in Google Ads. i18n-ignore */}
          <input className={inputCls} value={a.adGroupName} placeholder={`${d.name || 'Campaign'} ad group`} onChange={e => upd({ adGroupName: e.target.value })} />
        </Field>
        <Field label={t('googleAds.wizard.copy.landingPage')}>
          <input className={inputCls} value={a.finalUrl} onChange={e => upd({ finalUrl: e.target.value })} />
        </Field>
      </div>
      <TextList
        label={t('googleAds.wizard.copy.headline')}
        items={a.headlines}
        onChange={v => upd({ headlines: v })}
        max={LIMITS.headline}
        min={headCount[0]}
        maxItems={headCount[1]}
        action={canAi ? <AiButton busy={aiBusy} onClick={write} /> : undefined}
        ai={textAi('ad_headline')}
      />
      {(!dg || video) && (
        <Field label={t('googleAds.wizard.copy.longHeadline')}>
          <LimitedInput value={a.longHeadline} max={LIMITS.longHeadline} ariaLabel={t('googleAds.wizard.copy.longHeadline')} ai={textAi('ad_headline')} onChange={v => upd({ longHeadline: v })} />
        </Field>
      )}
      <TextList label={t('googleAds.wizard.copy.description')} items={a.descriptions} onChange={v => upd({ descriptions: v })} max={LIMITS.description} min={descCount[0]} maxItems={descCount[1]} ai={textAi('ad_text')} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t('googleAds.wizard.copy.businessName')}>
          <LimitedInput value={a.businessName} max={LIMITS.businessName} onChange={v => upd({ businessName: v })} />
        </Field>
        <AdminSelect
          label={t('googleAds.wizard.imageAd.buttonText')}
          value={a.callToAction}
          options={[{ value: '', label: t('googleAds.wizard.imageAd.automated') }, ...CALL_TO_ACTIONS.map(c => ({ value: c, label: c }))]}
          onChange={v => upd({ callToAction: v })}
        />
      </div>
      {b.store.logoUrl ? (
        <p className="text-xs text-foreground-muted">{t('googleAds.wizard.copy.logoNote')}</p>
      ) : (
        <p className={`text-xs ${dg ? 'text-red-500' : 'text-foreground-muted'}`}>
          {t(dg ? 'googleAds.wizard.imageAd.logoRequired' : 'googleAds.wizard.imageAd.logoMissing')}
        </p>
      )}
      {video ? (
        <YouTubeVideoPicker endpoint="/api/admin/google-ads/youtube-videos" value={a.videos} onChange={v => upd({ videos: v })} />
      ) : (
      <div className="space-y-2">
        <span className="text-xs font-medium text-foreground-secondary">
          {t(dg ? 'googleAds.wizard.imageAd.imagesPortrait' : 'googleAds.wizard.imageAd.images', { count: a.imageIds.length, max: maxImages })}
        </span>
        <input className={inputCls} value={filter} onChange={e => setFilter(e.target.value)} placeholder={t('googleAds.wizard.copy.filterImages')} />
        {canAi && a.imageIds.length < maxImages && (
          <AiAssetImage
            images={[...aiImages, ...b.images]}
            selected={a.imageIds}
            max={maxImages - a.imageIds.length}
            onAdd={added => {
              setAiImages(list => [...added, ...list])
              upd({ imageIds: [...a.imageIds, ...added.map(i => i.id)] })
            }}
          />
        )}
        <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-72 overflow-y-auto">
          {images.map(img => {
            const on = a.imageIds.includes(img.id)
            return (
              <button
                key={img.id}
                type="button"
                aria-pressed={on}
                title={img.productName}
                disabled={!on && a.imageIds.length >= maxImages}
                onClick={() => upd({ imageIds: on ? a.imageIds.filter(x => x !== img.id) : [...a.imageIds, img.id] })}
                className={`relative aspect-square rounded-lg border overflow-hidden bg-white disabled:opacity-40 ${on ? 'border-accent-500 ring-2 ring-accent-500/50' : 'border-border-default'}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={img.url} alt={img.productName} className="w-full h-full object-contain" loading="lazy" />
              </button>
            )
          })}
        </div>
      </div>
      )}
      {dg && (
        <>
          {/* i18n-keys: admin.marketing.googleAds.wizard.imageAd.channels.* */}
          <AdminSelect
            label={t('googleAds.wizard.imageAd.whereShown')}
            value={a.channels}
            options={CHANNELS.filter(c => video || c.value !== 'YOUTUBE_ONLY').map(c => ({ value: c.value, label: t(`googleAds.wizard.imageAd.channels.${c.key}`) }))}
            onChange={v => upd({ channels: v as ImageAdSpec['channels'] })}
          />
          <div className="space-y-1">
            <span className="text-xs font-medium text-foreground-secondary">{t('googleAds.wizard.imageAd.audiences')}</span>
            {!options && <p className="text-xs text-foreground-muted">{t('googleAds.wizard.imageAd.loadingAudiences')}</p>}
            {options?.audiencesError && <p className="text-xs text-amber-600">{t('googleAds.wizard.imageAd.audiencesFailed', { error: options.audiencesError })}</p>}
            {options && !options.audiences.length && !options.audiencesError && (
              <p className="text-xs text-foreground-muted">{t('googleAds.wizard.imageAd.noAudiences')}</p>
            )}
            <div className="grid gap-1 sm:grid-cols-2 max-h-40 overflow-y-auto">
              {(options?.audiences ?? []).map(o => (
                <label key={o.id} className="text-sm flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={a.audiences.includes(o.id)}
                    onChange={e => upd({ audiences: e.target.checked ? [...a.audiences, o.id] : a.audiences.filter(x => x !== o.id) })}
                  />
                  {o.name || o.id}
                </label>
              ))}
            </div>
          </div>
        </>
      )}
      {aiNote && <p className="text-xs text-amber-600">{aiNote}</p>}
    </div>
  )
}

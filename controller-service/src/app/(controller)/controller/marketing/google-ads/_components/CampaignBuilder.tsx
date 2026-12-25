'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { api } from '@/components/admin/kit/core'
import { FormButton } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { AiButton, Chip, Field, LimitedInput, Modal, TextList, inputCls, type AdTextAi } from '@/components/admin/google-ads/fields'
import { controllerEnrichEndpoint } from '@/components/admin/AIEnrichButton'
import type { EnrichFormat } from '@/lib/ai/enrich-field'
import { YouTubeVideoPicker } from '@/components/admin/google-ads/YouTubeVideoPicker'
import AiMediaButton from '@/components/admin/ai/AiMediaButton'
import { AI_SIZE_PRESETS } from '@/lib/ai/media-features'
import { COUNTS, LIMITS } from '@/lib/google-ads/limits'
import { CALL_TO_ACTIONS, MATCH_TYPES, type CampaignSpec, type ImageAdSpec, type KeywordSpec, type MatchType } from '@/lib/google-ads/campaign-spec'
import { money } from '@/lib/google-ads/format'
import type { KeywordIdea } from '@/lib/google-ads/keywords'
import type { EcomAdsPreset } from '@controller/lib/marketing/google-ads/presets'
import { ECOM_AD_IMAGE_PRESETS, ECOM_AD_IMAGE_PROMPT, ECOM_AI_IMAGE_API } from '@controller/lib/marketing/ai-images'
import { API } from './ConnectionPanel'

type Kind = 'SEARCH' | 'PERFORMANCE_MAX' | 'DEMAND_GEN'
type Group = NonNullable<CampaignSpec['adGroups']>[number]
type Assets = NonNullable<CampaignSpec['assetGroup']>
interface Budget {
  dailyBudget: number
  low: number | null
  high: number | null
  reason: string
}

const STRATEGIES: Record<Kind, string[]> = {
  SEARCH: ['MAXIMIZE_CONVERSIONS', 'MANUAL_CPC'],
  PERFORMANCE_MAX: ['MAXIMIZE_CONVERSIONS', 'MAXIMIZE_CONVERSION_VALUE'],
  DEMAND_GEN: ['MAXIMIZE_CONVERSIONS', 'MAXIMIZE_CLICKS'],
}
const CHANNELS: ImageAdSpec['channels'][] = ['YOUTUBE_ONLY', 'ALL_OWNED_AND_OPERATED_CHANNELS', 'ALL_CHANNELS']

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v))
const keyOf = (k: KeywordSpec) => `${k.matchType}:${k.text.toLowerCase()}`

/** Keyword chips with an add field and its match type. */
function KeywordField({ label, items, onChange, action }: { label: string; items: KeywordSpec[]; onChange: (k: KeywordSpec[]) => void; action?: React.ReactNode }) {
  const t = useTranslations('controller.marketing')
  const [text, setText] = useState('')
  const [match, setMatch] = useState<MatchType>('PHRASE')
  const add = () => {
    const v = text.trim()
    if (!v) return
    const next = { text: v, matchType: match }
    if (!items.some(k => keyOf(k) === keyOf(next))) onChange([...items, next])
    setText('')
  }
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-foreground-secondary">
          {label} ({items.length})
        </span>
        {action}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {items.map(k => (
          <Chip key={keyOf(k)} label={`${k.text} · ${t(`googleAds.builder.matchTypes.${k.matchType}`)}`} onRemove={() => onChange(items.filter(x => keyOf(x) !== keyOf(k)))} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          className={`${inputCls} min-w-0 flex-1`}
          value={text}
          aria-label={label}
          placeholder={t('googleAds.builder.keywordPlaceholder')}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add()
            }
          }}
        />
        <AdminSelect
          sm
          className="w-28"
          ariaLabel={label}
          value={match}
          options={MATCH_TYPES.map(m => ({ value: m, label: t(`googleAds.builder.matchTypes.${m}`) }))}
          onChange={v => setMatch(v as MatchType)}
        />
        <FormButton type="button" variant="secondary" onClick={add} disabled={!text.trim()}>
          {t('googleAds.builder.addKeyword')}
        </FormButton>
      </div>
    </div>
  )
}

/**
 * New Search, Performance Max or YouTube video (Demand Gen) campaign for ecom, inline on the Campaigns tab. Starts from a preset; every field can be
 * changed, with AI for copy, keywords, search themes and the budget. Google checks it before it is created, paused.
 */
export default function CampaignBuilder({ presets, initial, onClose, onCreated }: { presets: EcomAdsPreset[]; initial?: { presetId: string; videos?: string[] }; onClose: () => void; onCreated: (message: string) => void }) {
  const t = useTranslations('controller.marketing')
  const start = presets.find(p => p.id === initial?.presetId) ?? presets[0]
  const [presetId, setPresetId] = useState(start?.id ?? '')
  const [spec, setSpec] = useState<CampaignSpec>(() => {
    const c = clone(start.spec)
    if (c.imageAd && initial?.videos?.length) c.imageAd.videos = initial.videos.slice(0, COUNTS.videoAdVideos[1])
    return c
  })
  const [imageUrls, setImageUrls] = useState<string[]>([''])
  const [logoUrl, setLogoUrl] = useState('')
  const [ideas, setIdeas] = useState<KeywordIdea[] | null>(null)
  const [budget, setBudget] = useState<Budget | null>(null)
  const [audiences, setAudiences] = useState<{ name: string; description: string }[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [problems, setProblems] = useState<string[]>([])
  const [checked, setChecked] = useState<string | null>(null)

  const kind = spec.type as Kind
  const group: Group | null = spec.adGroups?.[0] ?? null
  const assets: Assets | null = spec.assetGroup ?? null
  const video: ImageAdSpec | null = spec.imageAd ?? null
  const finalUrl = kind === 'SEARCH' ? group?.ad.finalUrl ?? '' : kind === 'DEMAND_GEN' ? video?.finalUrl ?? '' : assets?.finalUrl ?? ''

  useEffect(() => setChecked(null), [spec, imageUrls, logoUrl])

  const pick = (id: string) => {
    const p = presets.find(x => x.id === id)
    if (!p) return
    setPresetId(id)
    setSpec(clone(p.spec))
    setIdeas(null)
    setBudget(null)
    setAudiences([])
    setProblems([])
    setError(null)
  }
  const ofKind = (k: Kind) => presets.filter(p => p.spec.type === k)
  const imageRoom = 10 - imageUrls.filter(u => u.trim()).length
  const addImage = (url: string) =>
    setImageUrls(list => {
      const filled = [...list.filter(u => u.trim()), url].slice(0, 10)
      return filled.length < 10 ? [...filled, ''] : filled
    })
  const setGroup = (fn: (g: Group) => Group) => setSpec(s => ({ ...s, adGroups: (s.adGroups ?? []).map((g, i) => (i === 0 ? fn(clone(g)) : g)) }))
  const setVideo = (fn: (a: ImageAdSpec) => ImageAdSpec) => setSpec(s => (s.imageAd ? { ...s, imageAd: fn(clone(s.imageAd)) } : s))
  const setAssets = (fn: (a: Assets) => Assets) => setSpec(s => (s.assetGroup ? { ...s, assetGroup: fn(clone(s.assetGroup)) } : s))

  const ai = async <T,>(key: string, json: Record<string, unknown>): Promise<T | null> => {
    setBusy(key)
    setError(null)
    const r = await api<T>(`${API}/ai`, { method: 'POST', json })
    setBusy(null)
    if (!r.ok) {
      setError(r.data.error ?? null)
      return null
    }
    return r.data
  }
  const keywordTexts = useMemo(() => (group?.keywords ?? []).map(k => k.text), [group])
  const theme = `${spec.name}. ${finalUrl}`
  // The sparkle on each ad text: written for this campaign through the controller's enrich route.
  const adAi = (format: EnrichFormat): AdTextAi => ({
    scope: 'google_ads_campaigns:write',
    endpoint: controllerEnrichEndpoint('marketing'),
    format,
    context: [`Google Ads campaign: ${spec.name}`, finalUrl && `Landing page: ${finalUrl}`, keywordTexts.length ? `Keywords: ${keywordTexts.slice(0, 15).join(', ')}` : ''].filter(Boolean).join('. '),
  })

  const copySearch = async () => {
    const r = await ai<{ headlines: string[]; descriptions: string[] }>('copy', { task: 'copy', kind: 'rsa', context: { keywords: keywordTexts.slice(0, 20), finalUrl, notes: spec.name } })
    if (r) setGroup(g => ({ ...g, ad: { ...g.ad, headlines: r.headlines, descriptions: r.descriptions } }))
  }
  const copyPmax = async () => {
    const r = await ai<{ headlines: string[]; longHeadlines: string[]; descriptions: string[] }>('copy', {
      task: 'copy',
      kind: 'pmax',
      context: { keywords: (assets?.searchThemes ?? []).slice(0, 20), finalUrl, notes: spec.name },
    })
    if (r) setAssets(a => ({ ...a, headlines: r.headlines, longHeadlines: r.longHeadlines, descriptions: r.descriptions }))
  }
  const copyVideo = async () => {
    const r = await ai<{ headlines: string[]; longHeadlines: string[]; descriptions: string[] }>('copy', { task: 'copy', kind: 'pmax', context: { keywords: [], finalUrl, notes: spec.name } })
    if (r) setVideo(a => ({ ...a, headlines: r.headlines.slice(0, 5), longHeadline: r.longHeadlines[0] ?? a.longHeadline, descriptions: r.descriptions.slice(0, 5) }))
  }
  const copyCallouts = async () => {
    const r = await ai<{ callouts: string[] }>('callouts', { task: 'copy', kind: 'callouts', context: { finalUrl, notes: spec.name } })
    if (r) setSpec(s => ({ ...s, extensions: { ...(s.extensions ?? { sitelinks: [], callouts: [], snippets: [], promotions: [], prices: [] }), callouts: r.callouts } }))
  }
  const copySitelinks = async () => {
    const links = (spec.extensions?.sitelinks ?? []).map(l => ({ name: l.linkText, url: l.finalUrl }))
    const r = await ai<{ sitelinks: { linkText: string; description1: string; description2: string }[] }>('sitelinks', { task: 'copy', kind: 'sitelinks', context: { finalUrl, notes: spec.name, links } })
    if (!r) return
    setSpec(s => {
      const ext = s.extensions ?? { sitelinks: [], callouts: [], snippets: [], promotions: [], prices: [] }
      const sitelinks = r.sitelinks.map((x, i) => ({ ...x, finalUrl: ext.sitelinks[i]?.finalUrl ?? finalUrl })).filter(x => x.finalUrl)
      return { ...s, extensions: { ...ext, sitelinks } }
    })
  }
  const suggestKeywords = async () => {
    const r = await ai<{ keywords: KeywordSpec[]; negatives: KeywordSpec[] }>('keywords', { task: 'keywords', theme, existing: keywordTexts })
    if (!r) return
    setGroup(g => {
      const seen = new Set(g.keywords.map(keyOf))
      const negSeen = new Set((g.negatives ?? []).map(keyOf))
      return {
        ...g,
        keywords: [...g.keywords, ...r.keywords.filter(k => !seen.has(keyOf(k)))].slice(0, 200),
        negatives: [...(g.negatives ?? []), ...r.negatives.filter(k => !negSeen.has(keyOf(k)))].slice(0, 200),
      }
    })
  }
  const suggestThemes = async () => {
    const r = await ai<{ searchThemes: string[]; audiences: { name: string; description: string }[] }>('themes', { task: 'themes', theme })
    if (!r) return
    setAssets(a => ({ ...a, searchThemes: [...new Set([...(a.searchThemes ?? []), ...r.searchThemes])].slice(0, 25) }))
    setAudiences(r.audiences)
  }
  const suggestBudget = async () => {
    const r = await ai<Budget>('budget', {
      task: 'budget',
      type: kind,
      goal: spec.name,
      keywords: (ideas ?? []).slice(0, 30).map(i => ({ text: i.text, avgMonthlySearches: i.avgMonthlySearches, highCpc: i.highBid })),
    })
    if (r) setBudget(r)
  }
  const loadIdeas = async () => {
    setBusy('ideas')
    setError(null)
    const seeds = kind === 'SEARCH' ? keywordTexts.slice(0, 10) : (assets?.searchThemes ?? []).slice(0, 10)
    const r = await api<{ ideas: KeywordIdea[] }>(`${API}/keyword-ideas`, { method: 'POST', json: { seeds, url: finalUrl || null } })
    setBusy(null)
    if (r.ok) setIdeas(r.data.ideas)
    else setError(r.data.error ?? null)
  }

  const submit = async (mode: 'preview' | 'create') => {
    setBusy(mode)
    setError(null)
    setProblems([])
    const r = await api<{ kind: string; operations?: Record<string, number>; problems?: { message: string }[] }>(`${API}/campaigns`, {
      method: 'POST',
      json: { spec, mode, imageUrls: imageUrls.map(u => u.trim()).filter(Boolean), logoUrl: logoUrl.trim() || null },
    })
    setBusy(null)
    if (!r.ok) {
      setError(r.data.error ?? null)
      setProblems((r.data.problems ?? []).map(p => p.message))
      return
    }
    if (r.data.kind === 'preview') {
      const total = Object.values(r.data.operations ?? {}).reduce((a, b) => a + b, 0)
      setChecked(t('googleAds.builder.checked', { count: total }))
    } else onCreated(r.data.kind === 'created' ? t('googleAds.builder.created') : t('googleAds.builder.validated'))
  }

  const ext = spec.extensions ?? { sitelinks: [], callouts: [], snippets: [], promotions: [], prices: [] }
  const setSitelink = (i: number, patch: Partial<(typeof ext.sitelinks)[number]>) =>
    setSpec(s => ({ ...s, extensions: { ...ext, sitelinks: ext.sitelinks.map((l, j) => (j === i ? { ...l, ...patch } : l)) } }))

  return (
    <Modal
      title={t('googleAds.builder.title')}
      onClose={onClose}
      wide
      footer={
        <>
          <FormButton type="button" variant="secondary" pending={busy === 'preview'} disabled={!!busy} onClick={() => submit('preview')}>
            {t('googleAds.builder.check')}
          </FormButton>
          <FormButton type="button" pending={busy === 'create'} disabled={!!busy} onClick={() => submit('create')}>
            {t('googleAds.builder.create')}
          </FormButton>
        </>
      }
    >
      <p className="text-xs text-foreground-muted">{t('googleAds.builder.pausedNote')}</p>

      <div className="flex flex-wrap items-end gap-3">
        <SegmentedControl<Kind>
          ariaLabel={t('googleAds.builder.presets')}
          value={kind}
          onChange={k => pick(ofKind(k)[0]?.id ?? presetId)}
          options={(['SEARCH', 'PERFORMANCE_MAX', 'DEMAND_GEN'] as Kind[]).filter(k => ofKind(k).length).map(k => ({ value: k, label: t(`googleAds.builder.type.${k}`) }))}
        />
        <Field label={t('googleAds.builder.presets')} className="min-w-64 flex-1">
          <AdminSelect sm value={presetId} options={ofKind(kind).map(p => ({ value: p.id, label: p.label }))} onChange={pick} />
        </Field>
      </div>
      {presets.find(p => p.id === presetId)?.blurb && <p className="text-xs text-foreground-muted -mt-3">{presets.find(p => p.id === presetId)?.blurb}</p>}

      <div className="grid gap-3 md:grid-cols-3">
        <Field label={t('googleAds.builder.name')}>
          <input className={inputCls} value={spec.name} onChange={e => setSpec(s => ({ ...s, name: e.target.value }))} />
        </Field>
        <Field label={t('googleAds.builder.dailyBudget')} hint={<AiButton busy={busy === 'budget'} onClick={suggestBudget} label={t('googleAds.builder.aiBudget')} />}>
          <input className={inputCls} inputMode="decimal" value={String(spec.dailyBudget)} onChange={e => setSpec(s => ({ ...s, dailyBudget: Number(e.target.value) || 0 }))} />
        </Field>
        <Field label={t('googleAds.builder.bidding')}>
          <AdminSelect
            sm
            value={spec.bidding.strategy}
            options={STRATEGIES[kind].map(v => ({ value: v, label: t(`googleAds.builder.strategies.${v}`) }))}
            onChange={v => setSpec(s => ({ ...s, bidding: { ...s.bidding, strategy: v as CampaignSpec['bidding']['strategy'] } }))}
          />
        </Field>
      </div>
      {budget && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-surface-secondary px-3 py-2 text-xs text-foreground-secondary">
          <span>{t('googleAds.builder.budgetSuggestion', { budget: money(budget.dailyBudget), low: money(budget.low), high: money(budget.high), reason: budget.reason })}</span>
          <button type="button" className="text-accent-700 hover:underline" onClick={() => setSpec(s => ({ ...s, dailyBudget: budget.dailyBudget }))}>
            {t('googleAds.builder.apply')}
          </button>
        </div>
      )}
      {spec.bidding.strategy === 'MAXIMIZE_CONVERSIONS' && (
        <Field label={t('googleAds.builder.targetCpa')} className="md:w-1/3">
          <input
            className={inputCls}
            inputMode="decimal"
            value={spec.bidding.targetCpa == null ? '' : String(spec.bidding.targetCpa)}
            onChange={e => setSpec(s => ({ ...s, bidding: { ...s.bidding, targetCpa: e.target.value ? Number(e.target.value) || null : null } }))}
          />
        </Field>
      )}
      {spec.bidding.strategy === 'MANUAL_CPC' && group && (
        <Field label={t('googleAds.builder.cpc')} className="md:w-1/3">
          <input className={inputCls} inputMode="decimal" value={group.cpcBid == null ? '' : String(group.cpcBid)} onChange={e => setGroup(g => ({ ...g, cpcBid: e.target.value ? Number(e.target.value) || null : null }))} />
        </Field>
      )}
      <p className="text-xs text-foreground-muted">
        {t('googleAds.builder.locations')}: {spec.locations.map(l => l.name).join(', ')}
      </p>

      {kind === 'SEARCH' && group && (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            <Field label={t('googleAds.builder.adGroup')}>
              <input className={inputCls} value={group.name} onChange={e => setGroup(g => ({ ...g, name: e.target.value }))} />
            </Field>
            <Field label={t('googleAds.builder.finalUrl')} className="md:col-span-2">
              <input className={inputCls} value={group.ad.finalUrl} onChange={e => setGroup(g => ({ ...g, ad: { ...g.ad, finalUrl: e.target.value } }))} />
            </Field>
            <Field label={t('googleAds.builder.path1')}>
              <LimitedInput value={group.ad.path1 ?? ''} max={LIMITS.path} onChange={v => setGroup(g => ({ ...g, ad: { ...g.ad, path1: v } }))} />
            </Field>
            <Field label={t('googleAds.builder.path2')}>
              <LimitedInput value={group.ad.path2 ?? ''} max={LIMITS.path} onChange={v => setGroup(g => ({ ...g, ad: { ...g.ad, path2: v } }))} />
            </Field>
          </div>
          <KeywordField
            label={t('googleAds.builder.keywords')}
            items={group.keywords}
            onChange={k => setGroup(g => ({ ...g, keywords: k }))}
            action={<AiButton busy={busy === 'keywords'} onClick={suggestKeywords} label={t('googleAds.builder.aiKeywords')} />}
          />
          <KeywordField label={t('googleAds.builder.negatives')} items={group.negatives ?? []} onChange={k => setGroup(g => ({ ...g, negatives: k }))} />
          <TextList
            label={t('googleAds.builder.headlines')}
            ai={adAi('ad_headline')}
            items={group.ad.headlines}
            onChange={v => setGroup(g => ({ ...g, ad: { ...g.ad, headlines: v } }))}
            max={LIMITS.headline}
            min={COUNTS.rsaHeadlines[0]}
            maxItems={COUNTS.rsaHeadlines[1]}
            action={<AiButton busy={busy === 'copy'} onClick={copySearch} />}
          />
          <TextList
            label={t('googleAds.builder.descriptions')}
            ai={adAi('ad_text')}
            items={group.ad.descriptions}
            onChange={v => setGroup(g => ({ ...g, ad: { ...g.ad, descriptions: v } }))}
            max={LIMITS.description}
            min={COUNTS.rsaDescriptions[0]}
            maxItems={COUNTS.rsaDescriptions[1]}
          />
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground-secondary">{t('googleAds.builder.sitelinks')}</span>
              <AiButton busy={busy === 'sitelinks'} onClick={copySitelinks} />
            </div>
            {ext.sitelinks.map((l, i) => (
              <div key={i} className="grid gap-2 rounded-lg border border-border-default p-2 md:grid-cols-2">
                <LimitedInput ariaLabel={t('googleAds.builder.sitelinkText')} ai={adAi('ad_headline')} value={l.linkText} max={LIMITS.sitelinkText} onChange={v => setSitelink(i, { linkText: v })} />
                <input className={inputCls} aria-label={t('googleAds.builder.sitelinkUrl')} value={l.finalUrl} onChange={e => setSitelink(i, { finalUrl: e.target.value })} />
                <LimitedInput ariaLabel={t('googleAds.builder.sitelinkDesc1')} ai={adAi('ad_text')} value={l.description1 ?? ''} max={LIMITS.sitelinkDescription} onChange={v => setSitelink(i, { description1: v })} />
                <LimitedInput ariaLabel={t('googleAds.builder.sitelinkDesc2')} ai={adAi('ad_text')} value={l.description2 ?? ''} max={LIMITS.sitelinkDescription} onChange={v => setSitelink(i, { description2: v })} />
              </div>
            ))}
          </div>
          <TextList
            label={t('googleAds.builder.callouts')}
            ai={adAi('ad_headline')}
            items={ext.callouts}
            onChange={v => setSpec(s => ({ ...s, extensions: { ...ext, callouts: v } }))}
            max={LIMITS.callout}
            maxItems={COUNTS.callouts[1]}
            action={<AiButton busy={busy === 'callouts'} onClick={copyCallouts} />}
          />
        </div>
      )}

      {kind === 'PERFORMANCE_MAX' && assets && (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            <Field label={t('googleAds.builder.assetGroup')}>
              <input className={inputCls} value={assets.name} onChange={e => setAssets(a => ({ ...a, name: e.target.value }))} />
            </Field>
            <Field label={t('googleAds.builder.finalUrl')}>
              <input className={inputCls} value={assets.finalUrl} onChange={e => setAssets(a => ({ ...a, finalUrl: e.target.value }))} />
            </Field>
            <Field label={t('googleAds.builder.businessName')}>
              <LimitedInput value={assets.businessName} max={LIMITS.businessName} onChange={v => setAssets(a => ({ ...a, businessName: v }))} />
            </Field>
          </div>
          <TextList
            label={t('googleAds.builder.headlines')}
            ai={adAi('ad_headline')}
            items={assets.headlines}
            onChange={v => setAssets(a => ({ ...a, headlines: v }))}
            max={LIMITS.headline}
            min={COUNTS.pmaxHeadlines[0]}
            maxItems={COUNTS.pmaxHeadlines[1]}
            action={<AiButton busy={busy === 'copy'} onClick={copyPmax} />}
          />
          <TextList
            label={t('googleAds.builder.longHeadlines')}
            ai={adAi('ad_headline')}
            items={assets.longHeadlines}
            onChange={v => setAssets(a => ({ ...a, longHeadlines: v }))}
            max={LIMITS.longHeadline}
            min={COUNTS.pmaxLongHeadlines[0]}
            maxItems={COUNTS.pmaxLongHeadlines[1]}
          />
          <TextList
            label={t('googleAds.builder.descriptions')}
            ai={adAi('ad_text')}
            items={assets.descriptions}
            onChange={v => setAssets(a => ({ ...a, descriptions: v }))}
            max={LIMITS.description}
            min={COUNTS.pmaxDescriptions[0]}
            maxItems={COUNTS.pmaxDescriptions[1]}
          />
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground-secondary">{t('googleAds.builder.imageUrls')}</span>
              {imageRoom > 0 && (
                <AiMediaButton
                  feature="ads_image"
                  compact
                  api={ECOM_AI_IMAGE_API}
                  presets={ECOM_AD_IMAGE_PRESETS}
                  defaultPrompt={ECOM_AD_IMAGE_PROMPT}
                  sizes={[AI_SIZE_PRESETS.landscape, AI_SIZE_PRESETS.square, AI_SIZE_PRESETS.portrait]}
                  max={imageRoom}
                  onPickMany={imgs => imgs.forEach(i => addImage(i.url))}
                />
              )}
            </div>
            <p className="text-xs text-foreground-muted">{t('googleAds.builder.imageUrlsHint')}</p>
            {imageUrls.map((u, i) => (
              <input
                key={i}
                className={inputCls}
                aria-label={t('googleAds.builder.imageUrls')}
                placeholder={t('googleAds.builder.imagePlaceholder')}
                value={u}
                onChange={e => {
                  const next = imageUrls.map((x, j) => (j === i ? e.target.value : x))
                  setImageUrls(i === next.length - 1 && e.target.value && next.length < 10 ? [...next, ''] : next)
                }}
              />
            ))}
          </div>
          <Field label={t('googleAds.builder.logoUrl')} className="md:w-1/2">
            <input className={inputCls} placeholder={t('googleAds.builder.imagePlaceholder')} value={logoUrl} onChange={e => setLogoUrl(e.target.value)} />
          </Field>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground-secondary">
                {t('googleAds.builder.searchThemes')} ({assets.searchThemes?.length ?? 0})
              </span>
              <AiButton busy={busy === 'themes'} onClick={suggestThemes} label={t('googleAds.builder.aiThemes')} />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(assets.searchThemes ?? []).map(s => (
                <Chip key={s} label={s} onRemove={() => setAssets(a => ({ ...a, searchThemes: (a.searchThemes ?? []).filter(x => x !== s) }))} />
              ))}
            </div>
            {audiences.length > 0 && (
              <div className="space-y-1 rounded-lg bg-surface-secondary px-3 py-2">
                <p className="text-xs font-medium text-foreground-secondary">{t('googleAds.builder.audiences')}</p>
                <ul className="space-y-1">
                  {audiences.map(a => (
                    <li key={a.name} className="text-xs text-foreground-secondary">
                      <span className="font-medium text-foreground">{a.name}</span>: {a.description}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {kind === 'DEMAND_GEN' && video && (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            <Field label={t('googleAds.builder.adGroup')}>
              <input className={inputCls} value={video.adGroupName} onChange={e => setVideo(a => ({ ...a, adGroupName: e.target.value }))} />
            </Field>
            <Field label={t('googleAds.builder.finalUrl')}>
              <input className={inputCls} value={video.finalUrl} onChange={e => setVideo(a => ({ ...a, finalUrl: e.target.value }))} />
            </Field>
            <Field label={t('googleAds.builder.businessName')}>
              <LimitedInput value={video.businessName} max={LIMITS.businessName} onChange={v => setVideo(a => ({ ...a, businessName: v }))} />
            </Field>
          </div>
          <YouTubeVideoPicker endpoint={`${API}/youtube-videos`} value={video.videos} onChange={ids => setVideo(a => ({ ...a, videos: ids }))} />
          <TextList
            label={t('googleAds.builder.headlines')}
            ai={adAi('ad_headline')}
            items={video.headlines}
            onChange={v => setVideo(a => ({ ...a, headlines: v }))}
            max={LIMITS.headline}
            min={COUNTS.demandGenHeadlines[0]}
            maxItems={COUNTS.demandGenHeadlines[1]}
            action={<AiButton busy={busy === 'copy'} onClick={copyVideo} />}
          />
          <Field label={t('googleAds.builder.longHeadline')}>
            <LimitedInput ariaLabel={t('googleAds.builder.longHeadline')} ai={adAi('ad_headline')} value={video.longHeadline} max={LIMITS.longHeadline} onChange={v => setVideo(a => ({ ...a, longHeadline: v }))} />
          </Field>
          <TextList
            label={t('googleAds.builder.descriptions')}
            ai={adAi('ad_text')}
            items={video.descriptions}
            onChange={v => setVideo(a => ({ ...a, descriptions: v }))}
            max={LIMITS.description}
            min={COUNTS.demandGenDescriptions[0]}
            maxItems={COUNTS.demandGenDescriptions[1]}
          />
          <div className="grid gap-3 md:grid-cols-3">
            <Field label={t('googleAds.builder.buttonText')}>
              <AdminSelect
                sm
                value={video.callToAction ?? ''}
                options={[{ value: '', label: t('googleAds.builder.buttonAuto') }, ...CALL_TO_ACTIONS.map(c => ({ value: c, label: c }))]}
                onChange={v => setVideo(a => ({ ...a, callToAction: v ? (v as (typeof CALL_TO_ACTIONS)[number]) : null }))}
              />
            </Field>
            <Field label={t('googleAds.builder.whereShown')}>
              <AdminSelect sm value={video.channels} options={CHANNELS.map(c => ({ value: c, label: t(`googleAds.builder.channels.${c}`) }))} onChange={v => setVideo(a => ({ ...a, channels: v as ImageAdSpec['channels'] }))} />
            </Field>
            <Field label={t('googleAds.builder.logoUrl')} hint={t('googleAds.builder.logoRequiredHint')}>
              <input className={inputCls} placeholder={t('googleAds.builder.imagePlaceholder')} value={logoUrl} onChange={e => setLogoUrl(e.target.value)} />
            </Field>
          </div>
        </div>
      )}

      {kind !== 'DEMAND_GEN' && (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-foreground-secondary">{t('googleAds.builder.ideas')}</span>
          <FormButton type="button" variant="secondary" pending={busy === 'ideas'} onClick={loadIdeas}>
            {t('googleAds.builder.ideasButton')}
          </FormButton>
        </div>
        {ideas && !ideas.length && <p className="text-xs text-foreground-muted">{t('googleAds.builder.ideasEmpty')}</p>}
        {ideas && ideas.length > 0 && (
          <div className="max-h-64 overflow-y-auto rounded-lg border border-border-default">
            <table className="w-full text-xs">
              <thead className="bg-surface-secondary text-foreground-secondary">
                <tr>
                  <th className="px-2 py-1 text-start font-medium">{t('googleAds.builder.ideasCols.keyword')}</th>
                  <th className="px-2 py-1 text-end font-medium">{t('googleAds.builder.ideasCols.searches')}</th>
                  <th className="px-2 py-1 text-start font-medium">{t('googleAds.builder.ideasCols.competition')}</th>
                  <th className="px-2 py-1 text-end font-medium">{t('googleAds.builder.ideasCols.bid')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {ideas.map(i => (
                  <tr key={i.text} className="border-t border-border-default">
                    <td className="px-2 py-1">{i.text}</td>
                    <td className="px-2 py-1 text-end">{i.avgMonthlySearches ?? '-'}</td>
                    <td className="px-2 py-1">{i.competition ?? '-'}</td>
                    <td className="px-2 py-1 text-end">{i.lowBid == null && i.highBid == null ? '-' : `${money(i.lowBid, 'INR', 2)} – ${money(i.highBid, 'INR', 2)}`}</td>
                    <td className="px-2 py-1 text-end">
                      <button
                        type="button"
                        className="text-accent-700 hover:underline"
                        onClick={() =>
                          kind === 'SEARCH'
                            ? setGroup(g => (g.keywords.some(k => k.text.toLowerCase() === i.text.toLowerCase()) ? g : { ...g, keywords: [...g.keywords, { text: i.text, matchType: 'PHRASE' }] }))
                            : setAssets(a => ({ ...a, searchThemes: [...new Set([...(a.searchThemes ?? []), i.text.slice(0, 80)])].slice(0, 25) }))
                        }
                      >
                        {t('googleAds.builder.add')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      )}

      {(error || problems.length > 0) && (
        <div role="alert" className="space-y-1 rounded-lg border border-red-500/40 bg-red-500/5 px-3 py-2 text-xs text-red-700">
          {problems.length > 0 ? (
            <>
              <p className="font-medium">{t('googleAds.builder.problems')}</p>
              <ul className="list-disc ps-4">
                {problems.map(p => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </>
          ) : (
            <p>{error}</p>
          )}
        </div>
      )}
      {checked && <p className="text-xs text-green-700">{checked}</p>}
    </Modal>
  )
}

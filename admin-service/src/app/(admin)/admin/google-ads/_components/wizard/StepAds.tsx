'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { CheckCircle2, Link2, Loader2, Plus, Trash2 } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import type { WizardBootstrap } from '@/lib/google-ads/manage-data'
import { COUNTS, LIMITS, adTextLength } from '@/lib/google-ads/limits'
import { MATCH_TYPES, filled, type ListingDimension, type MatchType } from '@/lib/google-ads/campaign-spec'
import { postJson, errorText } from '../ManageContext'
import { newAdGroup, parseKeywordLines, type Draft, type DraftAdGroup } from './draft'
import { AiAssetImage } from './AiAssetImage'
import { AiButton, Chip, Field, LimitedInput, TextList, btnGhost, inputCls, storeAdAi } from '@/components/admin/google-ads/fields'
import type { EnrichFormat } from '@/lib/ai/enrich-field'

type Patch = (p: Partial<Draft>) => void

interface Idea {
  text: string
  avgMonthlySearches: number | null
  competition: string | null
  lowBid: number | null
  highBid: number | null
}

// i18n-keys: admin.marketing.googleAds.wizard.ads.match.*
const matchLabel = (t: ReturnType<typeof useTranslations>, m: MatchType) => t(`googleAds.wizard.ads.match.${m.toLowerCase()}`)

function KeywordPicker({
  g,
  update,
  b,
  d,
}: {
  g: DraftAdGroup
  update: (p: Partial<DraftAdGroup>) => void
  b: WizardBootstrap
  d: Draft
}) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const [match, setMatch] = useState<MatchType>('PHRASE')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [ideas, setIdeas] = useState<{ seeds: string[]; ideas: Idea[]; ideasError: string | null } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const addKeywords = (list: { text: string; matchType: MatchType }[]) => {
    const seen = new Set(g.keywords.map(k => `${k.text}|${k.matchType}`))
    update({ keywords: [...g.keywords, ...list.filter(k => k.text && !seen.has(`${k.text}|${k.matchType}`))] })
  }

  async function suggest() {
    setBusy(true)
    setError(null)
    const { ok, data } = await postJson('/api/admin/google-ads/manage/keyword-ideas', {
      categoryId: g.categoryId || null,
      url: g.finalUrl || null,
      language: d.languages[0],
      locations: d.locations.slice(0, 10).map(l => l.id),
    })
    setBusy(false)
    if (!ok) return setError(errorText(data, t('googleAds.wizard.ads.suggestFailed')))
    setIdeas(data)
  }

  // i18n-keys: admin.marketing.googleAds.wizard.ads.competition.*
  const competition = (level: string | null) => {
    if (level == null) return '-'
    const key = `googleAds.wizard.ads.competition.${level.toLowerCase()}`
    return t.has(key) ? t(key) : level.toLowerCase()
  }

  return (
    <div className="space-y-2">
      <span className="text-xs font-medium text-foreground-secondary">{t('googleAds.wizard.ads.keywords', { count: g.keywords.length })}</span>
      <div className="flex flex-wrap gap-1.5">
        {g.keywords.map((k, i) => (
          <Chip key={`${k.text}${k.matchType}`} label={`${k.text} · ${matchLabel(t, k.matchType)}`} onRemove={() => update({ keywords: g.keywords.filter((_, j) => j !== i) })} />
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex-1 min-w-[12rem]">
          <textarea className={`${inputCls} h-20`} value={text} onChange={e => setText(e.target.value)} placeholder={t('googleAds.wizard.ads.keywordsPlaceholder')} aria-label={t('googleAds.wizard.ads.keywordsAria')} />
        </div>
        <AdminSelect sm value={match} options={MATCH_TYPES.map(m => ({ value: m, label: matchLabel(t, m) }))} onChange={v => setMatch(v as MatchType)} />
        <button
          type="button"
          className={btnGhost}
          onClick={() => {
            addKeywords(parseKeywordLines(text, match))
            setText('')
          }}
        >
          {tc('actions.add')}
        </button>
        <button type="button" className={btnGhost} disabled={busy} onClick={suggest}>
          {busy && <Loader2 className="w-4 h-4 animate-spin" />} {t('googleAds.wizard.ads.suggest')}
        </button>
      </div>
      {error && <p className="[overflow-wrap:anywhere] text-xs text-red-500">{error}</p>}
      {ideas && (
        <div className="rounded-lg border border-border-default p-3 space-y-2 max-h-64 overflow-y-auto">
          <p className="text-xs text-foreground-muted">
            {t(ideas.ideas.length ? 'googleAds.wizard.ads.ideasFromBoth' : 'googleAds.wizard.ads.ideasFromCatalogue', { match: match.toLowerCase() })}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {ideas.seeds.map(s => (
              <button key={`s${s}`} type="button" className="control-xs rounded-full border border-border-default hover:bg-surface-secondary" onClick={() => addKeywords([{ text: s, matchType: match }])}>
                + {s}
              </button>
            ))}
          </div>
          {ideas.ideas.length > 0 && (
            <table className="table-stack w-full text-xs">
              <thead>
                <tr className="text-foreground-muted text-start">
                  <th className="py-1">{t('googleAds.wizard.ads.columns.idea')}</th>
                  <th className="py-1 text-end">{t('googleAds.wizard.ads.columns.searches')}</th>
                  <th className="py-1">{t('googleAds.wizard.ads.columns.competition')}</th>
                  <th className="py-1 text-end">{t('googleAds.wizard.ads.columns.topBid')}</th>
                </tr>
              </thead>
              <tbody>
                {ideas.ideas.slice(0, 40).map(i => (
                  <tr key={i.text} className="border-t border-border-default/60">
                    <td className="py-1">
                      <button type="button" className="text-accent-600 hover:underline" onClick={() => addKeywords([{ text: i.text, matchType: match }])}>
                        + {i.text}
                      </button>
                    </td>
                    <td data-label={t('googleAds.wizard.ads.columns.searches')} className="py-1 text-end tabular-nums">{i.avgMonthlySearches != null ? formatNumber(i.avgMonthlySearches) : '-'}</td>
                    <td data-label={t('googleAds.wizard.ads.columns.competition')} className="py-1">{competition(i.competition)}</td>
                    <td data-label={t('googleAds.wizard.ads.columns.topBid')} className="py-1 text-end tabular-nums">
                      {i.lowBid != null && i.highBid != null ? `₹${i.lowBid.toFixed(0)} - ₹${i.highBid.toFixed(0)}` : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {ideas.ideasError && <p className="text-xs text-amber-600">{t('googleAds.wizard.ads.ideasUnavailable', { error: ideas.ideasError })}</p>}
        </div>
      )}
    </div>
  )
}

function AdGroupCard({
  g,
  i,
  d,
  set,
  b,
  canAi,
}: {
  g: DraftAdGroup
  i: number
  d: Draft
  set: Patch
  b: WizardBootstrap
  canAi: boolean
}) {
  const t = useTranslations('admin.marketing')
  const [aiBusy, setAiBusy] = useState(false)
  const [aiNote, setAiNote] = useState<string | null>(null)
  const update = (p: Partial<DraftAdGroup>) => set({ adGroups: d.adGroups.map(x => (x.key === g.key ? { ...x, ...p } : x)) })
  const category = b.categories.find(c => c.id === g.categoryId)
  const textAi = (f: EnrichFormat) =>
    canAi
      ? storeAdAi(f, [
          `Google search ad for ${category?.name ?? 'the whole store'}`,
          g.finalUrl && `Landing page: ${g.finalUrl}`,
          g.keywords.length > 0 && `Keywords: ${g.keywords.slice(0, 15).map(k => k.text).join(', ')}`,
          b.facts.length > 0 && `Store facts: ${b.facts.join('; ')}`,
        ])
      : undefined

  async function writeAd() {
    setAiBusy(true)
    setAiNote(null)
    const { ok, data } = await postJson('/api/admin/google-ads/manage/ai-copy', {
      kind: 'rsa',
      context: { category: category?.name ?? g.name, keywords: g.keywords.map(k => k.text).slice(0, 15), finalUrl: g.finalUrl, facts: b.facts },
    })
    setAiBusy(false)
    if (!ok) return setAiNote(errorText(data, t('googleAds.wizard.ads.aiAdFailed')))
    update({
      headlines: data.headlines?.length ? data.headlines : g.headlines,
      descriptions: data.descriptions?.length ? data.descriptions : g.descriptions,
    })
    if (data.dropped) setAiNote(t('googleAds.wizard.copy.aiDropped', { count: data.dropped }))
  }

  return (
    <div className="rounded-xl border border-border-default p-4 space-y-3">
      <div className="flex items-start gap-3">
        <div className="grid min-w-0 flex-1 grid-cols-1 items-end gap-3 sm:grid-cols-2">
          <Field label={t('googleAds.wizard.ads.adGroupName')}>
            <input className={inputCls} value={g.name} onChange={e => update({ name: e.target.value })} placeholder={t('googleAds.wizard.ads.adGroupPlaceholder')} />
          </Field>
          <AdminSelect
            label={t('googleAds.wizard.ads.category')}
            value={g.categoryId}
            placeholder={t('googleAds.wizard.ads.wholeStore')}
            options={[{ value: '', label: t('googleAds.wizard.ads.wholeStore') }, ...b.categories.map(c => ({ value: c.id, label: `${c.name} (${c.products})` }))]}
            onChange={v => {
              const c = b.categories.find(x => x.id === v)
              update({ categoryId: v, finalUrl: c ? `${b.store.baseUrl}/categories/${c.slug}` : b.store.baseUrl, name: g.name || c?.name || '' })
            }}
          />
        </div>
        {d.adGroups.length > 1 && (
          <button type="button" aria-label={t('googleAds.wizard.ads.removeAdGroupAria', { number: i + 1 })} className="mt-[1.875rem] shrink-0 p-1.5 text-foreground-muted hover:text-red-500" onClick={() => set({ adGroups: d.adGroups.filter(x => x.key !== g.key) })}>
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('googleAds.wizard.copy.landingPage')}>
          <input className={inputCls} value={g.finalUrl} onChange={e => update({ finalUrl: e.target.value })} />
        </Field>
        {d.strategy === 'MANUAL_CPC' && (
          <Field label={t('googleAds.wizard.ads.maxCpc')} hint={t('googleAds.wizard.ads.maxCpcHint')}>
            <input className={inputCls} inputMode="decimal" value={g.cpcBid} onChange={e => update({ cpcBid: e.target.value })} />
          </Field>
        )}
      </div>
      <KeywordPicker g={g} update={update} b={b} d={d} />
      <Field label={t('googleAds.wizard.ads.adGroupNegatives')}>
        <textarea className={`${inputCls} h-16`} value={g.negatives} onChange={e => update({ negatives: e.target.value })} />
      </Field>
      <TextList
        label={t('googleAds.wizard.copy.headline')}
        items={g.headlines}
        onChange={v => update({ headlines: v })}
        max={LIMITS.headline}
        min={COUNTS.rsaHeadlines[0]}
        maxItems={COUNTS.rsaHeadlines[1]}
        action={canAi ? <AiButton busy={aiBusy} onClick={writeAd} /> : undefined}
        ai={textAi('ad_headline')}
      />
      <TextList label={t('googleAds.wizard.copy.description')} items={g.descriptions} onChange={v => update({ descriptions: v })} max={LIMITS.description} min={COUNTS.rsaDescriptions[0]} maxItems={COUNTS.rsaDescriptions[1]} ai={textAi('ad_text')} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t('googleAds.wizard.ads.displayPath', { number: 1 })}>
          <LimitedInput value={g.path1} max={LIMITS.path} onChange={v => update({ path1: v })} />
        </Field>
        <Field label={t('googleAds.wizard.ads.displayPath', { number: 2 })}>
          <LimitedInput value={g.path2} max={LIMITS.path} onChange={v => update({ path2: v })} />
        </Field>
      </div>
      {aiNote && <p className="text-xs text-amber-600">{aiNote}</p>}
    </div>
  )
}

export function SearchAds({ d, set, b, canAi }: { d: Draft; set: Patch; b: WizardBootstrap; canAi: boolean }) {
  const t = useTranslations('admin.marketing')
  return (
    <div className="space-y-4">
      {d.adGroups.map((g, i) => (
        <AdGroupCard key={g.key} g={g} i={i} d={d} set={set} b={b} canAi={canAi} />
      ))}
      <button type="button" className={btnGhost} onClick={() => set({ adGroups: [...d.adGroups, newAdGroup(b.store.baseUrl)] })}>
        <Plus className="w-4 h-4" /> {t('googleAds.wizard.ads.addAdGroup')}
      </button>
      <Field label={t('googleAds.wizard.ads.campaignNegatives')} hint={t('googleAds.wizard.ads.campaignNegativesHint')}>
        <textarea className={`${inputCls} h-20`} value={d.campaignNegatives} onChange={e => set({ campaignNegatives: e.target.value })} />
      </Field>
    </div>
  )
}

// ── Shopping / Performance Max products ─────────────────────────────────────

export interface LinkState {
  merchantId: string | null
  linked: boolean
  pending: { merchantId: string; status: string }[]
}

export function MerchantLink({ onState }: { onState: (s: LinkState | null) => void }) {
  const t = useTranslations('admin.marketing')
  const [state, setState] = useState<LinkState | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  async function load() {
    const r = await fetch('/api/admin/google-ads/manage/merchant-link', { credentials: 'include' })
    const data = await r.json().catch(() => ({}))
    if (!r.ok) {
      setMessage({ ok: false, text: data.error || t('googleAds.wizard.merchant.readFailed') })
      onState(null)
      return
    }
    setState(data)
    onState(data)
  }
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function link() {
    setBusy(true)
    setMessage(null)
    const { ok, data } = await postJson('/api/admin/google-ads/manage/merchant-link', {})
    setBusy(false)
    setMessage({ ok, text: ok ? data.message : errorText(data, t('googleAds.wizard.merchant.linkFailed')) })
    if (ok && data.link) {
      setState(data.link)
      onState(data.link)
    }
  }

  return (
    <div className="rounded-lg border border-border-default p-3 text-sm space-y-2">
      {!state && !message && (
        <p className="text-foreground-muted flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> {t('googleAds.wizard.merchant.checking')}
        </p>
      )}
      {state && !state.merchantId && <p className="text-amber-700 dark:text-amber-400">{t('googleAds.wizard.merchant.connectFirst')}</p>}
      {state?.merchantId && state.linked && (
        <p className="flex items-center gap-2 text-green-700 dark:text-green-400">
          <CheckCircle2 className="w-4 h-4" /> {t('googleAds.wizard.merchant.linked', { id: state.merchantId })}
        </p>
      )}
      {state?.merchantId && !state.linked && (
        <div className="flex flex-wrap items-center gap-3">
          <span>
            {t(state.pending.some(p => p.merchantId === state.merchantId) ? 'googleAds.wizard.merchant.notLinkedPending' : 'googleAds.wizard.merchant.notLinked', {
              id: state.merchantId,
            })}
          </span>
          <button type="button" className={btnGhost} disabled={busy} onClick={link}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />} {t('googleAds.wizard.merchant.link')}
          </button>
        </div>
      )}
      {message && <p className={`[overflow-wrap:anywhere] text-xs ${message.ok ? 'text-green-700 dark:text-green-400' : 'text-red-500'}`}>{message.text}</p>}
    </div>
  )
}

const DIMENSIONS: ListingDimension[] = ['ALL', 'CATEGORY', 'BRAND', 'MARGIN', 'VELOCITY', 'STOCK']

export function ProductGroups({ d, set, b }: { d: Draft; set: Patch; b: WizardBootstrap }) {
  const t = useTranslations('admin.marketing')
  const options: { value: string; label: string }[] =
    d.listingDimension === 'CATEGORY'
      ? b.categories.filter(c => c.products > 0).map(c => ({ value: c.id, label: `${c.name} (${c.products})` }))
      : d.listingDimension === 'BRAND'
        ? b.brands.map(x => ({ value: x.name, label: `${x.name} (${x.products})` }))
        : d.listingDimension === 'MARGIN'
          ? Object.entries(b.labels.margin).map(([k, v]) => ({ value: k, label: `${k} (${v})` }))
          : d.listingDimension === 'VELOCITY'
            ? Object.entries(b.labels.velocity).map(([k, v]) => ({ value: k, label: `${k} (${v})` }))
            : d.listingDimension === 'STOCK'
              ? Object.entries(b.labels.stock).map(([k, v]) => ({ value: k, label: `${k} (${v})` }))
              : []
  return (
    <div className="space-y-2">
      <AdminSelect
        label={t('googleAds.wizard.products.label')}
        value={d.listingDimension}
        // i18n-keys: admin.marketing.googleAds.wizard.products.dimensions.*
        options={DIMENSIONS.map(v => ({ value: v, label: t(`googleAds.wizard.products.dimensions.${v.toLowerCase()}`) }))}
        onChange={v => set({ listingDimension: v as ListingDimension, listingValues: [] })}
      />
      {d.listingDimension !== 'ALL' && (
        <>
          <p className="text-xs text-foreground-muted">
            {t('googleAds.wizard.products.onlyTicked')}
            {d.listingDimension === 'MARGIN' || d.listingDimension === 'VELOCITY' || d.listingDimension === 'STOCK'
              ? ` ${t('googleAds.wizard.products.labelsNote')}`
              : ''}
          </p>
          <div className="grid gap-1 sm:grid-cols-2 max-h-56 overflow-y-auto rounded-lg border border-border-default p-2">
            {options.map(o => (
              <label key={o.value} className="text-sm flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={d.listingValues.includes(o.value)}
                  onChange={e => set({ listingValues: e.target.checked ? [...d.listingValues, o.value] : d.listingValues.filter(x => x !== o.value) })}
                />
                {o.label}
              </label>
            ))}
            {!options.length && <span className="text-xs text-foreground-muted">{t('googleAds.wizard.products.nothing')}</span>}
          </div>
        </>
      )}
    </div>
  )
}

export function AssetGroupEditor({ d, set, b, canAi }: { d: Draft; set: Patch; b: WizardBootstrap; canAi: boolean }) {
  const t = useTranslations('admin.marketing')
  const a = d.assetGroup
  const [aiBusy, setAiBusy] = useState(false)
  const [aiNote, setAiNote] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const upd = (p: Partial<Draft['assetGroup']>) => set({ assetGroup: { ...a, ...p } })
  const textAi = (f: EnrichFormat) =>
    canAi
      ? storeAdAi(f, [
          'Google Performance Max ad (Search, YouTube, Display, Gmail, Discover, Maps)',
          d.listingDimension === 'CATEGORY' && d.listingValues.length > 0 && `Categories: ${b.categories.filter(c => d.listingValues.includes(c.id)).map(c => c.name).join(', ')}`,
          d.listingDimension === 'BRAND' && d.listingValues.length > 0 && `Brands: ${d.listingValues.slice(0, 3).join(', ')}`,
          a.finalUrl && `Landing page: ${a.finalUrl}`,
          b.facts.length > 0 && `Store facts: ${b.facts.join('; ')}`,
        ])
      : undefined

  async function write() {
    setAiBusy(true)
    setAiNote(null)
    const cats = b.categories.filter(c => d.listingDimension === 'CATEGORY' && d.listingValues.includes(c.id)).map(c => c.name)
    const { ok, data } = await postJson('/api/admin/google-ads/manage/ai-copy', {
      kind: 'pmax',
      context: { category: cats.join(', ') || null, finalUrl: a.finalUrl, facts: b.facts, brand: d.listingDimension === 'BRAND' ? d.listingValues.slice(0, 3).join(', ') : null },
    })
    setAiBusy(false)
    if (!ok) return setAiNote(errorText(data, t('googleAds.wizard.copy.aiFailed')))
    upd({
      headlines: data.headlines?.length ? data.headlines : a.headlines,
      longHeadlines: data.longHeadlines?.length ? data.longHeadlines : a.longHeadlines,
      descriptions: data.descriptions?.length ? data.descriptions : a.descriptions,
    })
    if (data.dropped) setAiNote(t('googleAds.wizard.copy.aiDropped', { count: data.dropped }))
  }

  const [aiImages, setAiImages] = useState<WizardBootstrap['images']>([])
  const images = [...aiImages, ...b.images].filter(i => !filter || i.productName.toLowerCase().includes(filter.toLowerCase())).slice(0, 48)
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('googleAds.wizard.assetGroup.name')}>
          <input className={inputCls} value={a.name} onChange={e => upd({ name: e.target.value })} />
        </Field>
        <Field label={t('googleAds.wizard.assetGroup.finalUrl')}>
          <input className={inputCls} value={a.finalUrl} onChange={e => upd({ finalUrl: e.target.value })} />
        </Field>
      </div>
      <div className="space-y-1">
        <label className="text-sm flex items-center gap-2">
          <input type="radio" name="pmax-mode" checked={a.feedOnly} onChange={() => upd({ feedOnly: true })} />
          {t('googleAds.wizard.assetGroup.feedOnly')}
        </label>
        <label className="text-sm flex items-center gap-2">
          <input type="radio" name="pmax-mode" checked={!a.feedOnly} onChange={() => upd({ feedOnly: false })} />
          {t('googleAds.wizard.assetGroup.ownAssets')}
        </label>
      </div>
      {!a.feedOnly && (
        <>
          <TextList
            label={t('googleAds.wizard.copy.headline')}
            items={a.headlines}
            onChange={v => upd({ headlines: v })}
            max={LIMITS.headline}
            min={COUNTS.pmaxHeadlines[0]}
            maxItems={COUNTS.pmaxHeadlines[1]}
            action={canAi ? <AiButton busy={aiBusy} onClick={write} /> : undefined}
            ai={textAi('ad_headline')}
          />
          <TextList label={t('googleAds.wizard.copy.longHeadline')} items={a.longHeadlines} onChange={v => upd({ longHeadlines: v })} max={LIMITS.longHeadline} min={COUNTS.pmaxLongHeadlines[0]} maxItems={COUNTS.pmaxLongHeadlines[1]} ai={textAi('ad_headline')} />
          <TextList label={t('googleAds.wizard.copy.description')} items={a.descriptions} onChange={v => upd({ descriptions: v })} max={LIMITS.description} min={COUNTS.pmaxDescriptions[0]} maxItems={COUNTS.pmaxDescriptions[1]} ai={textAi('ad_text')} />
          {filled(a.descriptions).length > 0 && !filled(a.descriptions).some(x => adTextLength(x) <= LIMITS.shortDescription) && (
            <p className="text-xs text-red-500">{t('googleAds.wizard.assetGroup.shortDescription', { max: LIMITS.shortDescription })}</p>
          )}
          <Field label={t('googleAds.wizard.copy.businessName')}>
            <LimitedInput value={a.businessName} max={LIMITS.businessName} onChange={v => upd({ businessName: v })} />
          </Field>
          {b.store.logoUrl ? (
            <p className="text-xs text-foreground-muted">{t('googleAds.wizard.copy.logoNote')}</p>
          ) : (
            <p className="text-xs text-red-500">{t('googleAds.wizard.assetGroup.needsLogo')}</p>
          )}
          <div className="space-y-2">
            <span className="text-xs font-medium text-foreground-secondary">
              {t('googleAds.wizard.assetGroup.images', { count: a.imageIds.length })}
            </span>
            <input className={inputCls} value={filter} onChange={e => setFilter(e.target.value)} placeholder={t('googleAds.wizard.copy.filterImages')} />
        {canAi && a.imageIds.length < 5 && (
          <AiAssetImage
            images={[...aiImages, ...b.images]}
            selected={a.imageIds}
            max={5 - a.imageIds.length}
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
                    disabled={!on && a.imageIds.length >= 5}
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
          {aiNote && <p className="text-xs text-amber-600">{aiNote}</p>}
        </>
      )}
    </div>
  )
}

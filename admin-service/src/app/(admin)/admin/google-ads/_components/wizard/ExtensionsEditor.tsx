'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { Loader2 } from 'lucide-react'
import { LIMITS } from '@/lib/google-ads/limits'
import type { ExtensionsSpec, PriceSpec, PromotionSpec, SitelinkSpec, SnippetSpec } from '@/lib/google-ads/campaign-spec'
import { postJson, errorText } from '../ManageContext'
import { AiButton, LimitedInput, inputCls, storeAdAi } from '@/components/admin/google-ads/fields'

// Suggested campaign assets from the store's data, each one edited and ticked by the admin before
// it is added. Used by the wizard and by "Add assets" on an existing campaign.

type On<T> = T & { on: boolean }

export interface ExtDraft {
  sitelinks: On<SitelinkSpec>[]
  callouts: On<{ text: string }>[]
  promotions: On<PromotionSpec & { source?: string }>[]
  prices: On<PriceSpec>[]
  snippets: On<SnippetSpec>[]
  notes: string[]
}

export const emptyExtDraft = (): ExtDraft => ({ sitelinks: [], callouts: [], promotions: [], prices: [], snippets: [], notes: [] })

export function toExtensions(d: ExtDraft): ExtensionsSpec {
  const strip = <T extends { on: boolean }>(list: T[]) => list.filter(x => x.on).map(({ on: _on, ...rest }) => rest)
  return {
    sitelinks: strip(d.sitelinks).map(s => ({ ...s, description1: s.description1 || '', description2: s.description2 || '' })),
    callouts: strip(d.callouts).map(c => c.text.trim()).filter(Boolean),
    promotions: strip(d.promotions).map(({ source: _s, ...p }) => p),
    prices: strip(d.prices),
    snippets: strip(d.snippets),
  }
}

/** Suggestions from the store's data as an editable draft (sitelinks, callouts and snippets ticked). */
export async function fetchExtDraft(failed = 'Could not load suggestions'): Promise<ExtDraft> {
  const r = await fetch('/api/admin/google-ads/manage/assets', { credentials: 'include' })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error || failed)
  return {
    sitelinks: (d.sitelinks ?? []).map((s: SitelinkSpec) => ({ ...s, on: true })),
    callouts: (d.callouts ?? []).map((t: string) => ({ text: t, on: true })),
    promotions: (d.promotions ?? []).map((p: PromotionSpec) => ({ ...p, on: false })),
    prices: (d.prices ?? []).map((p: PriceSpec) => ({ ...p, on: false })),
    snippets: (d.snippets ?? []).map((x: SnippetSpec) => ({ ...x, on: true })),
    notes: d.notes ?? [],
  }
}

export function useAssetSuggestions(): { draft: ExtDraft | null; setDraft: (d: ExtDraft) => void; error: string | null } {
  const t = useTranslations('admin.marketing')
  const [draft, setDraft] = useState<ExtDraft | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    fetchExtDraft(t('googleAds.wizard.extensions.loadFailed'))
      .then(x => live && setDraft(x))
      .catch(e => live && setError(e.message))
    return () => {
      live = false
    }
  }, [t])
  return { draft, setDraft, error }
}

const money = (n: number | null | undefined) => (n == null ? '' : `₹${formatNumber(n)}`)

function Group({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  const t = useTranslations('admin.marketing')
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold text-foreground">
        {title} <span className="text-foreground-muted font-normal">{t('googleAds.wizard.extensions.selected', { count })}</span>
      </h3>
      {children}
    </div>
  )
}

export default function ExtensionsEditor({
  draft,
  onChange,
  canAi,
  facts = [],
}: {
  draft: ExtDraft
  onChange: (d: ExtDraft) => void
  canAi: boolean
  facts?: string[]
}) {
  const t = useTranslations('admin.marketing')
  const [aiBusy, setAiBusy] = useState<'sitelinks' | 'callouts' | null>(null)
  const [aiError, setAiError] = useState<string | null>(null)
  const set = <K extends keyof ExtDraft>(k: K, v: ExtDraft[K]) => onChange({ ...draft, [k]: v })
  const factsLine = facts.length > 0 && `Store facts: ${facts.join('; ')}`
  const extAi = (what: string, format: 'ad_headline' | 'ad_text' = 'ad_headline') => (canAi ? storeAdAi(format, [`A Google Ads ${what}`, factsLine]) : undefined)

  async function ai(kind: 'sitelinks' | 'callouts') {
    setAiBusy(kind)
    setAiError(null)
    const context =
      kind === 'sitelinks'
        ? { links: draft.sitelinks.map(s => ({ name: s.linkText, url: s.finalUrl })), facts }
        : { facts }
    const { ok, data } = await postJson('/api/admin/google-ads/manage/ai-copy', { kind, context })
    setAiBusy(null)
    if (!ok) return setAiError(errorText(data, t('googleAds.wizard.copy.aiFailed')))
    if (kind === 'sitelinks') {
      set(
        'sitelinks',
        draft.sitelinks.map((s, i) => {
          const g = data.sitelinks?.[i]
          return g ? { ...s, description1: g.description1 || s.description1, description2: g.description2 || s.description2 } : s
        })
      )
    } else {
      const existing = new Set(draft.callouts.map(c => c.text.toLowerCase()))
      const added = (data.callouts ?? []).filter((c: string) => !existing.has(c.toLowerCase())).map((c: string) => ({ text: c, on: true }))
      set('callouts', [...draft.callouts, ...added].slice(0, 20))
    }
  }

  return (
    <div className="space-y-5 max-md:space-y-4">
      {draft.notes.length > 0 && (
        <ul className="text-xs text-foreground-muted list-disc ps-4 space-y-0.5">
          {draft.notes.map(n => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}

      <Group title={t('googleAds.wizard.extensions.sitelinks')} count={draft.sitelinks.filter(s => s.on).length}>
        {canAi && draft.sitelinks.length > 0 && <AiButton busy={aiBusy === 'sitelinks'} onClick={() => ai('sitelinks')} label={t('googleAds.wizard.extensions.aiDescriptions')} />}
        {draft.sitelinks.map((s, i) => {
          const upd = (patch: Partial<SitelinkSpec>) => set('sitelinks', draft.sitelinks.map((x, j) => (j === i ? { ...x, ...patch } : x)))
          return (
            <div key={i} className="rounded-lg border border-border-default p-3 space-y-2">
              <label className="flex items-center gap-2 text-xs text-foreground-muted [overflow-wrap:anywhere]">
                <input type="checkbox" checked={s.on} onChange={e => set('sitelinks', draft.sitelinks.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} />
                {s.finalUrl}
              </label>
              <LimitedInput value={s.linkText} max={LIMITS.sitelinkText} ariaLabel={t('googleAds.wizard.extensions.sitelinkTextAria', { number: i + 1 })} ai={extAi(`sitelink to ${s.finalUrl}`)} onChange={v => upd({ linkText: v })} />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <LimitedInput value={s.description1 ?? ''} max={LIMITS.sitelinkDescription} placeholder={t('googleAds.wizard.extensions.descriptionLine1')} ariaLabel={t('googleAds.wizard.extensions.descriptionLine1')} ai={extAi(`sitelink description for "${s.linkText}" (${s.finalUrl})`, 'ad_text')} onChange={v => upd({ description1: v })} />
                <LimitedInput value={s.description2 ?? ''} max={LIMITS.sitelinkDescription} placeholder={t('googleAds.wizard.extensions.descriptionLine2')} ariaLabel={t('googleAds.wizard.extensions.descriptionLine2')} ai={extAi(`second sitelink description for "${s.linkText}" (${s.finalUrl}), different from: ${s.description1 ?? ''}`, 'ad_text')} onChange={v => upd({ description2: v })} />
              </div>
            </div>
          )
        })}
        {!draft.sitelinks.length && <p className="text-xs text-foreground-muted">{t('googleAds.wizard.extensions.noCategories')}</p>}
      </Group>

      <Group title={t('googleAds.wizard.extensions.callouts')} count={draft.callouts.filter(c => c.on).length}>
        {canAi && <AiButton busy={aiBusy === 'callouts'} onClick={() => ai('callouts')} label={t('googleAds.wizard.extensions.aiMore')} />}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {draft.callouts.map((c, i) => (
            <div key={i} className="flex items-center gap-2">
              <input type="checkbox" aria-label={t('googleAds.wizard.extensions.useCalloutAria', { number: i + 1 })} checked={c.on} onChange={e => set('callouts', draft.callouts.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} />
              <div className="flex-1 min-w-0">
                <LimitedInput value={c.text} max={LIMITS.callout} ariaLabel={t('googleAds.wizard.extensions.calloutAria', { number: i + 1 })} ai={extAi('callout (a short selling point such as free delivery or easy returns)')} onChange={v => set('callouts', draft.callouts.map((x, j) => (j === i ? { ...x, text: v } : x)))} />
              </div>
            </div>
          ))}
        </div>
      </Group>

      <Group title={t('googleAds.wizard.extensions.promotions')} count={draft.promotions.filter(p => p.on).length}>
        {draft.promotions.map((p, i) => {
          const upd = (patch: Partial<PromotionSpec>) => set('promotions', draft.promotions.map((x, j) => (j === i ? { ...x, ...patch } : x)))
          const offer = p.code ? (p.endDate ? 'codeUntil' : 'code') : p.endDate ? 'until' : 'plain'
          return (
            <div key={i} className="rounded-lg border border-border-default p-3 space-y-2">
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={p.on} onChange={e => set('promotions', draft.promotions.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} />
                <span>
                  {/* i18n-keys: admin.marketing.googleAds.wizard.extensions.offer.* */}
                  {t(`googleAds.wizard.extensions.offer.${offer}`, {
                    discount: p.percentOff ? `${p.percentOff}%` : money(p.amountOff),
                    code: p.code ?? '',
                    date: p.endDate ?? '',
                  })}
                </span>
                <span className="text-foreground-muted">{p.source}</span>
              </label>
              <LimitedInput value={p.target} max={LIMITS.promotionTarget} ariaLabel={t('googleAds.wizard.extensions.promotionAria', { number: i + 1 })} ai={extAi('promotion: what the offer applies to')} placeholder={t('googleAds.wizard.extensions.promotionPlaceholder')} onChange={v => upd({ target: v })} />
            </div>
          )
        })}
        {!draft.promotions.length && <p className="text-xs text-foreground-muted">{t('googleAds.wizard.extensions.noPromotions')}</p>}
      </Group>

      <Group title={t('googleAds.wizard.extensions.prices')} count={draft.prices.filter(p => p.on).length}>
        {draft.prices.map((p, i) => (
          <div key={i} className="rounded-lg border border-border-default p-3 space-y-2">
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={p.on} onChange={e => set('prices', draft.prices.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} />
              {t('googleAds.wizard.extensions.items', { count: p.offerings.length })}
            </label>
            {p.offerings.map((o, k) => {
              const updO = (patch: Partial<PriceSpec['offerings'][number]>) =>
                set('prices', draft.prices.map((x, j) => (j === i ? { ...x, offerings: x.offerings.map((y, m) => (m === k ? { ...y, ...patch } : y)) } : x)))
              return (
                <div key={k} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_7rem]">
                  <LimitedInput value={o.header} max={LIMITS.priceHeader} ariaLabel={t('googleAds.wizard.extensions.priceHeaderAria', { number: k + 1 })} ai={extAi('price asset item header (the product or service being priced)')} onChange={v => updO({ header: v })} />
                  <LimitedInput value={o.description} max={LIMITS.priceDescription} ariaLabel={t('googleAds.wizard.extensions.priceDescriptionAria', { number: k + 1 })} ai={extAi(`price asset item description for "${o.header}"`, 'ad_text')} onChange={v => updO({ description: v })} />
                  <input className={inputCls} aria-label={t('googleAds.wizard.extensions.priceAria', { number: k + 1 })} value={String(o.price)} onChange={e => updO({ price: Number(e.target.value) || 0 })} />
                </div>
              )
            })}
          </div>
        ))}
        {!draft.prices.length && <p className="text-xs text-foreground-muted">{t('googleAds.wizard.extensions.noPrices')}</p>}
      </Group>

      <Group title={t('googleAds.wizard.extensions.snippets')} count={draft.snippets.filter(s => s.on).length}>
        {draft.snippets.map((s, i) => (
          <label key={i} className="flex items-start gap-2 text-xs">
            <input type="checkbox" checked={s.on} onChange={e => set('snippets', draft.snippets.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} />
            <span>
              <b>{s.header}:</b> {s.values.join(', ')}
            </span>
          </label>
        ))}
        {!draft.snippets.length && <p className="text-xs text-foreground-muted">{t('googleAds.wizard.extensions.noSnippets')}</p>}
      </Group>

      {aiError && <p className="[overflow-wrap:anywhere] text-xs text-red-500">{aiError}</p>}
    </div>
  )
}

export function SuggestionsLoading({ error }: { error: string | null }) {
  const t = useTranslations('admin.marketing')
  return error ? (
    <p className="[overflow-wrap:anywhere] text-sm text-red-500">{error}</p>
  ) : (
    <p className="text-sm text-foreground-muted flex items-center gap-2">
      <Loader2 className="w-4 h-4 animate-spin" /> {t('googleAds.wizard.extensions.building')}
    </p>
  )
}

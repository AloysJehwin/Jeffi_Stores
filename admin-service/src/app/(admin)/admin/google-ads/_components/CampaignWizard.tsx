'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useActionToast } from '@/components/admin/kit/toast'
import { AlertTriangle, ChevronLeft, ChevronRight, Loader2, Megaphone } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { useCanUseAi, useCanWrite } from '@/contexts/AdminScopesContext'
import { useDraftLock } from '@/hooks/useDraftLock'
import { useAutosaveDraft } from '@/hooks/useAutosaveDraft'
import AutosaveStatusPill from '@/components/admin/AutosaveStatusPill'
import { DraftLockBanner, LockedFieldset } from '@/components/admin/kit/draft-lock'
import { Sk } from '@/components/admin/kit/skeleton'
import { assertDraftResponse, lockHeaders } from '@/lib/client/draft-lock-client'
import type { WizardBootstrap } from '@/lib/google-ads/manage-data'
import { FEED_TYPES, IMAGE_AD_TYPES, specProblems } from '@/lib/google-ads/campaign-spec'
import { parseYouTubeId } from '@/lib/google-ads/video'
import { postJson, errorText } from './ManageContext'
import { draftFromPreset, newDraft, toSpec, videoDraft, type Draft } from './wizard/draft'
import EcomPresets from './wizard/EcomPresets'
import { Modal, btnGhost, btnPrimary } from '@/components/admin/google-ads/fields'
import { StepCampaign, StepTargeting } from './wizard/StepBasics'
import { AssetGroupEditor, MerchantLink, ProductGroups, SearchAds, type LinkState } from './wizard/StepAds'
import { ImageAdEditor, type CampaignOptions } from './wizard/StepImageAd'
import ExtensionsEditor, { SuggestionsLoading, emptyExtDraft, fetchExtDraft, type ExtDraft } from './wizard/ExtensionsEditor'

// New campaign wizard: Search, Standard Shopping, Performance Max, Demand Gen or Display. "Check with Google" sends the
// whole campaign with validateOnly; "Create" validates again and creates it (paused by default). Past the first step
// (or on Save as Draft) the wizard autosaves to a draft that the Drafts tab lists and ?draft= reopens.

const STEPS = ['campaign', 'targeting', 'ads', 'assets', 'review'] as const
const DRAFTS = '/api/admin/google-ads/campaign-drafts'

interface Problem {
  message: string
  where?: string
}

/** `resume`: a draft to reopen (from the Drafts tab); `youtubeVideo`: a video id to start a YouTube video campaign with (Social posts link). `onResumeClosed` clears either. */
export function NewCampaignButton({
  onCreated,
  resume,
  youtubeVideo,
  onResumeClosed,
}: {
  onCreated: () => void
  resume?: string | null
  youtubeVideo?: string | null
  onResumeClosed?: () => void
}) {
  const t = useTranslations('admin.marketing')
  const canManage = useCanWrite('google_ads_campaigns')
  const [open, setOpen] = useState(false)
  const video = youtubeVideo ? parseYouTubeId(youtubeVideo) : null
  if (!canManage) return null
  return (
    <>
      <IconButton icon={Megaphone} label={t('googleAds.wizard.newCampaign')} variant="accent" onClick={() => setOpen(true)} />
      {(open || resume || video) && (
        <CampaignWizard
          key={resume ?? (video ? `yt-${video}` : 'new')}
          draftId={resume ?? null}
          youtubeVideo={resume ? null : video}
          onClose={() => {
            setOpen(false)
            if (resume || video) onResumeClosed?.()
          }}
          onCreated={onCreated}
        />
      )}
    </>
  )
}

export default function CampaignWizard({
  draftId: initialDraftId,
  youtubeVideo,
  onClose,
  onCreated,
}: {
  draftId?: string | null
  youtubeVideo?: string | null
  onClose: () => void
  onCreated: () => void
}) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const canAi = useCanUseAi('google_ads_campaigns')
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [b, setB] = useState<WizardBootstrap | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [d, setD] = useState<Draft | null>(null)
  const [step, setStep] = useState(0)
  const [ext, setExt] = useState<ExtDraft | null>(null)
  const [extError, setExtError] = useState<string | null>(null)
  const [link, setLink] = useState<LinkState | null>(null)
  const [options, setOptions] = useState<CampaignOptions | null>(null)
  const [busy, setBusy] = useState<'preview' | 'create' | null>(null)
  const [result, setResultState] = useState<{ ok: boolean; text: string; problems?: Problem[]; done?: boolean } | null>(null)
  const toast = useActionToast()
  const setResult = (r: { ok: boolean; text: string; problems?: Problem[]; done?: boolean } | null) => {
    setResultState(r)
    if (r) toast.result(r)
  }

  const [draftId, setDraftId] = useState<string | null>(initialDraftId ?? null)
  const draftIdRef = useRef(draftId)
  draftIdRef.current = draftId
  const skipSaveRef = useRef(true)
  const doneRef = useRef(false)
  const creatingRef = useRef<Promise<string | null> | null>(null)
  const draftBody = () => ({ title: d?.name.trim() || null, fields: { draft: d, ext, step } })

  const lock = useDraftLock({ resourceType: 'google_ads_campaign', resourceId: draftId })
  const autosave = useAutosaveDraft<ReturnType<typeof draftBody>>({
    save: async (body, signal) => {
      const id = draftIdRef.current
      if (!id) return
      const res = await fetch(`${DRAFTS}/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...lockHeaders('google_ads_campaign', id) },
        credentials: 'include',
        signal,
        body: JSON.stringify(body),
      })
      await assertDraftResponse(res, t('googleAds.wizard.errors.saveDraft'))
    },
    enabled: () => !!draftIdRef.current && !doneRef.current && !lock.readOnly,
    onLocked: (_err, unsaved) => lock.markLocked(unsaved),
  })

  useEffect(() => {
    ;(async () => {
      try {
        const r = await fetch('/api/admin/google-ads/manage', { credentials: 'include' })
        const data = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(data.error || t('googleAds.wizard.errors.loadData'))
        let saved: { draft?: Partial<Draft>; ext?: ExtDraft | null; step?: number } | null = null
        if (initialDraftId) {
          const dr = await fetch(`${DRAFTS}/${initialDraftId}`, { credentials: 'include' })
          const j = await dr.json().catch(() => ({}))
          if (!dr.ok) throw new Error(j.error || t('googleAds.wizard.errors.openDraft'))
          saved = j.draft?.fields ?? {}
        }
        skipSaveRef.current = true
        setB(data)
        // New fields added to the wizard since the draft was saved keep their defaults.
        const base = newDraft(data)
        setD({ ...base, ...(saved?.draft ?? {}), imageAd: { ...base.imageAd, ...(saved?.draft?.imageAd ?? {}) }, ...(!saved && youtubeVideo ? videoDraft(base, youtubeVideo) : {}) })
        if (saved?.ext) setExt(saved.ext)
        if (typeof saved?.step === 'number') setStep(Math.min(STEPS.length - 1, Math.max(0, saved.step)))
      } catch (e) {
        setLoadError((e as Error).message)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function ensureDraft(): Promise<string | null> {
    if (draftIdRef.current) return draftIdRef.current
    creatingRef.current ??= (async () => {
      const res = await fetch(DRAFTS, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(draftBody()),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || !j.id) {
        toast.error(j.error || t('googleAds.wizard.errors.saveDraft'))
        return null
      }
      skipSaveRef.current = true
      setDraftId(j.id)
      return j.id as string
    })().finally(() => {
      creatingRef.current = null
    })
    return creatingRef.current
  }

  const triggerRef = useRef(autosave.trigger)
  triggerRef.current = autosave.trigger
  useEffect(() => {
    if (!d || doneRef.current) return
    if (skipSaveRef.current) {
      skipSaveRef.current = false
      return
    }
    // Past the first step the wizard is worth keeping.
    if (!draftIdRef.current) {
      if (step > 0) void ensureDraft()
      return
    }
    triggerRef.current(draftBody())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, ext, step])

  async function saveAsDraft() {
    try {
      if (draftIdRef.current) await autosave.flush(draftBody())
      else if (!(await ensureDraft())) return
    } catch {
      return toast.error(t('googleAds.wizard.errors.saveDraft'))
    }
    doneRef.current = true
    toast.success(t('googleAds.wizard.draftSaved'))
    onClose()
  }

  async function discardDraft() {
    const id = draftIdRef.current
    if (!id) return
    // Second click confirms; nothing has been created in Google Ads yet.
    if (!confirmDiscard) {
      setConfirmDiscard(true)
      setTimeout(() => setConfirmDiscard(false), 4000)
      return
    }
    const res = await fetch(`${DRAFTS}/${id}`, { method: 'DELETE', credentials: 'include' })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) return toast.error(j.error || t('googleAds.wizard.errors.discardDraft'))
    doneRef.current = true
    toast.success(t('googleAds.wizard.draftDiscarded'))
    onClose()
  }

  // Asset suggestions load once, when the Assets step is first opened.
  useEffect(() => {
    if (step !== 3 || ext) return
    fetchExtDraft(t('googleAds.wizard.extensions.loadFailed'))
      .then(setExt)
      .catch(e => {
        setExtError(e.message)
        setExt(emptyExtDraft())
      })
  }, [step, ext, t])

  // Demand Gen's daily minimum and the account's audiences, read from Google once.
  const wantsOptions = d?.type === 'DEMAND_GEN'
  useEffect(() => {
    if (!wantsOptions || options) return
    fetch('/api/admin/google-ads/manage/campaign-options', { credentials: 'include' })
      .then(async r => {
        const data = await r.json().catch(() => ({}))
        setOptions(
          r.ok
            ? data
            : { currency: 'INR', demandGenMinimum: 0, demandGenMinimumFromGoogle: false, audiences: [], audiencesError: data.error || t('googleAds.wizard.errors.readAccount') }
        )
      })
      .catch(() => undefined)
  }, [wantsOptions, options, t])

  const set = (p: Partial<Draft>) => {
    setResult(null)
    setD(cur => (cur ? { ...cur, ...p } : cur))
  }
  const spec = useMemo(() => (d ? toSpec(d, ext) : null), [d, ext])
  const problems = useMemo(() => {
    if (!spec) return []
    const list = specProblems(spec, undefined, { demandGenMinimum: options?.demandGenMinimum || null })
    if (spec.type === 'DEMAND_GEN' && !b?.store.logoUrl) list.push(t('googleAds.wizard.review.demandGenLogo'))
    if (spec.assetGroup && !spec.assetGroup.feedOnly && !b?.store.logoUrl) list.push(t('googleAds.wizard.review.assetLogo'))
    return list
  }, [spec, b, options, t])
  const needsLink = !!d && FEED_TYPES.includes(d.type)
  const linkBlocked = !!needsLink && !link?.linked

  async function send(preview: boolean) {
    if (!spec) return
    setBusy(preview ? 'preview' : 'create')
    setResult(null)
    if (!preview) doneRef.current = true
    const { ok, data } = await postJson('/api/admin/google-ads/manage/campaigns', { spec, preview, draft_id: draftIdRef.current })
    setBusy(null)
    if (!ok) doneRef.current = false
    if (!ok) return setResult({ ok: false, text: errorText(data, t('googleAds.wizard.errors.rejected')), problems: data.problems })
    if (preview) {
      const total = Object.values(data.operations ?? {}).reduce((s: number, v: any) => s + Number(v), 0)
      setResult({
        ok: true,
        text: data.followUps?.length
          ? t('googleAds.wizard.result.acceptedFollowUps', { total, followUps: data.followUps.join(', ') })
          : t('googleAds.wizard.result.accepted', { total }),
      })
    } else {
      const key = spec.status === 'PAUSED' ? 'googleAds.wizard.result.createdPaused' : 'googleAds.wizard.result.created'
      setResult({ ok: true, done: true, text: t(key, { id: String(data.campaignId) }) })
      onCreated()
    }
  }

  // i18n-keys: admin.marketing.googleAds.wizard.steps.*
  const stepLabel = (i: number) => {
    const key =
      i === 2 && d
        ? d.type === 'SEARCH'
          ? 'adsKeywords'
          : d.type === 'SHOPPING'
            ? 'products'
            : IMAGE_AD_TYPES.includes(d.type)
              ? 'ad'
              : 'productsAssets'
        : STEPS[i]
    return t(`googleAds.wizard.steps.${key}`)
  }

  const readOnly = !!draftId && lock.readOnly
  const footer = (
    <>
      {draftId && autosave.status !== 'idle' && <AutosaveStatusPill status={autosave.status} />}
      {draftId && !result?.done && (lock.canDiscard || !readOnly) && (
        <button type="button" className={confirmDiscard ? `${btnGhost} !border-red-500/40 !text-red-600` : btnGhost} onClick={discardDraft}>
          {t(confirmDiscard ? 'googleAds.wizard.footer.discardConfirm' : 'googleAds.wizard.footer.discard')}
        </button>
      )}
      {d && !result?.done && !readOnly && (
        <button type="button" className={btnGhost} onClick={saveAsDraft}>
          {t('googleAds.wizard.footer.saveAsDraft')}
        </button>
      )}
      {step > 0 && (
        <button type="button" className={btnGhost} onClick={() => setStep(s => s - 1)}>
          <ChevronLeft className="w-4 h-4" /> {tc('actions.back')}
        </button>
      )}
      {step < STEPS.length - 1 && (
        <button type="button" className={btnPrimary} disabled={!d} onClick={() => setStep(s => s + 1)}>
          {tc('actions.next')} <ChevronRight className="w-4 h-4" />
        </button>
      )}
      {step === STEPS.length - 1 && !result?.done && (
        <>
          <button type="button" className={btnGhost} disabled={readOnly || !!busy || problems.length > 0 || linkBlocked} onClick={() => send(true)}>
            {busy === 'preview' && <Loader2 className="w-4 h-4 animate-spin" />} {t('googleAds.wizard.footer.check')}
          </button>
          <button type="button" className={btnPrimary} disabled={readOnly || !!busy || problems.length > 0 || linkBlocked} onClick={() => send(false)}>
            {busy === 'create' && <Loader2 className="w-4 h-4 animate-spin" />} {t('googleAds.wizard.footer.create')}
          </button>
        </>
      )}
      {result?.done && (
        <button type="button" className={btnPrimary} onClick={onClose}>
          {t('googleAds.wizard.footer.done')}
        </button>
      )}
    </>
  )

  const draftName = d?.name.trim()
  const title = !draftId
    ? t('googleAds.wizard.title')
    : draftName
      ? t('googleAds.wizard.titleDraftNamed', { name: draftName })
      : t('googleAds.wizard.titleDraft')

  return (
    <Modal title={title} onClose={onClose} footer={footer} wide>
      {loadError && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{loadError}</p>}
      {draftId && <DraftLockBanner lock={lock} scope="google_ads_campaigns:write" />}
      {!loadError && (!b || !d) && (
        <div className="space-y-4" role="status" aria-busy="true" aria-label={t('googleAds.wizard.loading')}>
          <ol className="flex flex-wrap gap-1 text-xs">
            {STEPS.map((s, i) => (
              <li key={s} className={`rounded-full px-3 py-1 ${i === step ? 'bg-accent-500 text-white' : 'bg-surface-secondary text-foreground-muted'}`}>
                {i + 1}. {t(`googleAds.wizard.steps.${s}`)}
              </li>
            ))}
          </ol>
          <div className="grid gap-2 sm:grid-cols-3">
            {STEPS.slice(0, 3).map(s => (
              <Sk key={s} className="h-20 rounded-lg" />
            ))}
          </div>
          {/* i18n-keys: admin.marketing.googleAds.wizard.basics.* */}
          {['campaignName', 'dailyBudget', 'bidStrategy'].map(l => (
            <div key={l} className="space-y-1">
              <p className="text-xs font-medium text-foreground-secondary">{t(`googleAds.wizard.basics.${l}`)}</p>
              <Sk className="h-control rounded-lg" />
            </div>
          ))}
        </div>
      )}
      {b && d && (
        <LockedFieldset readOnly={readOnly}>
          <div className="space-y-4">
          <ol className="flex flex-wrap gap-1 text-xs">
            {STEPS.map((_, i) => (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => setStep(i)}
                  className={`rounded-full px-3 py-1 max-md:min-h-control ${i === step ? 'bg-accent-500 text-white' : 'bg-surface-secondary text-foreground-muted hover:text-foreground'}`}
                >
                  {i + 1}. {stepLabel(i)}
                </button>
              </li>
            ))}
          </ol>

          {step === 0 && (
            <>
              {!!b.ecomPresets?.length && !draftId && <EcomPresets presets={b.ecomPresets} onPick={p => setD(draftFromPreset(p, b))} />}
              <StepCampaign d={d} set={set} b={b} demandGenMinimum={options?.demandGenMinimum} />
            </>
          )}
          {step === 1 && <StepTargeting d={d} set={set} b={b} />}
          {step === 2 && d.type === 'SEARCH' && <SearchAds d={d} set={set} b={b} canAi={canAi} />}
          {step === 2 && IMAGE_AD_TYPES.includes(d.type) && <ImageAdEditor d={d} set={set} b={b} canAi={canAi} options={options} />}
          {step === 2 && FEED_TYPES.includes(d.type) && (
            <div className="space-y-4">
              <MerchantLink onState={setLink} />
              <ProductGroups d={d} set={set} b={b} />
              {d.type === 'PERFORMANCE_MAX' && <AssetGroupEditor d={d} set={set} b={b} canAi={canAi} />}
            </div>
          )}
          {step === 3 && IMAGE_AD_TYPES.includes(d.type) && (
            <p className="text-sm text-foreground-muted">{t('googleAds.wizard.assetsUnused')}</p>
          )}
          {step === 3 &&
            !IMAGE_AD_TYPES.includes(d.type) &&
            (ext ? (
              <>
                {extError && <p className="[overflow-wrap:anywhere] text-xs text-red-500">{extError}</p>}
                <p className="text-xs text-foreground-muted">{t('googleAds.wizard.assetsIntro')}</p>
                <ExtensionsEditor draft={ext} onChange={setExt} canAi={canAi} facts={b.facts} />
              </>
            ) : (
              <SuggestionsLoading error={extError} />
            ))}
          {step === 4 && spec && (
            <div className="space-y-3 text-sm">
              <ul className="space-y-1">
                <li>
                  {t.rich('googleAds.wizard.review.headline', {
                    b: chunks => <b>{chunks}</b>,
                    name: spec.name || t('googleAds.wizard.review.unnamed'),
                    type: t('googleAds.wizard.review.type', { type: spec.type }),
                    budget: String(spec.dailyBudget),
                    strategy: t('googleAds.wizard.review.strategy', { strategy: spec.bidding.strategy }),
                  })}
                  {spec.bidding.targetCpa ? ` ${t('googleAds.wizard.review.targetCpa', { amount: String(spec.bidding.targetCpa) })}` : ''}
                  {spec.bidding.targetRoas ? ` ${t('googleAds.wizard.review.targetRoas', { percent: String(Math.round(spec.bidding.targetRoas * 100)) })}` : ''}
                </li>
                <li>{t('googleAds.wizard.review.locations', { names: spec.locations.map(l => l.name).join(', ') || t('googleAds.wizard.review.none') })}</li>
                {spec.type === 'SEARCH' && (
                  <li>
                    {t('googleAds.wizard.review.adGroups', {
                      groups: spec.adGroups?.length ?? 0,
                      keywords: spec.adGroups?.reduce((s, g) => s + g.keywords.length, 0) ?? 0,
                    })}
                  </li>
                )}
                {spec.listing && (
                  <li>
                    {spec.listing.dimension === 'ALL'
                      ? t('googleAds.wizard.review.productsAll')
                      : t('googleAds.wizard.review.productGroups', { count: spec.listing.values.length, dimension: spec.listing.dimension.toLowerCase() })}
                  </li>
                )}
                {spec.imageAd && (
                  <li>
                    {spec.imageAd.format === 'video'
                      ? t('googleAds.wizard.review.adVideo', {
                          headlines: spec.imageAd.headlines.length,
                          descriptions: spec.imageAd.descriptions.length,
                          videos: spec.imageAd.videos.length,
                          audiences: spec.imageAd.audiences.length,
                        })
                      : t(spec.imageAd.audiences.length ? 'googleAds.wizard.review.adWithAudiences' : 'googleAds.wizard.review.ad', {
                          headlines: spec.imageAd.headlines.length,
                          descriptions: spec.imageAd.descriptions.length,
                          images: spec.imageAd.imageIds.length,
                          audiences: spec.imageAd.audiences.length,
                        })}
                  </li>
                )}
                {spec.extensions && (
                  <li>
                    {t('googleAds.wizard.review.assets', {
                      sitelinks: spec.extensions.sitelinks.length,
                      callouts: spec.extensions.callouts.length,
                      promotions: spec.extensions.promotions.length,
                      prices: spec.extensions.prices.length,
                      snippets: spec.extensions.snippets.length,
                    })}
                  </li>
                )}
                <li>{t(spec.status === 'PAUSED' ? 'googleAds.wizard.review.createdPaused' : 'googleAds.wizard.review.createdEnabled')}</li>
              </ul>
              {linkBlocked && (
                <p className="text-amber-700 dark:text-amber-400 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" /> {t('googleAds.wizard.review.linkFirst')}
                </p>
              )}
              {problems.length > 0 && (
                <div className="rounded-lg border border-red-500/40 bg-red-500/5 p-3">
                  <p className="font-medium text-red-600 dark:text-red-400 mb-1">{t('googleAds.wizard.review.fixFirst')}</p>
                  <ul className="list-disc ps-5 space-y-0.5">
                    {problems.map(p => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {result && !result.ok && (result.problems?.length ?? 0) > 1 && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/5 p-3 text-sm" role="status">
              <p className="font-medium text-red-600 dark:text-red-400 mb-1">{t('googleAds.wizard.review.alsoReported')}</p>
              <ul className="list-disc ps-5 space-y-0.5 text-xs break-words">
                {result.problems!.slice(1, 10).map((p, i) => (
                  <li key={i}>{p.where ? `${p.where}: ${p.message}` : p.message}</li>
                ))}
              </ul>
            </div>
          )}
          </div>
        </LockedFieldset>
      )}
    </Modal>
  )
}

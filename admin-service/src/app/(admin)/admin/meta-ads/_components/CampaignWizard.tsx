'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronLeft, ChevronRight, Loader2, Megaphone, Rocket } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { useCanUseAi, useCanWrite } from '@/contexts/AdminScopesContext'
import { useDraftLock } from '@/hooks/useDraftLock'
import { useAutosaveDraft } from '@/hooks/useAutosaveDraft'
import AutosaveStatusPill from '@/components/admin/AutosaveStatusPill'
import PreviewApply from '@/components/admin/channels/PreviewApply'
import { Dialog } from '@/components/admin/kit/dialog'
import { DraftLockBanner, LockedFieldset } from '@/components/admin/kit/draft-lock'
import { Sk } from '@/components/admin/kit/skeleton'
import { useActionToast } from '@/components/admin/kit/toast'
import { api, btnGhost, btnPrimary } from '@/components/admin/channels/ui'
import { assertDraftResponse, lockHeaders } from '@/lib/client/draft-lock-client'
import { GOALS, MadsCampaignSpecSchema, specProblems, type MadsDraftFields, type MadsWizardBootstrap, type Objective } from '@/lib/meta-ads/campaign-spec'
import { STEPS, newSpec, withKind, type Creative, type PickedProduct, type Spec } from './wizard/draft'
import StepCampaign from './wizard/StepCampaign'
import StepAudience from './wizard/StepAudience'
import StepAd from './wizard/StepAd'
import StepReview, { type Outcome } from './wizard/StepReview'

// New Meta campaign wizard. "Check with Meta" validates without creating; "Create paused" makes the campaign,
// ad set, creative and ad, all paused. Only Launch starts spending. Past step 1 (or on Save as draft) it autosaves
// to a draft that the Drafts tab lists and ?draft= reopens.

const BOOT = '/api/admin/meta-ads/campaigns'
const DRAFTS = '/api/admin/meta-ads/campaign-drafts'
const ACTIONS = '/api/admin/meta-ads/console/actions'
const LOCK = 'meta_ads_campaign'
const SCOPE = 'meta_ads_campaigns'

/** `resume`: a draft to reopen (from the Drafts tab); `onResumeClosed` clears it. */
export function NewCampaignButton({ onCreated, resume, onResumeClosed }: { onCreated: () => void; resume?: string | null; onResumeClosed?: () => void }) {
  const t = useTranslations('admin.marketing')
  const canManage = useCanWrite(SCOPE)
  const [open, setOpen] = useState(false)
  if (!canManage) return null
  return (
    <>
      <IconButton icon={Megaphone} label={t('metaAds.wizard.newCampaign')} variant="accent" onClick={() => setOpen(true)} />
      {(open || resume) && (
        <CampaignWizard
          key={resume ?? 'new'}
          draftId={resume ?? null}
          onClose={() => {
            setOpen(false)
            if (resume) onResumeClosed?.()
          }}
          onCreated={onCreated}
        />
      )}
    </>
  )
}

export default function CampaignWizard({ draftId: initialDraftId, onClose, onCreated }: { draftId?: string | null; onClose: () => void; onCreated: () => void }) {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const canAi = useCanUseAi(SCOPE)
  const [b, setB] = useState<MadsWizardBootstrap | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [spec, setSpec] = useState<Spec | null>(null)
  const [product, setProduct] = useState<PickedProduct | null>(null)
  const [step, setStep] = useState(0)
  const [busy, setBusy] = useState<'preview' | 'create' | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [launch, setLaunch] = useState(false)
  const [launched, setLaunched] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)

  const [draftId, setDraftId] = useState<string | null>(initialDraftId ?? null)
  const draftIdRef = useRef(draftId)
  draftIdRef.current = draftId
  const skipSaveRef = useRef(true)
  const doneRef = useRef(false)
  const creatingRef = useRef<Promise<string | null> | null>(null)
  const draftBody = () => ({ title: spec?.name.trim() || null, fields: { spec, step, product } as MadsDraftFields })

  const lock = useDraftLock({ resourceType: LOCK, resourceId: draftId })
  const autosave = useAutosaveDraft<ReturnType<typeof draftBody>>({
    save: async (body, signal) => {
      const id = draftIdRef.current
      if (!id) return
      const res = await fetch(`${DRAFTS}/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...lockHeaders(LOCK, id) },
        credentials: 'include',
        signal,
        body: JSON.stringify(body),
      })
      await assertDraftResponse(res, t('metaAds.wizard.errors.saveDraft'))
    },
    enabled: () => !!draftIdRef.current && !doneRef.current && !lock.readOnly,
    onLocked: (_err, unsaved) => lock.markLocked(unsaved),
  })

  useEffect(() => {
    ;(async () => {
      try {
        const r = await api<MadsWizardBootstrap>(BOOT)
        if (!r.ok) throw new Error(r.data.error || t('metaAds.wizard.errors.loadData'))
        let saved: Partial<MadsDraftFields> | null = null
        if (initialDraftId) {
          const dr = await api<{ draft?: { fields?: Partial<MadsDraftFields> } }>(`${DRAFTS}/${initialDraftId}`)
          if (!dr.ok) throw new Error(dr.data.error || t('metaAds.wizard.errors.openDraft'))
          saved = dr.data.draft?.fields ?? {}
        }
        skipSaveRef.current = true
        setB(r.data)
        // Fields added since the draft was saved keep their defaults.
        setSpec({ ...newSpec(r.data), ...(saved?.spec ?? {}) })
        if (saved?.product) setProduct(saved.product)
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
      const r = await api<{ id?: string }>(DRAFTS, { method: 'POST', json: draftBody() })
      if (!r.ok || !r.data.id) {
        toast.error(r.data.error || t('metaAds.wizard.errors.saveDraft'))
        return null
      }
      skipSaveRef.current = true
      setDraftId(r.data.id)
      return r.data.id
    })().finally(() => {
      creatingRef.current = null
    })
    return creatingRef.current
  }

  const triggerRef = useRef(autosave.trigger)
  triggerRef.current = autosave.trigger
  useEffect(() => {
    if (!spec || doneRef.current) return
    if (skipSaveRef.current) {
      skipSaveRef.current = false
      return
    }
    if (!draftIdRef.current) {
      if (step > 0) void ensureDraft()
      return
    }
    triggerRef.current(draftBody())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec, product, step])

  async function saveAsDraft() {
    try {
      if (draftIdRef.current) await autosave.flush(draftBody())
      else if (!(await ensureDraft())) return
    } catch {
      return toast.error(t('metaAds.wizard.errors.saveDraft'))
    }
    doneRef.current = true
    toast.success(t('metaAds.wizard.draftSaved'))
    onClose()
  }

  async function discardDraft() {
    const id = draftIdRef.current
    if (!id) return
    // Second click confirms; nothing exists in Meta yet.
    if (!confirmDiscard) {
      setConfirmDiscard(true)
      setTimeout(() => setConfirmDiscard(false), 4000)
      return
    }
    const r = await api(`${DRAFTS}/${id}`, { method: 'DELETE' })
    if (!r.ok) return toast.error(r.data.error || t('metaAds.wizard.errors.discardDraft'))
    doneRef.current = true
    toast.success(t('metaAds.wizard.draftDiscarded'))
    onClose()
  }

  const patch = (p: Partial<Spec>) => {
    setOutcome(null)
    setSpec(cur => (cur ? { ...cur, ...p } : cur))
  }
  const setObjective = (o: Objective) =>
    setSpec(cur => (cur && b ? { ...cur, objective: o, goal: GOALS[o][0], creative: o === 'OUTCOME_SALES' ? cur.creative : withKind(cur.creative as Creative, 'image', b) } : cur))

  const parsed = useMemo(() => (spec ? MadsCampaignSpecSchema.safeParse(spec) : null), [spec])
  const problems = useMemo(() => {
    if (!parsed || !b) return []
    if (!parsed.success) {
      const out = parsed.error.issues.map(i => {
        const key = String(i.path[i.path.length - 1] ?? '')
        return /^(Invalid|Too |Required|Expected|Number)/i.test(i.message) && key ? `${key}: ${i.message}` : i.message
      })
      return [...new Set(out)]
    }
    return specProblems(parsed.data, { pixelId: b.pixelId, hasPage: !!b.page, hasInstagram: !!b.page?.instagram, hasCatalog: !!b.catalog })
  }, [parsed, b])

  async function send(preview: boolean) {
    if (!parsed?.success) return
    setBusy(preview ? 'preview' : 'create')
    setOutcome(null)
    if (!preview) doneRef.current = true
    const r = await api<Outcome>(BOOT, { method: 'POST', json: { spec: parsed.data, preview, draft_id: draftIdRef.current } })
    setBusy(null)
    const data = r.data
    if (!r.ok || data.ok === false) {
      doneRef.current = false
      return setOutcome({ ok: false, preview, summary: data.error ?? data.summary ?? t('metaAds.wizard.review.refused'), problems: data.problems ?? [] })
    }
    setOutcome({ ...data, ok: true, preview })
    if (!preview) {
      toast.success(t('metaAds.wizard.created'))
      onCreated()
    }
  }

  const created = !!outcome?.ok && !outcome.preview && !!outcome.result
  const readOnly = !!draftId && lock.readOnly
  const blocked = readOnly || !!busy || !parsed?.success || problems.length > 0
  const footer = (
    <>
      {draftId && autosave.status !== 'idle' && !created && <AutosaveStatusPill status={autosave.status} />}
      {draftId && !created && (lock.canDiscard || !readOnly) && (
        <button type="button" className={confirmDiscard ? `${btnGhost} !border-red-500/40 !text-red-600` : btnGhost} onClick={discardDraft}>
          {t(confirmDiscard ? 'metaAds.wizard.footer.discardConfirm' : 'metaAds.wizard.footer.discard')}
        </button>
      )}
      {spec && !created && !readOnly && (
        <button type="button" className={btnGhost} onClick={saveAsDraft}>
          {t('metaAds.wizard.footer.saveAsDraft')}
        </button>
      )}
      {step > 0 && !created && (
        <button type="button" className={btnGhost} onClick={() => setStep(s => s - 1)}>
          <ChevronLeft className="w-4 h-4" /> {tc('actions.back')}
        </button>
      )}
      {step < STEPS.length - 1 && (
        <button type="button" className={btnPrimary} disabled={!spec} onClick={() => setStep(s => s + 1)}>
          {tc('actions.next')} <ChevronRight className="w-4 h-4" />
        </button>
      )}
      {step === STEPS.length - 1 && !created && (
        <>
          <button type="button" className={btnGhost} disabled={blocked} onClick={() => send(true)}>
            {busy === 'preview' && <Loader2 className="w-4 h-4 animate-spin" />} {t('metaAds.wizard.footer.check')}
          </button>
          <button type="button" className={btnPrimary} disabled={blocked} onClick={() => send(false)}>
            {busy === 'create' && <Loader2 className="w-4 h-4 animate-spin" />} {t('metaAds.wizard.footer.create')}
          </button>
        </>
      )}
      {created && !launched && (
        <button type="button" className={btnGhost} onClick={() => setLaunch(true)}>
          <Rocket className="w-4 h-4" /> {t('metaAds.wizard.footer.launch')}
        </button>
      )}
      {created && (
        <button type="button" className={btnPrimary} onClick={onClose}>
          {t('metaAds.wizard.footer.done')}
        </button>
      )}
    </>
  )

  const name = spec?.name.trim()
  const title = !draftId ? t('metaAds.wizard.title') : name ? t('metaAds.wizard.titleDraftNamed', { name }) : t('metaAds.wizard.titleDraft')
  const stepPills = (
    <ol className="flex flex-wrap gap-1 text-xs">
      {STEPS.map((s, i) => (
        <li key={s}>
          <button
            type="button"
            disabled={created}
            onClick={() => setStep(i)}
            className={`rounded-full px-3 py-1 max-md:min-h-control ${i === step ? 'bg-accent-500 text-white' : 'bg-surface-secondary text-foreground-muted hover:text-foreground'}`}
          >
            {/* i18n-keys: admin.marketing.metaAds.wizard.steps.* */}
            {i + 1}. {t(`metaAds.wizard.steps.${s}`)}
          </button>
        </li>
      ))}
    </ol>
  )

  return (
    <Dialog open onClose={onClose} title={title} size="xl" footer={footer} dismissible={false}>
      <div className="space-y-4">
        {loadError && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{loadError}</p>}
        {draftId && <DraftLockBanner lock={lock} scope={`${SCOPE}:write`} />}
        {!loadError && (!b || !spec) && (
          <div className="space-y-4" role="status" aria-busy="true" aria-label={t('metaAds.wizard.loading')}>
            {stepPills}
            {[0, 1, 2].map(i => (
              <Sk key={i} className="h-control rounded-lg" />
            ))}
          </div>
        )}
        {b && spec && (
          <LockedFieldset readOnly={readOnly}>
            <div className="space-y-4">
              {stepPills}
              {created && outcome?.result ? (
                <div className="space-y-3 text-sm">
                  <StepReview spec={spec} b={b} problems={[]} outcome={outcome} />
                  <p>{launched ? t('metaAds.wizard.launched') : t('metaAds.wizard.createdNote', { budget: `${spec.budget.amount} ${b.currency}`, type: t(`metaAds.wizard.budgetType.${spec.budget.type}`).toLowerCase() })}</p>
                </div>
              ) : (
                <>
                  {step === 0 && <StepCampaign spec={spec} patch={patch} b={b} setObjective={setObjective} />}
                  {step === 1 && <StepAudience spec={spec} patch={patch} b={b} />}
                  {step === 2 && <StepAd spec={spec} patch={patch} b={b} product={product} setProduct={setProduct} canAi={canAi} />}
                  {step === 3 && <StepReview spec={spec} b={b} problems={problems} outcome={outcome} />}
                </>
              )}
            </div>
          </LockedFieldset>
        )}
      </div>
      {launch && outcome?.result && (
        <PreviewApply
          writeScope={`${SCOPE}:write`}
          endpoint={ACTIONS}
          payload={{ action: 'launch', id: outcome.result.campaignId }}
          applyLabel={t('metaAds.wizard.footer.launch')}
          onClose={() => setLaunch(false)}
          onDone={() => {
            setLaunch(false)
            setLaunched(true)
            onCreated()
          }}
        />
      )}
    </Dialog>
  )
}

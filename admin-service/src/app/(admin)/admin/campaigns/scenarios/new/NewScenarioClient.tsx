'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { Check, X } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { ap } from '@/lib/shared/admin-path'
import { RequireWrite, RequireAi } from '@/contexts/AdminScopesContext'
import { useDraftLock } from '@/hooks/useDraftLock'
import { useAutosaveDraft } from '@/hooks/useAutosaveDraft'
import { DraftLockBanner, LockedFieldset } from '@/components/admin/kit/draft-lock'
import { FormButton, FormFooter } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { assertDraftResponse, lockHeaders } from '@/lib/client/draft-lock-client'
import type { ScenarioDraftFields } from '@/lib/campaigns/scenario-drafts'
import { compileScenarioSpec, emptyScenarioSpec, normalizeScenarioSpec, type ScenarioSpec } from '@/lib/campaigns/scenario-builder'
import { validateScenarioSql } from '@/lib/campaigns/sql-safety'
import ScenarioFilterBuilder from './_components/ScenarioFilterBuilder'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useUnitWord } from '@/components/shared/UnitLabel'

interface Validation {
  ok: boolean
  reason?: string
  matched?: string
  normalized?: string
  tablesReferenced?: string[]
}

type Step = 'describe' | 'review_sql' | 'dry_run' | 'save'

interface DryRun {
  count: number
  sample: string[]
  productCount: number | null
  productSample: Array<{ name: string; price: number | null; price_varies?: boolean; pack?: string | null; image_url: string | null }>
  elapsedMs: number | null
}

// i18n-keys: admin.customers.scenarios.steps.*
const STEP_KEYS = ['describe', 'reviewSql', 'dryRun', 'save'] as const

const DRAFTS = '/api/admin/campaigns/scenarios/drafts'
const LIST = '/admin/campaigns/scenarios'

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64)
}

export default function NewScenarioClient({ initialDraftId }: { initialDraftId?: string | null }) {
  const t = useTranslations('admin.customers')
  const tk = useTranslations('admin.kit')
  const sf = useStoreFormatters()
  const india = useStoreIsIndia()
  const currency = useStoreConfig().region?.currency
  const router = useRouter()
  const unitWord = useUnitWord()
  const priceOf = (p: DryRun['productSample'][number]) => {
    const n = Math.round(p.price ?? 0)
    const price = (india ? `₹${formatNumber(n)}` : sf.money(n, { fractionDigits: 0 })) + (p.pack ? ` / ${unitWord(p.pack)}` : '')
    return p.price_varies ? tk('abroad.fromPrice', { price }) : price
  }
  const { showToast } = useToast()
  const confirm = useConfirm()

  const [step, setStep] = useState<Step>('describe')
  const [mode, setMode] = useState<'filters' | 'ai'>('filters')
  const [spec, setSpec] = useState<ScenarioSpec>(emptyScenarioSpec)
  const [aiPrompt, setAiPrompt] = useState('')
  const [sql, setSql] = useState('')
  const [productSql, setProductSql] = useState('')
  const [productValidation, setProductValidation] = useState<Validation | null>(null)
  const [explanation, setExplanation] = useState('')
  const [validation, setValidation] = useState<Validation | null>(null)
  const [dryRunCount, setDryRunCount] = useState<number | null>(null)
  const [dryRunSample, setDryRunSample] = useState<string[]>([])
  const [dryRunProductCount, setDryRunProductCount] = useState<number | null>(null)
  const [dryRunProductSample, setDryRunProductSample] = useState<
    Array<{ name: string; price: number | null; image_url: string | null }>
  >([])
  const [dryRunElapsedMs, setDryRunElapsedMs] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [kind, setKind] = useState('')
  const [description, setDescription] = useState('')

  const [generating, setGenerating] = useState(false)
  const [generateError, setGenerateError] = useState<string | null>(null)
  // What the AI had to leave out, in its own words.
  const [fillNote, setFillNote] = useState('')
  const [dryRunning, setDryRunning] = useState(false)
  const [saving, setSaving] = useState(false)

  // The wizard's draft: created after the first generation (or Save as Draft), then autosaved.
  const [draftId, setDraftId] = useState<string | null>(initialDraftId ?? null)
  const draftIdRef = useRef(draftId)
  draftIdRef.current = draftId
  const [loaded, setLoaded] = useState(!initialDraftId)
  const skipSaveRef = useRef(true)
  const creatingRef = useRef<Promise<string | null> | null>(null)
  const doneRef = useRef(false)
  // The draft this component already holds in state (the URL catching up must not reload it).
  const hydratedRef = useRef<string | null>(null)

  const fields = (): ScenarioDraftFields => ({
    step,
    mode,
    builder: spec,
    aiPrompt,
    sql,
    productSql,
    explanation,
    validation,
    productValidation,
    dryRun:
      dryRunCount === null
        ? null
        : { count: dryRunCount, sample: dryRunSample, productCount: dryRunProductCount, productSample: dryRunProductSample, elapsedMs: dryRunElapsedMs },
    name,
    kind,
    description,
  })
  const draftBody = () => ({ title: name.trim() || null, fields: fields() })

  const lock = useDraftLock({ resourceType: 'scenario', resourceId: draftId })
  const autosave = useAutosaveDraft<ReturnType<typeof draftBody>>({
    save: async (body, signal) => {
      const id = draftIdRef.current
      if (!id) return
      const res = await fetch(`${DRAFTS}/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...lockHeaders('scenario', id) },
        credentials: 'include',
        signal,
        body: JSON.stringify(body),
      })
      await assertDraftResponse(res, t('scenarios.new.draftSaveFailed'))
    },
    enabled: () => !!draftIdRef.current && !doneRef.current && !lock.readOnly,
    onLocked: (_err, unsaved) => lock.markLocked(unsaved),
  })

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
        showToast(j.error || t('scenarios.new.draftSaveFailed'), 'error')
        return null
      }
      skipSaveRef.current = true
      hydratedRef.current = j.id
      setDraftId(j.id)
      router.replace(ap(`/admin/campaigns/scenarios/new?draft=${j.id}`), { scroll: false })
      return j.id as string
    })().finally(() => {
      creatingRef.current = null
    })
    return creatingRef.current
  }

  // ?draft=<id>: pick the wizard up where it was left.
  useEffect(() => {
    if (!initialDraftId || initialDraftId === hydratedRef.current) return
    hydratedRef.current = initialDraftId
    let cancelled = false
    ;(async () => {
      const res = await fetch(`${DRAFTS}/${initialDraftId}`, { credentials: 'include' })
      const j = await res.json().catch(() => ({}))
      if (cancelled) return
      if (!res.ok || !j.draft) {
        showToast(j.error || t('scenarios.new.draftOpenFailed'), 'error')
        router.replace(ap('/admin/campaigns?tab=drafts'))
        return
      }
      const f: ScenarioDraftFields = j.draft.fields || {}
      const dr = (f.dryRun ?? null) as DryRun | null
      skipSaveRef.current = true
      setMode(f.mode === 'ai' || (!f.mode && f.sql) ? 'ai' : 'filters')
      setSpec(f.builder ? normalizeScenarioSpec(f.builder) : emptyScenarioSpec())
      setAiPrompt(f.aiPrompt || '')
      setSql(f.sql || '')
      setProductSql(f.productSql || '')
      setExplanation(f.explanation || '')
      setValidation((f.validation as Validation) ?? null)
      setProductValidation((f.productValidation as Validation) ?? null)
      setDryRunCount(dr ? dr.count : null)
      setDryRunSample(dr?.sample ?? [])
      setDryRunProductCount(dr?.productCount ?? null)
      setDryRunProductSample(dr?.productSample ?? [])
      setDryRunElapsedMs(dr?.elapsedMs ?? null)
      setName(f.name || '')
      setKind(f.kind || '')
      setDescription(f.description || '')
      setStep(f.step && (f.step !== 'describe' || !f.sql) ? f.step : f.sql ? 'review_sql' : 'describe')
      setDraftId(initialDraftId)
      setLoaded(true)
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDraftId])

  const triggerRef = useRef(autosave.trigger)
  triggerRef.current = autosave.trigger
  useEffect(() => {
    if (!loaded || doneRef.current) return
    if (skipSaveRef.current) {
      skipSaveRef.current = false
      return
    }
    // The generated SQL is worth keeping: the first generation starts the draft.
    if (!draftIdRef.current) {
      if (sql) void ensureDraft()
      return
    }
    triggerRef.current(draftBody())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, step, mode, spec, aiPrompt, sql, productSql, explanation, validation, productValidation, dryRunCount, dryRunSample, name, kind, description])

  async function saveAsDraft() {
    try {
      if (draftIdRef.current) await autosave.flush(draftBody())
      else if (!(await ensureDraft())) return
    } catch {
      return showToast(t('scenarios.new.draftSaveFailed'), 'error')
    }
    doneRef.current = true
    showToast(t('scenarios.new.draftSaved'), 'success')
    router.push(ap('/admin/campaigns?tab=drafts'))
  }

  async function discardDraft() {
    const id = draftIdRef.current
    if (!id) return
    const ok = await confirm({
      title: t('scenarios.new.discardTitle'),
      message: t('scenarios.new.discardMessage'),
      confirmLabel: t('scenarios.new.discard'),
      cancelLabel: t('scenarios.new.keep'),
      variant: 'danger',
    })
    if (!ok) return
    const res = await fetch(`${DRAFTS}/${id}`, { method: 'DELETE', credentials: 'include' })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) return showToast(j.error || t('scenarios.new.discardFailed'), 'error')
    doneRef.current = true
    showToast(t('scenarios.new.discarded'), 'success')
    router.push(ap(LIST))
  }

  async function generate() {
    if (!aiPrompt.trim()) return
    setGenerating(true)
    setGenerateError(null)
    try {
      const res = await fetch('/api/admin/campaigns/scenarios/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ prompt: aiPrompt.trim() }),
      })
      const data = await res.json()
      if (!res.ok) {
        setGenerateError(data.error || t('scenarios.new.generationFailed'))
        return
      }
      setSql(data.sql || '')
      setProductSql(data.product_sql || '')
      setProductValidation(data.productValidation || null)
      setExplanation(data.explanation || '')
      setValidation(data.validation || null)
      if (data.name && !name.trim()) setName(data.name)
      if (data.kind && !kind.trim()) setKind(data.kind)
      if (data.description && !description.trim()) setDescription(data.description)
      setDryRunCount(null)
      setDryRunSample([])
      setStep('review_sql')
    } catch {
      setGenerateError(t('scenarios.new.generationRetry'))
    } finally {
      setGenerating(false)
    }
  }

  async function fillFilters() {
    if (!aiPrompt.trim()) return
    setGenerating(true)
    setGenerateError(null)
    setFillNote('')
    try {
      const res = await fetch('/api/admin/campaigns/scenarios/generate-filters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ prompt: aiPrompt.trim() }),
      })
      const data = await res.json()
      if (!res.ok) {
        setGenerateError(data.error || t('scenarios.new.generationFailed'))
        return
      }
      setSpec(normalizeScenarioSpec(data.spec))
      setFillNote(typeof data.note === 'string' ? data.note : '')
      if (data.name && !name.trim()) setName(data.name)
      if (data.kind && !kind.trim()) setKind(data.kind)
      if (data.description && !description.trim()) setDescription(data.description)
    } catch {
      setGenerateError(t('scenarios.new.generationRetry'))
    } finally {
      setGenerating(false)
    }
  }

  function reviewQuery() {
    const c = compileScenarioSpec(spec, currency)
    setSql(c.sql)
    setProductSql(c.productSql ?? '')
    setExplanation(c.summary)
    setValidation(validateScenarioSql(c.sql, 'audience'))
    setProductValidation(c.productSql ? validateScenarioSql(c.productSql, 'products') : null)
    if (!description.trim()) setDescription(c.summary.slice(0, 200))
    setDryRunCount(null)
    setDryRunSample([])
    setStep('review_sql')
  }

  async function dryRun() {
    setDryRunning(true)
    try {
      const res = await fetch('/api/admin/campaigns/scenarios/dry-run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ sql, product_sql: productSql || undefined }),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || t('scenarios.new.dryRunFailed'), 'error')
        return
      }
      setDryRunCount(data.count)
      setDryRunSample(data.sample || [])
      setDryRunProductCount(typeof data.productCount === 'number' ? data.productCount : null)
      setDryRunProductSample(Array.isArray(data.productSample) ? data.productSample : [])
      setDryRunElapsedMs(data.elapsedMs ?? null)
      setStep('save')
    } finally {
      setDryRunning(false)
    }
  }

  async function save() {
    if (!name.trim()) {
      showToast(t('scenarios.new.nameRequired'), 'error')
      return
    }
    if (dryRunCount === null) {
      showToast(t('scenarios.new.runDryRunFirst'), 'error')
      return
    }
    setSaving(true)
    doneRef.current = true
    try {
      const finalKind = kind.trim() ? slugify(kind) : slugify(name)
      const res = await fetch('/api/admin/campaigns/scenarios/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: name.trim(),
          kind: finalKind,
          description: description.trim(),
          ai_prompt: aiPrompt.trim() || explanation,
          generated_sql: sql,
          product_sql: productSql || null,
          dry_run_count: dryRunCount,
          draft_id: draftIdRef.current,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        doneRef.current = false
        showToast(data.error || t('scenarios.new.saveFailed'), 'error')
        return
      }
      showToast(t('scenarios.new.created', { kind: String(data.kind) }), 'success')
      router.push(ap(LIST))
    } finally {
      setSaving(false)
    }
  }

  const validationOk = validation?.ok === true
  const stepIndex: Record<Step, number> = { describe: 0, review_sql: 1, dry_run: 2, save: 3 }

  const backStep = step === 'save' || step === 'dry_run' ? 'review_sql' : step === 'review_sql' ? 'describe' : null

  return (
    <div className="space-y-5 max-md:space-y-4">
      <div className="flex items-center gap-2 text-sm">
        <Link
          href={ap(LIST)}
          className="text-foreground-muted hover:text-foreground transition-colors"
        >
          {t('scenarios.crumb')}
        </Link>
        <span className="text-foreground-muted">/</span>
        <span className="min-w-0 [overflow-wrap:anywhere] text-foreground font-medium">{draftId ? (name.trim() ? t('scenarios.new.crumbDraftNamed', { name: name.trim() }) : t('scenarios.new.crumbDraft')) : t('scenarios.newScenario')}</span>
      </div>
      {draftId && <DraftLockBanner lock={lock} scope="campaigns:write" />}

      <LockedFieldset readOnly={lock.readOnly}>
      <div className="space-y-5 max-md:space-y-4">

      <div className="bg-surface-elevated rounded-xl border border-border-default p-5 max-md:p-4">
        <div className="flex flex-wrap items-center gap-2 mb-1">
          {STEP_KEYS.map((label, idx) => {
            const active = idx === stepIndex[step]
            const done = idx < stepIndex[step]
            return (
              <div key={label} className="flex items-center gap-2">
                <span
                  className={`flex items-center justify-center w-6 h-6 rounded-full text-[10px] font-bold ${
                    done
                      ? 'bg-green-500 text-white'
                      : active
                        ? 'bg-accent-500 text-white'
                        : 'bg-surface-secondary text-foreground-muted'
                  }`}
                >
                  {done ? <Check className="w-3.5 h-3.5" /> : idx + 1}
                </span>
                <span className={`text-xs font-medium ${active ? 'text-foreground' : 'text-foreground-muted'}`}>
                  {t(`scenarios.steps.${label}`)}
                </span>
                {idx < 3 && <span className="w-6 h-px bg-border-default" />}
              </div>
            )
          })}
        </div>
      </div>

      {step === 'describe' && (
        <div className="bg-surface-elevated rounded-xl border border-border-default p-5 max-md:p-4 space-y-4">
          <div>
            <h2 className="text-lg font-bold text-foreground">{t('scenarios.describe.title')}</h2>
            <p className="text-sm text-foreground-secondary mt-1">
              {mode === 'ai' ? t('scenarios.describe.intro') : t('scenarios.builder.intro')}
            </p>
          </div>

          <SegmentedControl
            ariaLabel={t('scenarios.builder.modeLabel')}
            value={mode}
            onChange={setMode}
            options={[{ value: 'filters', label: t('scenarios.builder.modeFilters') }, { value: 'ai', label: t('scenarios.builder.modeAi') }]}
          />

          {mode === 'ai' ? (
            <div>
              <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
                {t('scenarios.describe.label')}
              </label>
              <textarea
                value={aiPrompt}
                onChange={e => setAiPrompt(e.target.value)}
                rows={5}
                placeholder={t('scenarios.describe.placeholder')}
                className="w-full px-3 py-2 text-sm border border-border-secondary rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500"
              />
              <p className="text-[10px] text-foreground-muted mt-1">
                {t('scenarios.describe.hint')}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <ScenarioFilterBuilder value={spec} onChange={setSpec} readOnly={lock.readOnly} />
              <RequireAi scope="campaigns:write">
                <div className="space-y-2 border-t border-border-default pt-4">
                  <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide">{t('scenarios.builder.fillWithAi')}</label>
                  <textarea
                    value={aiPrompt}
                    onChange={e => setAiPrompt(e.target.value)}
                    rows={2}
                    placeholder={t('scenarios.builder.fillPlaceholder')}
                    className="w-full px-3 py-2 text-sm border border-border-secondary rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500"
                  />
                  <FormButton type="button" variant="secondary" onClick={fillFilters} disabled={!aiPrompt.trim()} pending={generating} pendingLabel={t('scenarios.builder.filling')}>
                    {t('scenarios.builder.fillButton')}
                  </FormButton>
                  {fillNote && <p role="status" className="text-xs text-foreground-secondary">{fillNote}</p>}
                </div>
              </RequireAi>
            </div>
          )}

          {generateError && <p className="text-xs text-red-600 dark:text-red-400">{generateError}</p>}
        </div>
      )}

      {(step === 'review_sql' || step === 'dry_run' || step === 'save') && (
        <div className="bg-surface-elevated rounded-xl border border-border-default p-5 max-md:p-4 space-y-4">
          <div>
            <h2 className="text-lg font-bold text-foreground">{t('scenarios.new.reviewTitle')}</h2>
            <p className="text-sm text-foreground-secondary mt-1">
              {t('scenarios.new.reviewHint')}
            </p>
          </div>

          <div className="p-3 bg-surface-secondary rounded-lg border-s-2 border-accent-500">
            <p className="text-[10px] uppercase tracking-wide text-foreground-muted mb-1">
              {t('scenarios.new.explanation')}
            </p>
            <p className="text-sm text-foreground-secondary">{explanation || aiPrompt}</p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
              {t('scenarios.new.sqlLabel')}
            </label>
            <textarea
              value={sql}
              readOnly
              rows={Math.min(20, Math.max(8, sql.split('\n').length + 2))}
              className="w-full px-3 py-2 text-xs font-mono border border-border-secondary rounded-lg bg-surface-secondary text-foreground"
            />
            <p className="text-[10px] text-foreground-muted mt-1">
              {t('scenarios.new.sqlHint')}
            </p>
          </div>

          {validation && (
            <div
              className={`p-3 rounded-lg text-xs ${
                validationOk
                  ? 'bg-green-500/5 text-green-700 dark:text-green-400 border border-green-500/40'
                  : 'bg-red-500/5 text-red-700 dark:text-red-400 border border-red-500/40'
              }`}
            >
              <p className="font-semibold mb-1 inline-flex items-center gap-1">
                {validationOk ? (
                  <>
                    <Check className="w-3.5 h-3.5" /> {t('scenarios.new.safetyPassed')}
                  </>
                ) : (
                  <>
                    <X className="w-3.5 h-3.5" /> {t('scenarios.new.safetyRejected')}
                  </>
                )}
              </p>
              {validationOk && validation.tablesReferenced && (
                <p>
                  {t.rich('scenarios.new.tables', {
                    tables: validation.tablesReferenced.join(', '),
                    code: c => <code dir="ltr" className="font-mono">{c}</code>,
                  })}
                </p>
              )}
              {!validationOk && (
                <p>
                  {t('scenarios.new.reason', { reason: validation.reason ?? '' })} {validation.matched && <code dir="ltr">({validation.matched})</code>}
                </p>
              )}
            </div>
          )}

          {productSql && (
            <div className="pt-3 border-t border-border-default">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide">
                  {t('scenarios.new.productQueryReadOnly')}
                </label>
                <span className="text-[10px] text-foreground-muted">
                  {t.rich('scenarios.new.rendersAs', { token: '{itemsHtml}', code: c => <code dir="ltr" className="font-mono">{c}</code> })}
                </span>
              </div>
              <textarea
                value={productSql}
                readOnly
                rows={Math.min(12, Math.max(4, productSql.split('\n').length + 2))}
                className="w-full px-3 py-2 text-xs font-mono border border-border-secondary rounded-lg bg-surface-secondary text-foreground"
              />
              {productValidation && (
                <div
                  className={`mt-2 p-2 rounded text-[11px] ${
                    productValidation.ok
                      ? 'bg-green-500/5 text-green-700 dark:text-green-400'
                      : 'bg-red-500/5 text-red-700 dark:text-red-400'
                  }`}
                >
                  {productValidation.ok ? (
                    <span className="inline-flex items-center gap-1">
                      <Check className="w-3 h-3" /> {t('scenarios.new.productPassed')}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <X className="w-3 h-3" /> {productValidation.reason}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {generateError && <p className="text-xs text-red-600 dark:text-red-400">{generateError}</p>}

          {dryRunCount !== null && (
            <div className="mt-2 p-4 bg-surface-secondary rounded-lg border border-border-default">
              <p className="text-[10px] uppercase tracking-wide text-foreground-muted mb-2">
                {t('scenarios.new.dryRunResult')}{' '}
                {dryRunElapsedMs !== null && (
                  <span className="text-foreground-muted normal-case">({dryRunElapsedMs}ms)</span>
                )}
              </p>
              <p className="text-3xl font-bold text-foreground tabular-nums">
                {t.rich('scenarios.new.usersMatch', {
                  count: dryRunCount,
                  n: formatNumber(dryRunCount),
                  small: c => <span className="text-sm font-normal text-foreground-muted">{c}</span>,
                })}
              </p>
              {dryRunSample.length > 0 && (
                <div className="mt-3">
                  <p className="text-[10px] text-foreground-muted mb-1">{t('scenarios.new.sampleIds')}</p>
                  <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                    {dryRunSample.map(id => (
                      <span
                        key={id}
                        className="px-2 py-0.5 bg-surface rounded border border-border-default text-foreground-secondary"
                      >
                        {id}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {productSql && dryRunProductCount !== null && (
                <div className="mt-4 pt-4 border-t border-border-default">
                  <p className="text-[10px] uppercase tracking-wide text-foreground-muted mb-2">{t('scenarios.new.productQuery')}</p>
                  <p className="text-2xl font-bold text-foreground tabular-nums">
                    {t.rich('scenarios.new.productsMatch', {
                      count: dryRunProductCount,
                      n: formatNumber(dryRunProductCount),
                      small: c => <span className="text-sm font-normal text-foreground-muted">{c}</span>,
                    })}
                  </p>
                  {dryRunProductSample.length > 0 && (
                    <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {dryRunProductSample.map((p, idx) => (
                        <div
                          key={idx}
                          className="flex items-center gap-2 px-2 py-1.5 bg-surface rounded border border-border-default"
                        >
                          {p.image_url ? (
                            <img
                              src={p.image_url}
                              alt=""
                              className="w-10 h-10 shrink-0 object-cover rounded border border-border-default"
                            />
                          ) : (
                            <div className="w-10 h-10 shrink-0 rounded bg-surface-secondary border border-border-default" />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-foreground truncate" title={p.name}>{p.name}</p>
                            {p.price != null && (
                              <p className="text-[10px] text-foreground-muted">
                                {priceOf(p)}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {!productSql && (
                <div className="mt-4 pt-4 border-t border-border-default">
                  <p className="text-[11px] text-foreground-muted italic">
                    {t('scenarios.new.noProductQuery')}
                  </p>
                </div>
              )}
            </div>
          )}

          {step === 'save' && dryRunCount !== null && (
            <div className="mt-2 pt-4 border-t border-border-default space-y-3">
              <h3 className="text-sm font-bold text-foreground">{t('scenarios.new.nameAndSave')}</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
                    {t('scenarios.new.nameLabel')}
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder={t('scenarios.new.namePlaceholder')}
                    className="w-full px-3 h-control text-sm border border-border-secondary rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
                    {t('scenarios.new.kindLabel')}
                  </label>
                  <input
                    type="text"
                    value={kind}
                    onChange={e => setKind(e.target.value.toLowerCase().replace(/[^a-z0-9_]+/g, '_'))}
                    placeholder={name ? slugify(name) : t('scenarios.new.kindPlaceholder')}
                    className="w-full px-3 h-control text-sm border border-border-secondary rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500"
                  />
                  <p className="text-[10px] text-foreground-muted mt-1">
                    {t('scenarios.new.kindHint')}
                  </p>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-1">
                  {t('scenarios.new.descriptionLabel')}
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  className="w-full px-3 h-control text-sm border border-border-secondary rounded-lg bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500"
                />
              </div>

              <p className="text-[10px] text-foreground-muted">
                {t('scenarios.new.pausedHint')}
              </p>
            </div>
          )}
        </div>
      )}
      </div>
      </LockedFieldset>

      <FormFooter
        lock={draftId ? lock : null}
        autosave={draftId ? autosave.status : undefined}
        discard={draftId ? discardDraft : undefined}
        cancelHref={ap(LIST)}
      >
        {backStep && (
          <FormButton type="button" variant="secondary" onClick={() => setStep(backStep)}>
            {t('scenarios.new.back')}
          </FormButton>
        )}
        <RequireWrite scope="campaigns:write">
          {step !== 'describe' && mode === 'ai' && (
            <RequireAi scope="campaigns:write">
              <FormButton type="button" variant="secondary" onClick={generate} pending={generating} pendingLabel={t('scenarios.new.regenerating')}>
                {t('scenarios.new.regenerate')}
              </FormButton>
            </RequireAi>
          )}
          {(aiPrompt.trim() || draftId) && (
            <FormButton type="button" variant="secondary" onClick={saveAsDraft} disabled={saving}>
              {t('scenarios.new.saveAsDraft')}
            </FormButton>
          )}
          {step === 'describe' && mode === 'filters' ? (
            <FormButton type="button" onClick={reviewQuery}>
              {t('scenarios.builder.reviewQuery')}
            </FormButton>
          ) : step === 'describe' ? (
            <RequireAi
              scope="campaigns:write"
              fallback={<span className="text-xs text-foreground-muted">{t('scenarios.new.aiUnavailable')}</span>}
            >
              <FormButton type="button" onClick={generate} disabled={!aiPrompt.trim()} pending={generating} pendingLabel={t('scenarios.new.generating')}>
                {t('scenarios.new.generate')}
              </FormButton>
            </RequireAi>
          ) : step === 'save' && dryRunCount !== null ? (
            <>
              <FormButton type="button" variant="secondary" onClick={dryRun} pending={dryRunning} pendingLabel={t('scenarios.new.running')}>
                {t('scenarios.new.rerun')}
              </FormButton>
              <FormButton type="button" onClick={save} disabled={!name.trim()} pending={saving} pendingLabel={t('scenarios.new.saving')}>
                {t('scenarios.new.saveScenario')}
              </FormButton>
            </>
          ) : (
            <FormButton type="button" onClick={dryRun} disabled={!validationOk} pending={dryRunning} pendingLabel={t('scenarios.new.running')}>
              {dryRunCount !== null ? t('scenarios.new.rerun') : t('scenarios.new.run')}
            </FormButton>
          )}
        </RequireWrite>
      </FormFooter>
    </div>
  )
}

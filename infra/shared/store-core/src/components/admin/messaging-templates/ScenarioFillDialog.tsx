'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import { Loader2, Sparkles, Undo2, X } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import Toggle from '@/components/ui/Toggle'
import EcomDialogShell from './EcomDialogShell'
import ScenarioFillDiff from './ScenarioFillDiff'
import type { EditorFieldSnapshot, UndoHandle } from '@/lib/ai/scenario-fill-apply'
import type {
  TemplateChannel,
  TemplateImageAspect,
  TemplateMode,
  TemplateScenarioFill,
  TenantContext,
} from '@/lib/ai/template-scenario.schema'
import { CHANNEL_SUPPORTS_IMAGE } from '@/lib/ai/template-scenario.schema'

/** Server shape = TemplateScenarioFill. The endpoint may also return a priceInr for billing visibility
 *  (step 5 of the plan); when present the Apply button prints it. */
type ApiResponse = TemplateScenarioFill & { priceInr?: number }

interface Props {
  open: boolean
  onClose: () => void
  channel: TemplateChannel
  /** Initial mode select value. */
  templateMode: TemplateMode
  tenantContext: TenantContext
  /** Pre-fill snapshot of the editor's fields — drives the diff and the undo. */
  current: EditorFieldSnapshot
  /** Platform-library templates bill the platform tenant at internal pricing; store templates bill
   *  the caller tenant at public pricing. */
  isPlatformLibrary?: boolean
  /** Called with the generated payload when the admin clicks Apply. Return an UndoHandle to show the
   *  10-second Undo bar; return void to just dismiss. The caller is expected to wrap applyScenarioFill
   *  (which owns the setters and returns an UndoHandle). */
  applyFill: (payload: TemplateScenarioFill) => Promise<UndoHandle | void>
  /** Legacy prop — the dialog now always renders in the ecom portal theme (pill + terracotta)
   *  regardless of mount context, since the Portal escapes .ecom-scope and we want one consistent
   *  look in admin + ecom. Kept so existing callers don't need to drop the prop; ignored. */
  theme?: 'admin' | 'ecom'
  /** Admin route by default; the ecom console passes '/api/ecom/ai/template-scenario'
   *  (ownerApi + hasService messaging/documents gate, no admin scope). */
  apiEndpoint?: string
}

const DEFAULT_API_ENDPOINT = '/api/admin/ai/template-scenario'

// EcomDialogShell wraps the portal content in `.ecom-scope`, so border/surface/foreground
// tokens inside the dialog resolve to the ecom portal palette (cream panel, tan borders,
// terracotta accents) even when the host page is admin. The brand terracotta is still
// pinned via Tailwind arbitrary values so the primary button is identical in both apps.
const PRIMARY_CLS = 'inline-flex items-center gap-1.5 rounded-full bg-[#c46a46] hover:bg-[#9f5436] px-5 py-2 max-md:min-h-control text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40'
const SECONDARY_CLS = 'inline-flex items-center rounded-full border border-border-default bg-surface px-5 py-2 max-md:py-1.5 max-md:min-h-control text-sm font-medium text-foreground-secondary hover:bg-surface-secondary hover:text-foreground disabled:opacity-50'
const FIELD_CLS = 'ecom-field w-full rounded-xl border border-border-default bg-surface px-3 py-2 text-sm text-foreground placeholder:text-foreground-muted'

// i18n-keys: admin.customers.templates.mode.*
const MODE_OPTIONS = ['marketing', 'utility', 'authentication', 'transactional']

// i18n-keys: admin.customers.templates.scenario.aspect.*
const ASPECT_OPTIONS = [
  { value: '1:1', key: 'square' },
  { value: '16:9', key: 'wide' },
  { value: '9:16', key: 'tall' },
  { value: '4:5', key: 'portrait' },
]

// i18n-keys: admin.customers.templates.scenario.placeholder.*

const UNDO_WINDOW_MS = 10_000

const MIN_SCENARIO = 3
const MAX_SCENARIO = 500

/** Full "Fill from scenario" flow: form → preview → apply, with a floating Undo bar for 10 s after.
 *  The dialog never touches the editor's fields directly — the parent's `applyFill` wraps
 *  applyScenarioFill and returns the UndoHandle so the Undo bar can roll back. */
export default function ScenarioFillDialog({
  open,
  onClose,
  channel,
  templateMode: initialTemplateMode,
  tenantContext,
  current,
  isPlatformLibrary = false,
  applyFill,
  apiEndpoint = DEFAULT_API_ENDPOINT,
}: Props) {
  const t = useTranslations('admin.customers')
  const primaryCls = PRIMARY_CLS
  const secondaryCls = SECONDARY_CLS
  const [scenarioText, setScenarioText] = useState('')
  const [templateMode, setTemplateMode] = useState<TemplateMode>(initialTemplateMode)
  const supportsImage = CHANNEL_SUPPORTS_IMAGE[channel]
  const [includeImage, setIncludeImage] = useState(false)
  const [imageAspect, setImageAspect] = useState<TemplateImageAspect>('1:1')
  const [phase, setPhase] = useState<'form' | 'preview'>('form')
  const [proposed, setProposed] = useState<ApiResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [undoHandle, setUndoHandle] = useState<UndoHandle | null>(null)

  // Re-seed the mode select when the parent opens the dialog on a different template.
  useEffect(() => {
    if (open) setTemplateMode(initialTemplateMode)
  }, [open, initialTemplateMode])

  const reset = () => {
    setScenarioText('')
    setIncludeImage(false)
    setImageAspect('1:1')
    setPhase('form')
    setProposed(null)
    setError(null)
    setBusy(false)
  }

  const handleClose = () => {
    if (busy) return
    reset()
    onClose()
  }

  const trimmed = scenarioText.trim()
  const canSubmit = trimmed.length >= MIN_SCENARIO && trimmed.length <= MAX_SCENARIO && !busy

  const handleGenerate = async () => {
    if (!canSubmit) return
    setBusy(true)
    setError(null)
    try {
      const r = await fetch(apiEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel,
          scenarioText: trimmed,
          templateMode,
          tenantContext,
          includeImage: includeImage && supportsImage,
          imageAspect,
          isPlatformLibrary,
        }),
      })
      const body = (await r.json().catch(() => ({ error: t('templates.scenario.invalidResponse') }))) as ApiResponse & { error?: string }
      if (!r.ok) throw new Error(body?.error || `HTTP ${r.status}`)
      setProposed(body)
      setPhase('preview')
    } catch (e) {
      setError((e as Error).message || t('templates.scenario.generateFailed'))
    } finally {
      setBusy(false)
    }
  }

  const handleApply = async () => {
    if (!proposed || busy) return
    setBusy(true)
    setError(null)
    try {
      const maybe = await applyFill(proposed)
      reset()
      onClose()
      if (maybe && typeof maybe === 'object' && 'undo' in maybe) {
        setUndoHandle(maybe)
      }
    } catch (e) {
      setError((e as Error).message || t('templates.scenario.applyFailed'))
      setBusy(false)
    }
  }

  const priceLabel = useMemo(() => {
    if (!proposed || proposed.priceInr == null) return null
    const n = Number(proposed.priceInr)
    if (!Number.isFinite(n)) return null
    return `₹${n.toFixed(2)}`
  }, [proposed])

  const applyLabel = priceLabel ? t('templates.scenario.applyPrice', { price: priceLabel }) : t('templates.scenario.apply')

  const footer =
    phase === 'form' ? (
      <>
        <button type="button" onClick={handleClose} disabled={busy} className={secondaryCls}>
          {t('templates.scenario.cancel')}
        </button>
        <button type="button" onClick={handleGenerate} disabled={!canSubmit} className={primaryCls}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {t('templates.scenario.generate')}
        </button>
      </>
    ) : (
      <>
        <button
          type="button"
          onClick={() => {
            setPhase('form')
            setProposed(null)
            setError(null)
          }}
          disabled={busy}
          className={secondaryCls}
        >
          {t('templates.scenario.back')}
        </button>
        <button type="button" onClick={handleApply} disabled={busy} className={primaryCls}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {applyLabel}
        </button>
      </>
    )

  return (
    <>
      <EcomDialogShell
        open={open}
        onClose={handleClose}
        title={t('templates.scenario.title')}
        description={t('templates.scenario.description')}
        footer={footer}
      >
        {phase === 'form' ? (
          <div className="space-y-4">
            <div>
              <label htmlFor="scenario-text" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                {t('templates.scenario.label')}
                <span className="ms-0.5 text-red-500">*</span>
              </label>
              <textarea
                id="scenario-text"
                value={scenarioText}
                onChange={e => setScenarioText(e.target.value.slice(0, MAX_SCENARIO))}
                rows={4}
                placeholder={t(`templates.scenario.placeholder.${channel}`)}
                className={FIELD_CLS}
              />
              <div className="mt-1 flex items-center justify-between text-xs text-foreground-muted">
                <span>{t('templates.scenario.hint')}</span>
                <span>
                  {trimmed.length}/{MAX_SCENARIO}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">{t('templates.scenario.type')}</label>
                <AdminSelect
                  md
                  value={templateMode}
                  onChange={v => setTemplateMode(v as TemplateMode)}
                  options={MODE_OPTIONS.map(value => ({ value, label: t(`templates.mode.${value}`) }))}
                />
              </div>
              {supportsImage && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">{t('templates.scenario.headerImage')}</label>
                  <div className="flex h-control items-center">
                    <Toggle
                      checked={includeImage}
                      onChange={setIncludeImage}
                      label={includeImage ? t('templates.scenario.willGenerate') : t('templates.scenario.textOnly')}
                    />
                  </div>
                </div>
              )}
              {supportsImage && includeImage && (
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">{t('templates.scenario.imageAspect')}</label>
                  <AdminSelect
                    md
                    value={imageAspect}
                    onChange={v => setImageAspect(v as TemplateImageAspect)}
                    options={ASPECT_OPTIONS.map(a => ({ value: a.value, label: t(`templates.scenario.aspect.${a.key}`) }))}
                  />
                </div>
              )}
            </div>

            {error && <p className="text-xs text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">{error}</p>}
          </div>
        ) : (
          proposed && (
            <div className="space-y-3">
              <p className="text-xs text-foreground-muted">
                {t('templates.scenario.review')}
              </p>
              <ScenarioFillDiff channel={channel} current={current} proposed={proposed} />
              {error && <p className="text-xs text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">{error}</p>}
            </div>
          )
        )}
      </EcomDialogShell>
      {undoHandle && (
        <ScenarioFillUndoBar
          handle={undoHandle}
          onDismiss={() => setUndoHandle(null)}
          windowMs={UNDO_WINDOW_MS}
        />
      )}
    </>
  )
}

interface UndoBarProps {
  handle: UndoHandle
  onDismiss: () => void
  windowMs?: number
}

/** Floating 'Scenario applied. Undo?' bar. Auto-dismisses after `windowMs`; clicking Undo invokes
 *  the handle and dismisses immediately. Lives in a portal so it survives the main dialog closing. */
export function ScenarioFillUndoBar({ handle, onDismiss, windowMs = UNDO_WINDOW_MS }: UndoBarProps) {
  const t = useTranslations('admin.customers')
  const [mounted, setMounted] = useState(false)
  const dismissRef = useRef(onDismiss)
  dismissRef.current = onDismiss

  useEffect(() => {
    setMounted(true)
    const timer = setTimeout(() => dismissRef.current(), windowMs)
    return () => clearTimeout(timer)
  }, [windowMs])

  if (!mounted || typeof document === 'undefined') return null

  const handleUndo = () => {
    try {
      handle.undo()
    } catch (err) {
      console.warn('[scenario-fill] undo failed:', err)
    }
    onDismiss()
  }

  return createPortal(
    <div
      role="status"
      aria-live="polite"
      className="animate-fade-in-up fixed bottom-4 end-4 z-[9999] flex items-center gap-3 rounded-lg border border-border-default bg-surface-elevated px-4 py-2.5 shadow-lg"
    >
      <span className="text-sm font-medium text-foreground">{t('templates.scenario.applied')}</span>
      <button
        type="button"
        onClick={handleUndo}
        className="inline-flex items-center gap-1 rounded-md px-2 py-1 max-md:min-h-control text-sm font-semibold text-accent-600 hover:bg-surface-secondary"
      >
        <Undo2 className="h-3.5 w-3.5" />
        {t('templates.scenario.undo')}
      </button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={t('templates.scenario.dismiss')}
        className="control-sm control-icon -me-1 text-foreground-muted hover:bg-surface-secondary hover:text-foreground"
      >
        <X className="h-4 w-4" />
      </button>
    </div>,
    document.body
  )
}

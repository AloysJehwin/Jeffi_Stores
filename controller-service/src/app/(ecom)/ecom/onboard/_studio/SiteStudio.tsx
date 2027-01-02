'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowRight, Check, CloudOff, LayoutTemplate, Loader2, RotateCcw, Sparkles } from 'lucide-react'
import { ChoiceCards } from '../../_ui'
import { onCouponsChanged } from '../../_ui/coupons'
import { Card } from '../../dashboard/_components/Card'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { usePlatformMoney } from '@/hooks/usePlatformMoney'
import { errorCls, noteCls, primaryBtn, secondaryBtn } from '../ui'
import { isAiDown, studioErrorText, studioGet, studioPost, type DesignQuote, type StudioView } from './api'
import { useCouponLine } from './coupon-line'
import { paysHere, themeUnpaid, waitsForPlan } from './pay'
import PayDesign from './PayDesign'
import BriefStep from './BriefStep'
import PlanStep from './PlanStep'
import DirectionsStep from './DirectionsStep'
import BuildStep from './BuildStep'
import SavedDesign from './SavedDesign'
import ThemeGallery, { fetchThemes, type ThemeAvailable } from './ThemeGallery'
import type { StudioAnswers } from '@/lib/site/studio/types'
import { themeOfDirection } from '@/lib/site/themes/catalog'

// The "Your site" step: a ready-made theme, the AI Site Studio (brief → page plan → design direction, paid for here and
// built at once, or saved and built once the plan is paid for owners promised it free; a site already built here is
// previewed and tweaked), or our standard design, free. A new application starts with none chosen. Everything is saved
// server-side (site_studio_sessions), so the owner can leave and come back to the same place; the wizard keeps the
// choice (site.mode; none saved reads as the standard design).

/** The owner's choice; provisioning applies the default theme when 'theme' was picked and none applied. */
export type SiteMode = 'ai' | 'theme' | 'self'

export interface StudioSummary {
  free: 'available' | 'resume' | 'used' | null
  ready: boolean
  pages: number
  style: string | null
  /** The site was made from a ready-made theme. */
  themed: boolean
  /** An AI design saved, to be built once the plan is paid. */
  saved?: boolean
  /** A store's design: the AI's to be paid for here ('here'; 'theme' when a theme was), or paid for ('paid'); unset
   *  when it is built free. */
  pay?: 'here' | 'theme' | 'paid'
  /** The AI is building the site in the background (the wizard's other steps offer a way back to watch it). */
  building?: boolean
  /** The AI is unreachable (a paid design is made as soon as it is back). */
  aiOut?: boolean
  /** What the store sells, for the brief-only fallback build after go-live. */
  description: string
  references: string[]
}

type Phase = 'intro' | 'brief' | 'plan' | 'direction' | 'build'
// i18n-keys: controller.ecom.studio.phase.*
const PHASES: Phase[] = ['brief', 'plan', 'direction', 'build']
const strong = (chunks: ReactNode) => <strong className="font-semibold">{chunks}</strong>

function phaseOf(v: StudioView | null): Phase {
  const s = v?.session
  if (!s) return 'intro'
  if (s.status === 'building' || s.status === 'ready' || s.status === 'failed' || Object.keys(s.pages ?? {}).length) return 'build'
  if (s.direction && (waitsForPlan(v) || v.allowance.designPaid === 'ai')) return 'build'
  if (s.status === 'direction' && s.directions.length) return 'direction'
  if (s.plan) return 'plan'
  return 'brief'
}

const describe = (a: Partial<StudioAnswers>) => [a.sell, a.audience && `For ${a.audience}`, a.mood && `Feel: ${a.mood}`, a.notes].filter(Boolean).join('. ').slice(0, 2000)

/** What the wizard keeps of the studio: the Review row, the draft, and whether a build runs while it is elsewhere. */
export function studioSummary(view: StudioView): StudioSummary {
  const s = view.session
  const a = s?.answers ?? {}
  const paid = view.allowance.designPaid
  return {
    free: view.allowance.free ?? null,
    ready: s?.status === 'ready' && !!s.pages?.['store:home'],
    // As the build step counts them: the plan's pages that are built (the product card is saved beside them).
    pages: (s?.plan?.pages ?? []).filter(p => p.enabled && s?.pages?.[p.key]).length,
    style: s?.direction?.name ?? null,
    themed: !!themeOfDirection(s?.direction),
    saved: !!s?.direction && waitsForPlan(view) && !Object.keys(s.pages ?? {}).length,
    pay: paid === 'ai' ? 'paid' : paysHere(view) ? (paid === 'theme' ? 'theme' : 'here') : undefined,
    building: s?.status === 'building',
    aiOut: view.ai?.available === false,
    description: describe(a),
    references: a.references ?? [],
  }
}

/** The summary after the studio was read again on another step: without a session yet the draft's brief stands, as it
 *  does until Your site loads, and only what is still to be paid for is taken over. */
export function summaryAfter(s: StudioSummary, v: StudioView): StudioSummary {
  const x = studioSummary(v)
  return v.session ? x : { ...s, free: x.free, pay: x.pay, aiOut: x.aiOut }
}

export default function SiteStudio({
  mode,
  onModeChange,
  storeName,
  logoUrl,
  categories,
  onSummary,
  onContinue,
}: {
  /** Null until the owner picks one. */
  mode: SiteMode | null
  onModeChange: (mode: SiteMode) => void
  storeName: string
  logoUrl: string | null
  categories: string[]
  onSummary: (s: StudioSummary) => void
  /** Moves the wizard on while the build keeps running. */
  onContinue?: () => void
}) {
  const t = useTranslations('controller.ecom')
  const { showToast } = useToast()
  const confirm = useConfirm()
  const money = usePlatformMoney()
  const inr = (n: number) => money(Math.round(n), { fractionDigits: 0 })
  const couponLine = useCouponLine()
  const [view, setView] = useState<StudioView | null>(null)
  const quoteRef = useRef<DesignQuote | undefined>(undefined)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>('intro')
  const [busy, setBusy] = useState<string | null>(null)
  const top = useRef<HTMLDivElement>(null)
  const studio = useRef<HTMLDivElement>(null)
  const s = view?.session ?? null
  const built = !!s && Object.keys(s.pages ?? {}).length > 0
  const locked = !!s && (s.status === 'building' || built)
  // Nothing built yet, and the free design waits for the plan's payment: the look is saved instead.
  const waits = waitsForPlan(view) && !locked
  // The AI's design is paid for here; it starts building the moment it is.
  const payHere = paysHere(view)
  const payNeeded = payHere && !locked
  // A design with a price, asked for or paid: Site Builder's own first generation is not offered as free beside it.
  const priced = payHere || !!view?.allowance.designPaid
  const quote = view?.quote
  // Site generation needs Claude through the AI gateway. While it is unreachable the owner carries on without it:
  // standard pages now, Site Builder later. A site already designed here is kept.
  const [aiOff, setAiOff] = useState(false)
  const [checking, setChecking] = useState(false)
  const aiDown = aiOff || view?.ai?.available === false
  // A paid AI design stays the choice while the AI is out: it is made as soon as the AI is back.
  const paidAi = view?.allowance.designPaid === 'ai'
  const offline = aiDown && !built && !paidAi
  const paidWaits = aiDown && paidAi && !built && s?.status !== 'building'
  const autoSkipped = useRef(false)
  // Ready-made themes (ThemeGallery): offered once a style is ready, while that is being asked (undefined), and when it
  // could not be asked (null: the gallery says so and asks again); they need no AI, so they work while it is offline.
  const [themes, setThemes] = useState<ThemeAvailable | null | undefined>(undefined)
  const [gallery, setGallery] = useState(false)
  const fromTheme = themeOfDirection(s?.direction)
  const themed = !!fromTheme
  const themesOffered = !themes || Object.keys(themes).length > 0 || themed
  // Without themes to offer, a theme choice shows as our standard pages (provisioning falls back to them too).
  const shown: SiteMode | null = mode === 'theme' && !themesOffered ? 'self' : mode
  const skip = shown === 'self'
  const showGallery = gallery || (shown === 'theme' && !built && s?.status !== 'building')

  const loadThemes = useCallback(() => {
    setThemes(undefined)
    void fetchThemes().then(setThemes)
  }, [])
  useEffect(loadThemes, [loadThemes])
  // Saved as the owner's choice, so never for a design that is paid for or promised.
  const owed = !!view?.allowance.designPaid || !!s?.free_promised_at || !!s?.free_used_at
  useEffect(() => {
    if (view && !themesOffered && mode === 'theme' && !owed) onModeChange('self')
  }, [view, themesOffered, mode, owed, onModeChange])

  // A site made from a theme shows as the theme choice (once, so "Design with AI instead" can leave it).
  const wasThemed = useRef(false)
  useEffect(() => {
    if (themed && !wasThemed.current && mode === 'ai') onModeChange('theme')
    wasThemed.current = themed
  }, [themed, mode, onModeChange])

  const apply = useCallback((v: StudioView, follow = true) => {
    // Only the studio's load says what the design costs; the other answers keep it.
    if (v.quote) quoteRef.current = v.quote
    const next = { ...v, quote: v.quote ?? quoteRef.current }
    setView(prev => ({ ...next, store: v.store ?? prev?.store }))
    if (follow) setPhase(phaseOf(next))
  }, [])

  // A coupon came or went, here or elsewhere on the page: what the design costs now. One reading at a time, as a coupon
  // field and the listener below may both ask for it.
  const [pricing, setPricing] = useState(false)
  const reading = useRef<Promise<StudioView | null> | null>(null)
  const onPrice = useCallback(() => {
    const read = async () => {
      setPricing(true)
      try {
        const v = await studioGet()
        apply(v, false)
        return v
      } catch (e) {
        showToast(studioErrorText(t, (e as Error).message), 'error')
        return null
      } finally {
        reading.current = null
        setPricing(false)
      }
    }
    return (reading.current ??= read())
  }, [apply, showToast, t])
  useEffect(() => onCouponsChanged(() => void onPrice()), [onPrice])

  // Online payment turned out to be off for this owner: the design is built once the plan is paid instead.
  const payOffline = () => {
    if (!quoteRef.current) return
    quoteRef.current = { ...quoteRef.current, pay: 'ask' }
    setView(v => (v ? { ...v, quote: quoteRef.current } : v))
  }

  useEffect(() => {
    studioGet()
      .then(v => {
        apply(v)
        // The owner came back to watch a running build: straight to it, below the choices.
        if (v.session?.status === 'building') requestAnimationFrame(() => studio.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
      })
      .catch(e => setLoadErr((e as Error).message))
  }, [apply])

  // AI offline: the AI choice moves to a ready-made theme (our standard pages without themes); Check again restores it.
  useEffect(() => {
    if (offline && mode === 'ai') {
      autoSkipped.current = true
      onModeChange(themesOffered ? 'theme' : 'self')
    }
  }, [offline, mode, themesOffered, onModeChange])

  async function checkAgain() {
    setChecking(true)
    try {
      const v = await studioGet({ fresh: true })
      apply(v, false)
      if (v.ai?.available === false) {
        showToast(t('studio.site.aiStillDown'), 'info')
        return
      }
      setAiOff(false)
      if (autoSkipped.current) {
        autoSkipped.current = false
        onModeChange('ai')
      }
      showToast(t('studio.site.aiBack'), 'success')
    } catch (e) {
      showToast(studioErrorText(t, (e as Error).message), 'error')
    } finally {
      setChecking(false)
    }
  }

  const failed = (e: unknown) => (isAiDown(e) ? setAiOff(true) : showToast(studioErrorText(t, (e as Error).message), 'error'))

  useEffect(() => {
    // Until the studio has loaded, the wizard keeps what its draft said (a built site, the brief).
    if (view) onSummary(studioSummary(view))
  }, [view, onSummary])

  const scrollTop = () => top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const go = (p: Phase) => {
    setPhase(p)
    scrollTop()
  }

  async function call(label: string, path: string, body: object = {}, then?: (v: StudioView) => void) {
    setBusy(label)
    try {
      const v = await studioPost(path, body)
      apply(v, false)
      then?.(v)
      return v
    } catch (e) {
      failed(e)
      return null
    } finally {
      setBusy(null)
    }
  }

  const start = () =>
    call('start', 'start', { prefill: { storeName, sell: categories.join(', '), logoUrl } }, () => go('brief'))

  const startOver = async () => {
    const ok = await confirm({
      title: t('studio.site.startOverTitle'),
      message: view?.allowance.free === 'used' ? t('studio.site.startOverUsed') : t('studio.site.startOverFresh'),
      confirmLabel: t('studio.site.startOver'),
      variant: 'danger',
    })
    if (!ok) return
    await call('restart', 'start', { restart: true, prefill: { storeName, sell: categories.join(', '), logoUrl } }, () => go('brief'))
  }

  // A theme left the free generation unused: the AI designs the site from a fresh brief instead.
  const designWithAi = async () => {
    const ok = await confirm({
      title: t('studio.site.designAiTitle'),
      message: payHere ? t('studio.site.designAiPaidMessage') : t('studio.site.designAiMessage'),
      confirmLabel: t('studio.site.designAi'),
      variant: 'danger',
    })
    if (!ok) return
    onModeChange('ai')
    await call('restart', 'start', { restart: true, prefill: { storeName, sell: categories.join(', '), logoUrl } }, () => go('brief'))
  }

  // Each choice's price on a line of its own; until the studio has loaded the price is unknown, and none shows.
  const offer = (line: DesignQuote['ai']) => [t('studio.site.offerPrice', { list: inr(line.listInr), price: inr(line.priceInr) }), couponLine(line)].filter(Boolean).join(' ')
  const paidKind = view?.allowance.designPaid
  const themePrice = paidKind ? t('studio.site.paid') : themeUnpaid(view) && quote ? offer(quote.theme) : null
  const aiPrice = paidKind === 'ai' ? t('studio.site.paid') : payHere && quote ? offer(quote.ai) : null
  // Not payable here (promised free, begun before payment moved here, or abroad while online payment is off): as before.
  const themeDesc = !view || themePrice || s?.free_used_at ? t('studio.site.optionThemeBase') : t('studio.site.optionThemeDesc')
  const aiDesc = !view || aiPrice ? t('studio.site.optionAiBase') : t('studio.site.optionAiDesc')
  const card = (desc: string, price: string | null) => (
    <>
      <span className="block">{desc}</span>
      {price && <span className="mt-2 block text-sm font-semibold text-foreground">{price}</span>}
    </>
  )

  const at = PHASES.indexOf(phase)
  const reachable = (p: Phase) => {
    if (!s) return false
    if (p === 'brief') return true
    if (p === 'plan') return !!s.plan
    if (p === 'direction') return s.directions.length > 0
    return !!s.direction
  }

  return (
    <div className="scroll-mt-20 space-y-4" ref={top}>
      <ChoiceCards<'ai' | 'theme' | 'self'>
        ariaLabel={t('studio.site.chooseLabel')}
        columns={themesOffered ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'}
        value={shown}
        onChange={v => {
          autoSkipped.current = false
          onModeChange(v)
        }}
        options={[
          ...(themesOffered
            ? [
                {
                  value: 'theme' as const,
                  label: t('studio.site.optionTheme'),
                  description: card(themeDesc, themePrice),
                },
              ]
            : []),
          {
            value: 'ai',
            label: t('studio.site.optionAi'),
            description: offline ? t('studio.site.optionAiOffline') : card(aiDesc, aiPrice),
            disabled: offline,
          },
          { value: 'self', label: t('studio.site.optionStandard'), description: card(t('studio.site.optionStandardDesc'), t('studio.site.free')) },
        ]}
      />
      {offline && (
        <div role="status" className={`${noteCls} org-blush flex flex-col gap-3 sm:flex-row sm:items-center`}>
          <CloudOff className="h-5 w-5 shrink-0 org-ink-soft" aria-hidden />
          <p className="min-w-0 flex-1 text-foreground">
            {themesOffered
              ? t.rich(priced ? 'studio.site.offlineWithThemesBase' : 'studio.site.offlineWithThemes', { b: strong })
              : t.rich(priced ? 'studio.site.offlineNoThemesBase' : 'studio.site.offlineNoThemes', { b: strong })}
          </p>
          <button type="button" onClick={checkAgain} disabled={checking} className={`${secondaryBtn} max-sm:w-full`}>
            {checking ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />} {t('studio.site.checkAgain')}
          </button>
        </div>
      )}
      {!!shown && !skip && (!offline || shown === 'theme') && (
        <div ref={studio} className="scroll-mt-20">
        <Card className="max-sm:px-4">
          {aiDown && !showGallery && (
            <p role="status" className={`${noteCls} bg-surface-elevated mb-5 flex items-center gap-2 text-foreground`}>
              <CloudOff className="h-4 w-4 shrink-0 org-ink-soft" aria-hidden /> {paidWaits ? t('studio.site.paidAiOut') : t('studio.site.aiChangesDown')}
            </p>
          )}
          {loadErr ? (
            <p role="alert" className={`break-words text-sm ${errorCls}`}>{studioErrorText(t, loadErr)}</p>
          ) : !view || (showGallery && themes === undefined) ? (
            <div className="flex items-center gap-2 py-8 text-sm text-foreground-secondary">
              <Loader2 className="h-4 w-4 animate-spin" /> {t('studio.site.opening')}
            </div>
          ) : showGallery ? (
            <ThemeGallery
              name={s?.brief?.storeName || storeName || t('studio.site.yourStore')}
              view={view}
              available={themes ?? null}
              pricing={pricing}
              onPrice={onPrice}
              onView={v => apply(v, false)}
              onApplied={(v, label) => {
                apply(v)
                setGallery(false)
                onModeChange('theme')
                scrollTop()
                showToast(t('studio.site.appliedToast', { theme: label }), 'success')
              }}
              onCancel={built ? () => setGallery(false) : undefined}
              onRetry={loadThemes}
            />
          ) : phase === 'intro' || !s ? (
            <div className="flex flex-col items-start gap-4 py-2 motion-safe:animate-fade-in-up sm:flex-row sm:items-center">
              <span className="org-blush inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl">
                <Sparkles className="h-7 w-7 org-ink-soft" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-xl font-black text-foreground">{t('studio.site.introTitle')}</h3>
                <p className="mt-1 text-sm text-foreground-secondary">
                  {payHere ? t('studio.site.introBodyPaid') : t('studio.site.introBody')}
                </p>
              </div>
              <button type="button" onClick={start} disabled={!!busy} className={`${primaryBtn} max-sm:w-full`}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {t('studio.site.start')} <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <>
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3 max-md:gap-y-4">
                {fromTheme ? (
                  <p className="min-w-0 break-words text-sm text-foreground-secondary">
                    {t.rich('studio.site.wears', {
                      theme: s.direction?.name ?? '',
                      b: chunks => <span className="font-semibold text-foreground">{chunks}</span>,
                    })}
                  </p>
                ) : (
                <ol className="flex flex-wrap items-center gap-1.5 max-md:gap-x-3 max-md:gap-y-2.5" aria-label={t('studio.site.stepsLabel')}>
                  {/* On phones the steps are numbers, the current one with its name: one line in every language. */}
                  {PHASES.map((id, i) => {
                    const on = id === phase
                    const done = i < at
                    return (
                      <li key={id} className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!reachable(id) || on || !!busy}
                          onClick={() => go(id)}
                          aria-current={on ? 'step' : undefined}
                          className={`ecom-focus inline-flex items-center gap-1.5 rounded-full px-3 py-1 max-md:relative max-md:hit-44 text-xs font-semibold transition-colors ${on ? 'ecom-sel' : done ? 'org-mist text-foreground hover:bg-[var(--org-mist-deep)]' : 'text-foreground-muted'} disabled:cursor-default`}
                        >
                          {done && <Check className="h-3 w-3" strokeWidth={3} />}
                          <span aria-hidden className="md:hidden">{i + 1}</span>
                          <span className={on ? undefined : 'max-md:sr-only'}>{t(`studio.phase.${id === 'build' && waits ? 'saved' : id}`)}</span>
                        </button>
                        {i < PHASES.length - 1 && <span className={`h-px w-3 transition-colors duration-500 max-md:hidden ${done ? 'bg-[var(--org-coral)]' : 'bg-border-default'}`} aria-hidden />}
                      </li>
                    )
                  })}
                </ol>
                )}
                {fromTheme || (shown === 'theme' && built) ? (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 max-md:gap-y-4">
                    <button type="button" onClick={() => setGallery(true)} disabled={!!busy || s.status === 'building'} className="ecom-focus inline-flex items-center gap-1 text-xs font-medium text-foreground-muted hover:text-foreground disabled:opacity-40 max-md:relative max-md:hit-44">
                      <LayoutTemplate className="h-3.5 w-3.5" /> {fromTheme ? t('studio.themes.change') : t('studio.themes.browse')}
                    </button>
                    {fromTheme && view.allowance.free !== 'used' ? (
                      <button type="button" onClick={designWithAi} disabled={!!busy || s.status === 'building' || aiDown} className="ecom-focus inline-flex items-center gap-1 text-xs font-medium text-foreground-muted hover:text-foreground disabled:opacity-40 max-md:relative max-md:hit-44">
                        <Sparkles className="h-3.5 w-3.5" /> {t('studio.site.designInstead')}
                      </button>
                    ) : !fromTheme && (s.plan || s.free_used_at) ? (
                      <button type="button" onClick={startOver} disabled={!!busy || s.status === 'building'} className="ecom-focus inline-flex items-center gap-1 text-xs font-medium text-foreground-muted hover:text-foreground disabled:opacity-40 max-md:relative max-md:hit-44">
                        <RotateCcw className="h-3.5 w-3.5" /> {t('studio.site.startOver')}
                      </button>
                    ) : null}
                  </div>
                ) : (
                  (s.plan || s.free_used_at) && (
                    <button type="button" onClick={startOver} disabled={!!busy || s.status === 'building'} className="ecom-focus inline-flex items-center gap-1 text-xs font-medium text-foreground-muted hover:text-foreground disabled:opacity-40 max-md:relative max-md:hit-44">
                      <RotateCcw className="h-3.5 w-3.5" /> {t('studio.site.startOver')}
                    </button>
                  )
                )}
              </div>

              {/* A CSS fade, not a held-back slide: the build step must mount at once. */}
              <div key={phase} className="motion-safe:animate-fade-in-up" style={{ animationDuration: '400ms' }}>
                {phase === 'brief' && (
                  <BriefStep
                    answers={s.answers}
                    logoUrl={logoUrl}
                    storeName={s.brief?.storeName || storeName || t('studio.site.yourStore')}
                    finishing={busy === 'finish'}
                    copy={s.answers.country ? { sell: { placeholder: t('studio.brief.abroad.sell') }, audience: { placeholder: t('studio.brief.abroad.audience') }, notes: { placeholder: t('studio.brief.abroad.notes') } } : undefined}
                    onSave={a => void studioPost('answer', { answers: a }).catch(() => {})}
                    onHelp={async (key, a) => {
                      try {
                        const r = await studioPost<{ suggestion: string; allowance: StudioView['allowance'] }>('answer', { answers: a, help: key })
                        setView(v => (v ? { ...v, allowance: r.allowance } : v))
                        return r.suggestion
                      } catch (e) {
                        failed(e)
                        return null
                      }
                    }}
                    onFinish={a => {
                      if (locked) {
                        go(s.plan ? 'plan' : 'brief')
                        return
                      }
                      void call('finish', 'answer', { answers: a, finish: true }, () => go('plan'))
                    }}
                  />
                )}

                {phase === 'plan' && s.plan && (
                  <PlanStep
                    plan={s.plan}
                    references={s.brief?.references ?? []}
                    locked={locked}
                    busy={busy === 'directions'}
                    onToggle={(key, on) => void call('toggle', 'plan', { enabled: { [key]: on } })}
                    onBack={() => go('brief')}
                    nextLabel={s.directions.length ? t('studio.site.seeLooks') : t('studio.site.chooseLook')}
                    onNext={() => {
                      if (s.directions.length || locked) go(locked && !s.directions.length ? 'build' : 'direction')
                      else void call('directions', 'directions', { action: 'generate' }, () => go('direction'))
                    }}
                  />
                )}

                {phase === 'direction' && (
                  <DirectionsStep
                    directions={s.directions}
                    chosenId={s.direction?.id ?? null}
                    storeName={s.brief?.storeName || storeName || t('studio.site.yourStore')}
                    locked={locked}
                    onChoose={async i => void (await call('choose', 'choose', { index: i }))}
                    onShuffle={async i => void (await call('shuffle', 'directions', { action: 'shuffle', index: i }))}
                    onNew={async (i, ask) => void (await call('new', 'directions', { action: 'new', index: i, ask }))}
                    onAsk={async ask => void (await call('ask', 'directions', { action: 'generate', ask }))}
                    onBack={() => go('plan')}
                    footer={
                      <BuildButton
                        free={view.allowance.free}
                        paid={view.allowance.designPaid === 'ai'}
                        chosen={!!s.direction}
                        built={locked}
                        waits={waits}
                        pay={payNeeded}
                        onBuild={() => go('build')}
                      />
                    }
                  />
                )}

                {phase === 'build' && waits && s.direction && (
                  <SavedDesign
                    session={s}
                    storeName={s.brief?.storeName || storeName || t('studio.site.yourStore')}
                    onBack={() => go('direction')}
                    onContinue={onContinue}
                    onThemes={themesOffered ? () => onModeChange('theme') : undefined}
                  />
                )}

                {phase === 'build' && payNeeded && s.direction && quote && (
                  <PayDesign
                    session={s}
                    quote={quote}
                    storeName={s.brief?.storeName || storeName || t('studio.site.yourStore')}
                    pricing={pricing}
                    onPrice={onPrice}
                    onPaid={v => {
                      apply(v, false)
                      go('build')
                    }}
                    onBack={() => go('direction')}
                    onSelf={() => onModeChange('self')}
                    onTheme={paidKind === 'theme' ? () => onModeChange('theme') : undefined}
                    onOffline={payOffline}
                  />
                )}

                {phase === 'build' && !waits && !payNeeded && (
                  <BuildStep
                    view={view}
                    onView={v => apply(v, false)}
                    aiDown={aiDown}
                    // A build begun, or paid for and not started here (the AI was out when the payment came).
                    autoStart={!aiDown && s.status !== 'building' && s.status !== 'ready' && !Object.keys(s.pages ?? {}).length && (view.allowance.free === 'resume' || (view.allowance.free === 'available' && view.allowance.designPaid === 'ai'))}
                    onBack={() => go('direction')}
                    onContinue={onContinue}
                    onAiDown={() => setAiOff(true)}
                  />
                )}
              </div>
            </>
          )}
        </Card>
        </div>
      )}
      {shown === 'ai' && !aiDown && s && phase !== 'build' && phase !== 'intro' && (payHere || waitsForPlan(view)) && (
        <p className={`${noteCls} org-chrome text-foreground-secondary`}>
          {payHere ? t('studio.site.continueLaterPaid') : t('studio.site.continueLater')}
        </p>
      )}
    </div>
  )
}

function BuildButton({ free, paid, chosen, built, waits, pay, onBuild }: { free: 'available' | 'resume' | 'used'; paid: boolean; chosen: boolean; built: boolean; waits: boolean; pay: boolean; onBuild: () => void }) {
  const t = useTranslations('controller.ecom')
  if (built)
    return (
      <button type="button" onClick={onBuild} className={primaryBtn}>
        {t('studio.site.seeSite')} <ArrowRight className="h-4 w-4" />
      </button>
    )
  if (free === 'used')
    return <p className="max-w-sm text-end text-xs text-foreground-muted">{paid ? t('studio.paidUsed') : t('studio.freeUsed')}</p>
  return (
    <button type="button" onClick={onBuild} disabled={!chosen} className={primaryBtn} title={chosen ? undefined : t('studio.site.pickFirst')}>
      {waits ? <Check className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
      {waits ? t('studio.saved.save') : pay ? t('studio.pay.next') : t('studio.build.continueBuilding')}
    </button>
  )
}


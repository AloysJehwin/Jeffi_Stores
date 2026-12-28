'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowRight, Check, CloudOff, Loader2, RotateCcw, Sparkles, Wallet } from 'lucide-react'
import { Card } from '../../../dashboard/_components/Card'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { errorCls, noteCls, primaryBtn, secondaryBtn } from '../../ui'
import { isAiDown, studioErrorText, studioGet, studioPost, type StudioError, type StudioView } from '../../_studio/api'
import BriefStep, { type BriefCopy } from '../../_studio/BriefStep'
import PlanStep from '../../_studio/PlanStep'
import DirectionsStep from '../../_studio/DirectionsStep'
import BuildStep from '../../_studio/BuildStep'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import { showcasePrice } from '../../../dashboard/showcase/hosting-text'
import type { PictureDesk } from './usePictureDesk'
import { forward, fromStart } from '@/lib/shared/reading-direction'

// The AI Site Studio for a Showcase (product 'showcase'): the store's studio steps (brief, plan, look, build with
// preview, drag-and-drop arranging, content editing and AI changes) worded for a business's one page. The first design
// is free; another (after starting over, or "Design this page again") is a redesign for a flat price from the wallet,
// shown before it starts. The studio's API calls carry ?product=showcase (onboard/_studio/api.ts studioProduct).

type Phase = 'intro' | 'brief' | 'plan' | 'direction' | 'build'
const PHASES: Exclude<Phase, 'intro'>[] = ['brief', 'plan', 'direction', 'build']

function phaseOf(v: StudioView | null): Phase {
  const s = v?.session
  if (!s) return 'intro'
  if (s.status === 'building' || s.status === 'ready' || s.status === 'failed' || Object.keys(s.pages ?? {}).length) return 'build'
  if (s.status === 'direction' && s.directions.length) return 'direction'
  if (s.plan) return 'plan'
  return 'brief'
}

export default function ShowcaseStudio({
  businessName,
  logoUrl,
  hasContent,
  pictures,
  onView,
}: {
  businessName: string
  logoUrl: string | null
  /** The owner added services, work, reviews, numbers or questions (their sections show only then). */
  hasContent: boolean
  /** Changes the page's pictures from its preview. */
  pictures: PictureDesk
  /** Every new state of the studio, so the page around it knows when the page is ready to publish. */
  onView?: (v: StudioView) => void
}) {
  const t = useTranslations('controller.ecom')
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [view, setView] = useState<StudioView | null>(null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>('intro')
  const [busy, setBusy] = useState<string | null>(null)
  const [aiOff, setAiOff] = useState(false)
  const [checking, setChecking] = useState(false)
  const [walletLow, setWalletLow] = useState<{ message: string; topUpUrl: string | null } | null>(null)
  // A paid generation the owner confirmed: the build step starts it once, then this is cleared.
  const [paidStart, setPaidStart] = useState(false)
  const top = useRef<HTMLDivElement>(null)
  const low = useRef<HTMLDivElement>(null)
  const stepper = useRef<HTMLOListElement>(null)
  const report = useRef(onView)
  report.current = onView

  const s = view?.session ?? null
  const built = !!s && Object.keys(s.pages ?? {}).length > 0
  const locked = !!s && (s.status === 'building' || built)
  const aiDown = aiOff || view?.ai?.available === false
  const paid = view?.allowance.paid ?? null
  const price = paid ? showcasePrice(paid.priceInr) : ''
  const strong = (chunks: ReactNode) => <strong className="font-semibold">{chunks}</strong>
  const copy: BriefCopy = {
    sell: { title: t('showcase.studio.brief.sellTitle'), hint: t('showcase.studio.brief.sellHint'), placeholder: t('showcase.studio.brief.sellPlaceholder') },
    audience: { title: t('showcase.studio.brief.audienceTitle'), hint: t('showcase.studio.brief.audienceHint'), placeholder: t('showcase.studio.brief.audiencePlaceholder') },
    notes: { hint: t('showcase.studio.brief.notesHint'), placeholder: t('showcase.studio.brief.notesPlaceholder') },
    finish: t('showcase.studio.brief.finish'),
    finishing: t('showcase.studio.brief.finishing'),
  }
  // The free design is held back: another of the owner's sites was never paid for.
  const freeBlocked = !!view?.allowance.freeBlocked

  const apply = useCallback((v: StudioView, follow = true) => {
    setView(prev => ({ ...v, site: v.site ?? prev?.site, ai: v.ai ?? prev?.ai }))
    if (follow) setPhase(phaseOf(v))
    report.current?.(v)
  }, [])

  useEffect(() => {
    studioGet()
      .then(v => apply(v))
      .catch(e => setLoadErr((e as Error).message))
  }, [apply])

  useEffect(() => {
    if (phase !== 'build' || !paidStart) return
    const timer = setTimeout(() => setPaidStart(false), 0)
    return () => clearTimeout(timer)
  }, [phase, paidStart])

  // The top-up note sits above the studio: bring it into view from the button that asked.
  useEffect(() => {
    if (walletLow) low.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [walletLow])

  // A stepper scrolled sideways keeps the current step in view.
  useEffect(() => {
    const ol = stepper.current
    const on = ol?.querySelector<HTMLElement>('[aria-current="step"]')
    if (ol && on) ol.scrollLeft = forward(ol) * Math.max(0, fromStart(ol, on) + on.offsetWidth + 4 - ol.clientWidth)
  }, [phase])

  const go = (p: Phase) => {
    setPhase(p)
    top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const failed = (e: unknown) => (isAiDown(e) ? setAiOff(true) : showToast(studioErrorText(t, (e as Error).message), 'error'))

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

  async function checkAgain() {
    setChecking(true)
    try {
      const v = await studioGet({ fresh: true })
      apply(v, false)
      if (v.ai?.available === false) showToast(t('showcase.studio.stillDown'), 'info')
      else {
        setAiOff(false)
        showToast(t('showcase.studio.backAgain'), 'success')
      }
    } catch (e) {
      showToast(studioErrorText(t, (e as Error).message), 'error')
    } finally {
      setChecking(false)
    }
  }

  const startOver = async () => {
    const ok = await confirm({
      title: t('showcase.studio.startOverTitle'),
      message: paid ? t('showcase.studio.startOverPaid', { price }) : view?.allowance.free === 'used' ? t('showcase.studio.startOverUsed') : t('showcase.studio.startOverFree'),
      confirmLabel: t('showcase.studio.startOver'),
      variant: 'danger',
    })
    if (!ok) return
    await call('restart', 'start', { restart: true }, () => go('brief'))
  }

  const onWalletLow = useCallback((e: StudioError) => {
    const url = typeof e.data?.topUpUrl === 'string' ? e.data.topUpUrl : null
    setWalletLow({ message: e.message, topUpUrl: url })
  }, [])

  const at = PHASES.indexOf(phase as Exclude<Phase, 'intro'>)
  const reachable = (p: Phase) => {
    if (!s) return false
    if (p === 'brief') return true
    if (p === 'plan') return !!s.plan
    if (p === 'direction') return s.directions.length > 0
    return !!s.direction
  }

  const buildButton = (() => {
    if (!s) return null
    if (locked)
      return (
        <button type="button" onClick={() => go('build')} className={primaryBtn}>
          {t('showcase.studio.seePage')} <ArrowRight className="h-4 w-4" />
        </button>
      )
    if (paid)
      return (
        <div className="flex flex-col items-end gap-1.5">
          <button
            type="button"
            disabled={!s.direction}
            className={primaryBtn}
            title={s.direction ? undefined : t('showcase.studio.pickLook')}
            onClick={async () => {
              const ok = await confirm({ title: t('showcase.studio.confirmTitle'), message: t('showcase.studio.confirmMessage', { price }), confirmLabel: t('showcase.studio.designPaid', { price }) })
              if (!ok) return
              setWalletLow(null)
              setPaidStart(true)
              go('build')
            }}
          >
            <Sparkles className="h-4 w-4" /> {t('showcase.studio.designPaid', { price })}
          </button>
          <span className="text-xs text-foreground-muted">{t('showcase.studio.redesignCost', { price })}</span>
        </div>
      )
    return (
      <button type="button" onClick={() => go('build')} disabled={!s.direction} className={primaryBtn} title={s.direction ? undefined : t('showcase.studio.pickLook')}>
        <Sparkles className="h-4 w-4" />
        {view?.allowance.free === 'resume' ? t('showcase.studio.continueFree') : t('showcase.studio.designFree')}
      </button>
    )
  })()

  const autoStart =
    !!s &&
    !aiDown &&
    s.status !== 'building' &&
    (paid ? paidStart : s.status !== 'ready' && !s.pages?.[SHOWCASE_PAGE_KEY] && view?.allowance.free !== 'used')

  return (
    <div className="space-y-4" ref={top}>
      {aiDown && !built && (
        <div role="status" className={`${noteCls} org-peach flex flex-col gap-3 sm:flex-row sm:items-center`}>
          <CloudOff className="h-5 w-5 shrink-0 org-brown" aria-hidden />
          <p className="min-w-0 flex-1 text-foreground">
            {t.rich('showcase.studio.aiDown', { strong })}
          </p>
          <button type="button" onClick={checkAgain} disabled={checking} className={`${secondaryBtn} max-sm:w-full`}>
            {checking ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />} {t('showcase.studio.checkAgain')}
          </button>
        </div>
      )}
      {walletLow && (
        <div ref={low} role="alert" className={`${noteCls} org-peach flex flex-col gap-3 sm:flex-row sm:items-center`}>
          <Wallet className="h-5 w-5 shrink-0 org-brown" aria-hidden />
          <p className="min-w-0 flex-1 break-words text-foreground">{walletLow.message}</p>
          {walletLow.topUpUrl && (
            <a href={walletLow.topUpUrl} className={`${primaryBtn} max-sm:w-full`}>
              {t('showcase.studio.addMoney')}
            </a>
          )}
          <button type="button" onClick={() => setWalletLow(null)} className="ecom-focus min-h-11 text-xs font-medium text-foreground-muted hover:text-foreground md:min-h-9">
            {t('showcase.studio.dismiss')}
          </button>
        </div>
      )}
      <Card className="max-sm:px-4">
        {aiDown && built && (
          <p role="status" className={`${noteCls} org-peach mb-5 flex items-center gap-2 text-foreground`}>
            <CloudOff className="h-4 w-4 shrink-0 org-brown" aria-hidden /> {t('showcase.studio.changesDown')}
          </p>
        )}
        {freeBlocked && s?.status !== 'building' && (
          <p role="status" className={`${noteCls} org-peach mb-5 flex items-start gap-2 text-foreground`}>
            <Wallet className="mt-0.5 h-4 w-4 shrink-0 org-brown" aria-hidden />
            <span className="min-w-0">
              {paid ? t.rich('showcase.studio.freeBlockedPrice', { strong, price }) : t.rich('showcase.studio.freeBlocked', { strong })}
            </span>
          </p>
        )}
        {loadErr ? (
          <p role="alert" className={`break-words text-sm ${errorCls}`}>{studioErrorText(t, loadErr)}</p>
        ) : !view ? (
          <div className="flex items-center gap-2 py-8 text-sm text-foreground-secondary">
            <Loader2 className="h-4 w-4 animate-spin" /> {t('showcase.studio.opening')}
          </div>
        ) : phase === 'intro' || !s ? (
          <div className="flex flex-col items-start gap-4 py-2 motion-safe:animate-fade-in-up sm:flex-row sm:items-center">
            <span className="org-peach inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl max-md:rounded-xl">
              <Sparkles className="h-7 w-7 org-brown" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-xl font-black text-foreground">{t('showcase.studio.introTitle')}</h3>
              <p className="mt-1 text-sm text-foreground-secondary">
                {t('showcase.studio.introBody')}
                {freeBlocked ? '' : ` ${t('showcase.studio.firstFree')}`}
              </p>
            </div>
            <button type="button" onClick={() => void call('start', 'start', {}, () => go('brief'))} disabled={!!busy || aiDown} className={`${primaryBtn} max-sm:w-full`}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {t('showcase.studio.start')} <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <>
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3 max-md:gap-y-4">
              {/* One line, never wrapped (a wrap left a connector dangling): it scrolls sideways if a phone is too narrow. On phones its padding gives the steps' tap areas room, and the steps are numbers, the current one with its name. */}
              <ol ref={stepper} className="ecom-scroll-x relative -m-1 flex min-w-0 items-center gap-1 overflow-x-auto p-1 sm:gap-1.5 max-md:gap-x-3 max-md:-my-2.5 max-md:py-2.5" aria-label={t('showcase.studio.stepsAria')}>
                {/* i18n-keys: controller.ecom.showcase.studio.phase.* */}
                {PHASES.map((id, i) => {
                  const on = id === phase
                  const done = i < at
                  return (
                    <li key={id} className="flex shrink-0 items-center gap-1 sm:gap-1.5">
                      <button
                        type="button"
                        disabled={!reachable(id) || on || !!busy}
                        onClick={() => go(id)}
                        aria-current={on ? 'step' : undefined}
                        className={`ecom-focus inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 max-md:relative max-md:hit-44 text-xs font-semibold transition-colors sm:gap-1.5 sm:px-3 ${on ? 'ecom-sel' : done ? 'org-sand text-foreground hover:bg-[var(--org-sand-deep)]' : 'text-foreground-muted'} disabled:cursor-default`}
                      >
                        {done && <Check className="h-3 w-3" strokeWidth={3} />}
                        <span aria-hidden className="md:hidden">{i + 1}</span>
                        <span className={on ? undefined : 'max-md:sr-only'}>{t(`showcase.studio.phase.${id}`)}</span>
                      </button>
                      {i < PHASES.length - 1 && <span className={`h-px w-2 transition-colors duration-500 sm:w-3 max-md:hidden ${done ? 'bg-[var(--org-gold)]' : 'bg-border-default'}`} aria-hidden />}
                    </li>
                  )
                })}
              </ol>
              {(s.plan || s.free_used_at) && (
                <button type="button" onClick={startOver} disabled={!!busy || s.status === 'building'} className="ecom-focus inline-flex items-center gap-1 text-xs font-medium text-foreground-muted hover:text-foreground disabled:opacity-40 max-md:relative max-md:hit-44">
                  <RotateCcw className="h-3.5 w-3.5" /> {t('showcase.studio.startOver')}
                </button>
              )}
            </div>

            {/* A CSS fade, not a held-back slide: a paid redesign's start flag is cleared a tick after the build step opens. */}
            <div key={phase} className="motion-safe:animate-fade-in-up" style={{ animationDuration: '400ms' }}>
              {phase === 'brief' && (
                <BriefStep
                  answers={s.answers}
                  logoUrl={logoUrl}
                  storeName={s.brief?.storeName || businessName || t('showcase.yourBusiness')}
                  finishing={busy === 'finish'}
                  copy={copy}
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
                    if (locked) return go(s.plan ? 'plan' : 'brief')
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
                  subject="business"
                  onToggle={(key, on) => void call('toggle', 'plan', { enabled: { [key]: on } })}
                  onBack={() => go('brief')}
                  nextLabel={s.directions.length ? t('showcase.studio.seeLooks') : t('showcase.studio.chooseLook')}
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
                  storeName={s.brief?.storeName || businessName || t('showcase.yourBusiness')}
                  locked={locked}
                  onChoose={async i => void (await call('choose', 'choose', { index: i }))}
                  onShuffle={async i => void (await call('shuffle', 'directions', { action: 'shuffle', index: i }))}
                  onNew={async (i, ask) => void (await call('new', 'directions', { action: 'new', index: i, ask }))}
                  onAsk={async ask => void (await call('ask', 'directions', { action: 'generate', ask }))}
                  onBack={() => go('plan')}
                  footer={buildButton}
                />
              )}

              {phase === 'build' && (
                <>
                  {!hasContent && (
                    <p className={`${noteCls} org-chrome mb-4 text-foreground-secondary`}>
                      {t('showcase.studio.hiddenSections')}
                    </p>
                  )}
                  <BuildStep
                    view={view}
                    onView={v => apply(v, false)}
                    aiDown={aiDown}
                    autoStart={autoStart}
                    onBack={() => go('direction')}
                    onAiDown={() => setAiOff(true)}
                    onWalletLow={onWalletLow}
                    pictures={pictures}
                  />
                </>
              )}
            </div>
          </>
        )}
      </Card>
    </div>
  )
}

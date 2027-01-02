'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { motion, useReducedMotion } from 'motion/react'
import {
  Building2,
  ClipboardList,
  CreditCard,
  FileText,
  ImageIcon,
  Landmark,
  LayoutGrid,
  ListChecks,
  Loader2,
  Rocket,
  Sparkles,
  Store,
  Warehouse,
  type LucideIcon,
} from 'lucide-react'
import ConsoleFrame, { ConsoleBrand, ConsoleOwner } from '../dashboard/_components/ConsoleFrame'
import { Zari } from '../_ui/motion'
import { EASE, PopCheck, useStartAtTop } from './fx'
import type { RailStep, StepIconKey } from './steps'

const FILL = { backgroundImage: 'linear-gradient(180deg, var(--org-burgundy), var(--org-gold))' }

const ICONS: Record<StepIconKey, LucideIcon> = {
  plan: ClipboardList,
  store: Store,
  business: Building2,
  gst: FileText,
  warehouse: Warehouse,
  bank: Landmark,
  branding: ImageIcon,
  site: Sparkles,
  review: ListChecks,
  payment: CreditCard,
  setup: Rocket,
  services: LayoutGrid,
  workspace: Building2,
}

/**
 * The dashboard's console frame for onboarding: the rail lists the steps (finished ones, and any up to `reachable`, are
 * links when `onSelect` is given) and, on mobile, the bar under the site's own says which step this is and opens the list.
 */
export default function OnboardShell({
  owner,
  heading,
  subheading,
  steps,
  current,
  groupTitle,
  onSelect,
  reachable,
  saving = false,
  children,
}: {
  owner: { email: string; name: string | null }
  heading: string
  subheading?: string
  steps: readonly RailStep[]
  /** Index of the current step; steps.length marks every step done. */
  current: number
  groupTitle?: string
  onSelect?: (index: number) => void
  /** The furthest step reached: steps up to it link back and forward, past the current one. */
  reachable?: number
  saving?: boolean
  children: ReactNode
}) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  useStartAtTop(current)
  const total = steps.length
  const at = Math.min(current, total - 1)
  const grow = reduce ? { duration: 0 } : { duration: 0.6, ease: EASE }

  const rail = (close: () => void, drawer = false) => (
    <div className="flex flex-col h-full">
      {/* Beside the page the site's top bar has the brand; the drawer covers that bar. */}
      {drawer && <ConsoleBrand />}

      {/* Sits where the dashboard's store switcher does. */}
      <div className="relative mb-6 flex items-center gap-3 overflow-hidden rounded-xl border border-border-default bg-surface-elevated px-3 py-2.5">
        <Zari className="absolute inset-x-0 top-0" />
        <span className="inline-flex shrink-0 items-center justify-center w-7 h-7 rounded-lg org-peach org-brown">
          <Rocket className="w-3.5 h-3.5" />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block truncate text-sm font-semibold text-foreground" title={heading}>{heading}</span>
          {subheading && subheading !== heading && <span className="block truncate text-[11px] text-foreground-muted" title={subheading}>{subheading}</span>}
        </span>
      </div>

      <nav aria-label={t('onboard.shell.stepsAria')} className="-mx-1 flex-1 overflow-y-auto px-1 py-1">
        <div className="px-3 mb-1.5 text-[11px] font-semibold text-foreground-muted">{groupTitle ?? t('onboard.shell.storeSetup')}</div>
        <div className="relative">
          {/* The thread behind the dots fills as steps are finished; it runs from the first dot's middle to the last's. */}
          {total > 1 && (
            <span aria-hidden className="pointer-events-none absolute bottom-5 start-[25px] top-5 w-0.5 rounded-full bg-[var(--org-sand-deep)]">
              <motion.span className="absolute inset-0 origin-top rounded-full" style={FILL} initial={{ scaleY: 0 }} animate={{ scaleY: at / (total - 1) }} transition={grow} />
            </span>
          )}
          <ol className="space-y-0.5">
            {steps.map((s, i) => {
              const done = i < current
              const linked = !!onSelect && i !== current && (done || i <= (reachable ?? -1))
              const active = i === current
              const Icon = ICONS[s.icon]
              // phone-controls: keep (44 below lg already: max-lg:min-h-11)
              const cls = `ecom-focus flex min-h-10 max-lg:min-h-11 w-full items-center gap-3 px-3 py-1.5 rounded-xl text-start text-sm transition-colors ${
                active
                  ? 'ecom-current font-semibold'
                  : done || linked
                    ? 'text-foreground-secondary ecom-hover hover:text-foreground'
                    : 'text-foreground-muted'
              }`
              const body = (
                <>
                  <span className="relative flex h-7 w-7 shrink-0 items-center justify-center">
                    {s.busy ? (
                      <span className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--org-gold)] bg-surface-elevated org-burgundy-text">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                      </span>
                    ) : done ? (
                      <PopCheck className="h-7 w-7 org-burgundy-bg" iconClassName="h-3.5 w-3.5" delay={i * 0.05} />
                    ) : (
                      <span className={`flex h-7 w-7 items-center justify-center rounded-full border ${active ? 'border-[var(--org-burgundy)] bg-surface-elevated org-burgundy-text' : 'border-[var(--org-sand-deep)] bg-surface'}`}>
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{s.label}</span>
                  {s.busy && <span className="sr-only">{t('studio.build.working')}</span>}
                </>
              )
              return (
                <li key={s.label} title={s.desc}>
                  {linked ? (
                    <button
                      type="button"
                      className={cls}
                      onClick={() => {
                        close()
                        onSelect?.(i)
                      }}
                    >
                      {body}
                    </button>
                  ) : (
                    <div className={cls} aria-current={active ? 'step' : undefined}>
                      {body}
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
        </div>
      </nav>

      <div className="mt-6 pt-4 border-t border-border-default space-y-2">
        {saving && <p className="px-1 text-xs text-foreground-muted motion-safe:animate-fade-in">{t('onboard.shell.savingDraft')}</p>}
        <ConsoleOwner owner={owner} language />
      </div>
    </div>
  )

  return (
    <ConsoleFrame
      underBar
      rail={rail}
      title={current >= total ? heading : steps[at].label}
      opener={current >= total ? undefined : t('onboard.wizard.stepOf', { step: current + 1, total })}
      trailing={
        <span className="w-9 text-end text-xs font-medium tabular-nums text-foreground-muted" aria-live="polite">
          {saving ? '…' : current >= total ? `${total}/${total}` : null}
        </span>
      }
      topBarExtra={
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] bg-[var(--org-sand-deep)]">
          <motion.div
            className="h-full origin-left rtl:origin-right"
            style={{ backgroundImage: 'linear-gradient(calc(90deg * var(--forward, 1)), var(--org-burgundy), var(--org-gold))' }}
            initial={{ scaleX: 0 }}
            animate={{ scaleX: Math.min(current + 1, total) / total }}
            transition={grow}
          />
        </div>
      }
    >
      {/* Chosen cards and chips are burgundy throughout onboarding; `contents` adds no box. */}
      <div className="contents [--sel-bg:var(--org-burgundy)] [--sel-fg:#fff]">{children}</div>
    </ConsoleFrame>
  )
}

'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowRight, Bot, ChevronRight, ClipboardCheck, CreditCard, LifeBuoy, Server, ServerOff, ShieldAlert, Store, TrendingUp, Users, Wallet, Wrench, type LucideIcon } from 'lucide-react'
import ChatHome from '@/components/admin/home/ChatHome'
import { CARD, ToneTile } from '@/components/admin/home/HomePrompts'
import { DOT, PILL } from '@/components/admin/home/HomeGlance'
import Popover from '@/components/ui/Popover'
import { useAdminAgent } from '@/contexts/AdminAgentContext'
import { formatINR } from '@/lib/shared/format'
import { dayLineParts, type DayPeriod } from '@/lib/admin/home/brief'
import { dayGroups, homeCards, type CardIcon, type HomeGroup } from './brief'

// The controller's Home: the shared chat-first start page, fed by the Overview's "Needs attention" items. The assistant
// answers from the platform's data; its answers link to controller pages.

export interface HomeNeed {
  key: string
  severity: 'critical' | 'warning' | 'info'
  title: string
  href?: string
}

export interface HomeJump {
  id: string
  path: string
  label: string
}

interface Props {
  /** The member's first name. */
  name: string
  period: DayPeriod
  groups: HomeGroup[]
  /** Every item the member can act on (already worded), for the "things need you" list. */
  needs: HomeNeed[]
  /** Today's platform revenue and new stores; null when the numbers could not be read. */
  today: { revenue: number; signups: number } | null
  /** Shortcuts the member's scopes open. */
  jump: HomeJump[]
}

const NAME = '\u0001'
const TONE_TEXT = { red: 'text-red-600 dark:text-red-400', amber: 'text-foreground', sky: 'text-foreground', emerald: 'text-foreground' }
const ICONS: Record<CardIcon, LucideIcon> = { ClipboardCheck, CreditCard, ServerOff, Wrench, Wallet, TrendingUp, Bot, ShieldAlert, Store }
const JUMP_ICONS: Record<string, LucideIcon> = { tenants: Store, approvals: ClipboardCheck, support: LifeBuoy, billing: CreditCard, instances: Server, team: Users }
const SEV_DOT = { critical: DOT.red, warning: DOT.amber, info: 'bg-sky-500' }

export default function ControllerHome({ name, period, groups, needs, today, jump }: Props) {
  const t = useTranslations('controller.console')
  const locale = useLocale()
  const { chat, enabled } = useAdminAgent()
  const anchor = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)

  const cards = useMemo(() => homeCards(groups), [groups])
  const pick = useCallback((prompt: string) => chat.sendMessage(prompt), [chat])
  const parts = useMemo(
    () => {
      const items = dayGroups(groups)
      return dayLineParts(
        items.map(g => ({ key: g.id, count: g.count, path: g.path, tone: g.tone === 'red' ? ('red' as const) : ('amber' as const) })),
        (key, count) => t(`home.day.${key}`, { count }), // i18n-keys: controller.console.home.day.*
        locale
      )
    },
    [groups, t, locale]
  )
  const [before, after] = t(`home.greeting.${period}`, { name: NAME }).split(NAME) // i18n-keys: controller.console.home.greeting.*

  const brief = (
    <>
      {parts.length ? (
        <>
          {parts.map((p, i) =>
            p.path ? (
              <Link key={i} href={p.path} className={`font-medium underline underline-offset-4 hover:opacity-80 ${TONE_TEXT[p.tone ?? 'amber']}`}>
                {p.text}
              </Link>
            ) : (
              <span key={i}>{p.text}</span>
            )
          )}
          {t('home.end')}
        </>
      ) : needs.length ? (
        t('home.otherWaiting', { count: needs.length })
      ) : (
        t('home.caughtUp')
      )}
    </>
  )

  const pills = (
    <div className="[@media(max-height:680px)]:hidden md:mt-4">
      <div className="flex items-center gap-2 overflow-x-auto px-3 [scrollbar-width:none] max-md:py-2.5 md:flex-wrap md:justify-center md:overflow-visible md:px-0">
        {today && <span className={PILL}>{t('home.glance.revenue', { amount: formatINR(today.revenue, 0) })}</span>}
        {today && <span className={PILL}>{t('home.glance.newStores', { count: today.signups })}</span>}
        {needs.length > 0 && (
          <>
            <button
              ref={anchor}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={open}
              onClick={() => setOpen(o => !o)}
              className={`${PILL} font-medium text-foreground hover:border-fuchsia-300 dark:hover:border-fuchsia-500/50 max-md:relative max-md:hit-44`}
            >
              {t('home.glance.needs', { count: needs.length })}
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
            <Popover
              open={open}
              anchor={anchor}
              placement="top"
              fit
              role="dialog"
              aria-label={t('home.glance.needsTitle')}
              onDismiss={() => setOpen(false)}
              className="w-80 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-border-default bg-surface-elevated p-1.5 shadow-lg"
            >
              <ul>
                {needs.map(n => {
                  const row = (
                    <>
                      <span className={`h-2 w-2 shrink-0 rounded-full ${SEV_DOT[n.severity]}`} aria-hidden="true" />
                      <span className="min-w-0 flex-1">{n.title}</span>
                      {n.href && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-foreground-muted" aria-hidden="true" />}
                    </>
                  )
                  // phone-controls: keep (the link adds max-md:min-h-control; the plain row stays)
                  const cls = 'flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm text-foreground'
                  return (
                    <li key={n.key}>
                      {n.href ? (
                        <Link href={n.href} onClick={() => setOpen(false)} className={`${cls} hover:bg-surface-secondary max-md:min-h-control`}>
                          {row}
                        </Link>
                      ) : (
                        <div className={cls}>{row}</div>
                      )}
                    </li>
                  )
                })}
              </ul>
              <Link href="/overview" onClick={() => setOpen(false)} className="mt-1 flex items-center justify-between rounded-xl border-t border-border-default px-2.5 py-2 max-md:min-h-control text-sm font-medium text-foreground hover:bg-surface-secondary">
                {t('home.glance.overview')}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </Popover>
          </>
        )}
      </div>
    </div>
  )

  const shortcuts = jump.length > 0 && (
    <div className="hidden md:block">
      <div className="mt-5 [@media(max-height:760px)]:hidden">
        <nav aria-label={t('home.jump')} className="flex justify-center gap-3">
          {jump.map(x => {
            const Icon = JUMP_ICONS[x.id] ?? ArrowRight
            return (
              <Link key={x.id} href={x.path} className="group flex w-[4.5rem] flex-col items-center gap-1.5">
                <span className="flex h-10 w-10 items-center justify-center rounded-full border border-border-default bg-surface-elevated text-foreground-secondary transition group-hover:border-fuchsia-300 dark:group-hover:border-fuchsia-500/50 group-hover:text-foreground">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="w-full truncate text-center text-[11px] leading-tight text-foreground-secondary">{x.label}</span>
              </Link>
            )
          })}
        </nav>
      </div>
    </div>
  )

  return (
    <ChatHome
      before={before}
      name={name}
      after={after}
      brief={brief}
      enabled={enabled}
      box={{ plain: true, fullHref: null, placeholder: t('home.ask') }}
      cards={
        <div className="flex snap-x snap-mandatory scroll-px-3 gap-2.5 overflow-x-auto px-3 pb-1 [scrollbar-width:none] md:grid md:grid-cols-2 md:overflow-visible md:px-0 md:pb-0">
          {/* i18n-keys: controller.console.home.prompts.* */}
          {cards.map(c => {
            const Icon = ICONS[c.icon]
            return (
              <button key={c.id} type="button" onClick={() => pick(c.prompt)} className={`${CARD} flex w-[78%] shrink-0 snap-start items-start gap-3 md:w-auto md:shrink`}>
                <ToneTile tone={c.tone}>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </ToneTile>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-foreground">{t(`home.prompts.title.${c.id}`, { count: c.count ?? 0 })}</span>
                  <span className="block truncate text-xs text-foreground-muted">{t(`home.prompts.caption.${c.id}`)}</span>
                </span>
              </button>
            )
          })}
        </div>
      }
      extras={
        <>
          {pills}
          {shortcuts}
        </>
      }
      fallback={
        <>
          {pills}
          {shortcuts}
        </>
      }
    />
  )
}

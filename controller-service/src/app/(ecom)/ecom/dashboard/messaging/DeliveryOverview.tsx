'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { CheckCheck, Clock, Send, TriangleAlert } from 'lucide-react'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { LookNote, useOwnCard } from '@controller/components/controller/own-card'
import { StatTile } from '../_components/Card'
import { Money } from '../_components/finance'
import { CountUp, Stagger, StaggerItem } from '../../_ui/motion'
import { cardCls } from '../_components/surface'

type Row = { status: string; charged_inr: number }

/** Usage figures for the page of the log on screen (null while it loads). The tiles stay mounted, so they count up. The
 *  wallet reads as the Wallet page shows it (`wallet`), else in rupees. */
export function MessagingStats({ rows, balance, wallet }: { rows: Row[] | null; balance: number; wallet?: { balance: number; currency: string } }) {
  const t = useTranslations('controller.ecom')
  const list = rows ?? []
  const stats = [
    { key: 'sends', label: t('messaging.stats.sends'), value: list.length, money: false },
    { key: 'delivered', label: t('messaging.stats.delivered'), value: list.filter(m => m.status === 'delivered').length, money: false },
    { key: 'spend', label: t('messaging.stats.spend'), value: list.reduce((sum, m) => sum + Number(m.charged_inr || 0), 0), money: true },
    { key: 'balance', label: t('overview.walletBalance'), value: balance, money: true },
  ]
  return (
    <div>
      <Stagger>
        <WidgetArea area="portal.messaging.kpis" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {stats.map(s => (
            <LiftStat key={s.key} label={s.label} accent={s.key === 'balance'}
              value={s.key === 'balance' ? <Money value={wallet?.balance ?? s.value} currency={wallet?.currency} /> : <CountUp value={s.value} format={s.money ? 'inr' : 'number'} decimals={s.money ? 2 : 0} />} />
          ))}
        </WidgetArea>
      </Stagger>
      {rows && <p className="mt-2 text-xs text-foreground-muted">{t('messaging.stats.basis', { count: rows.length })}</p>}
    </div>
  )
}

/** One staggered tile that rises under the pointer; `label` names it in its area. */
function LiftStat({ label, value, accent, sub }: { label: string; value: ReactNode; accent?: boolean; sub?: ReactNode }) {
  return (
    <StaggerItem className="min-w-0">
      <div className="ecom-lift h-full rounded-2xl max-md:rounded-xl [&>div]:h-full">
        <StatTile label={label} accent={accent} sub={sub} value={value} />
      </div>
    </StaggerItem>
  )
}

const STEPS = [
  { key: 'queued', icon: Clock, match: ['queued'], tone: 'org-sand' },
  { key: 'sent', icon: Send, match: ['sent'], tone: 'org-gold-soft' },
  { key: 'delivered', icon: CheckCheck, match: ['delivered'], tone: 'org-sage org-sage-text' },
  { key: 'failed', icon: TriangleAlert, match: ['failed', 'skipped'], tone: 'org-rose org-burgundy-text' },
] as const

// i18n-keys: controller.ecom.messaging.timeline.*
export function DeliveryTimeline({ rows }: { rows: Row[] | null }) {
  const t = useTranslations('controller.ecom')
  const { look, attrs } = useOwnCard()
  return (
    <section {...attrs} data-card="" className={cardCls}>
      <h2 className="text-base font-semibold text-foreground">
        {t('messaging.timeline.title')}
        <LookNote look={look} />
      </h2>
      <Stagger as="ol" className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-4">
        {STEPS.map(({ key, icon: Icon, match, tone }) => (
          <StaggerItem key={key} as="li" className="relative min-w-0">
            <div className="flex gap-3 md:block">
              <div className="flex items-center gap-2">
                <span className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${tone}`}>
                  <Icon aria-hidden className="h-4 w-4" />
                </span>
                <span aria-hidden className="hidden h-px flex-1 bg-[var(--org-gold)] md:block" />
              </div>
              <div className="min-w-0 md:mt-3">
                <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-foreground">
                  {t(`messaging.timeline.${key}`)}
                  {rows && <CountUp value={rows.filter(m => (match as readonly string[]).includes(m.status)).length} className="font-display text-lg font-black org-burgundy-text" />}
                </p>
                <p className="mt-0.5 text-xs text-foreground-secondary">{t(`messaging.timeline.${key}Body`)}</p>
              </div>
            </div>
          </StaggerItem>
        ))}
      </Stagger>
    </section>
  )
}

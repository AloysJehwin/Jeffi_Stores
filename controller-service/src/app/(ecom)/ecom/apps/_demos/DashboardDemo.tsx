'use client'

import { useTranslations } from 'next-intl'
import { IndianRupee, ShoppingBag, AlertTriangle, TrendingUp } from 'lucide-react'
import { AppDemoShell, useSteps, Tag, Table, Stat, rs, type DemoStep } from './kit'

const BARS = [38, 52, 44, 61, 58, 74, 69, 83, 77, 91, 88, 96]

export default function DashboardDemo() {
  const t = useTranslations('controller.ecom')
  const STEPS: DemoStep[] = [
    { id: 'revenue', label: t('apps.demos.dashboard.revenue'), icon: IndianRupee },
    { id: 'orders', label: t('apps.words.orders'), icon: ShoppingBag },
    { id: 'attention', label: t('apps.demos.dashboard.stepAttention'), icon: AlertTriangle },
    { id: 'trend', label: t('apps.demos.dashboard.stepTrend'), icon: TrendingUp },
  ]
  const alerts = [
    [t('apps.demos.dashboard.pendingOver', { count: 1, hours: 24 }), 'warn'],
    [t('apps.demos.dashboard.lowProducts', { count: 2 }), 'bad'],
    [t('apps.demos.dashboard.openReturns', { count: 1 }), 'warn'],
    [t('apps.demos.dashboard.gstrDue', { count: 6 }), 'neutral'],
  ]
  const s = useSteps(STEPS)
  return (
    <AppDemoShell steps={STEPS} step={s.step} onStep={s.go} caption={t('apps.demos.dashboard.caption')}>
      {s.step === 'revenue' && <div className="grid grid-cols-2 sm:grid-cols-4 gap-3"><Stat label={t('apps.words.today')} value={rs(18240)} tone="accent" /><Stat label={t('apps.demos.dashboard.thisMonth')} value={rs(184200)} /><Stat label={t('apps.demos.dashboard.aov')} value={rs(2160)} /><Stat label={t('apps.demos.dashboard.grossMargin')} value="38%" /></div>}
      {s.step === 'orders' && <Table cols={[t('apps.words.order'), t('apps.words.customer'), t('apps.words.total'), t('apps.words.status')]} rows={[['#1043', 'Alex Morgan', rs(2499), <Tag key="t" tone="warn">{t('apps.words.new')}</Tag>], ['#1042', 'Priya S.', rs(1198), <Tag key="t" tone="neutral">{t('apps.words.processing')}</Tag>], ['#1041', 'Rahul K.', rs(3199), <Tag key="t" tone="ok">{t('apps.words.delivered')}</Tag>]]} />}
      {s.step === 'attention' && <div className="h-full max-w-md space-y-3">{alerts.map(([text, tone]) => <div key={text} className="flex items-center justify-between gap-3 rounded-2xl bg-surface-elevated px-4 py-3 text-sm"><span className="min-w-0">{text}</span><Tag tone={tone as 'warn'}>{t('apps.demos.dashboard.open')}</Tag></div>)}</div>}
      {s.step === 'trend' && <div className="h-72 sm:h-full flex flex-col"><p className="text-sm text-foreground-secondary mb-3">{t('apps.demos.dashboard.trendTitle', { count: 12 })}</p><div className="flex-1 flex items-end gap-1.5 sm:gap-2">{BARS.map((h, i) => <div key={i} className="flex-1 rounded-t-lg" style={{ height: `${h}%`, background: i === BARS.length - 1 ? 'var(--org-terracotta)' : i % 2 ? 'var(--org-apricot)' : 'var(--org-peach)' }} />)}</div></div>}
    </AppDemoShell>
  )
}

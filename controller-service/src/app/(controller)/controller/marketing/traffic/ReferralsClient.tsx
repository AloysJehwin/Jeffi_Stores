'use client'

import { useTranslations } from 'next-intl'
import { Badge, Kpi, Section, Table, count, type Col } from '@/components/admin/channels/ui'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { AdminReferralReport, AdminReferralRow, PoweredByRow } from '@controller/lib/referrals/queries'

const day = (s: string | null) => (s ? new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '-')
const inr = (n: number) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 })
const TONE = { pending: 'amber', rewarded: 'green', void: 'muted' } as const

// Marketing > Traffic, below the tabs: every merchant referral with its totals, and the sign-ups that came from a
// Powered-by link. Read-only; names and emails arrive masked.
export default function ReferralsClient({ report }: { report: AdminReferralReport }) {
  const t = useTranslations('controller.marketing')
  const { totals } = report
  // i18n-keys: controller.marketing.traffic.referrals.status.* controller.marketing.traffic.referrals.source.* controller.marketing.traffic.referrals.note.*
  const label = (group: 'status' | 'source' | 'note', v: string) => t(`traffic.referrals.${group}.${v}`)

  const cols: Col<AdminReferralRow>[] = [
    { key: 'referred', label: t('traffic.referrals.cols.referred'), sort: r => r.referred, render: r => r.referred },
    { key: 'referrer', label: t('traffic.referrals.cols.referrer'), sort: r => r.referrer ?? '', render: r => r.referrer ?? '-' },
    { key: 'ref', label: t('traffic.referrals.cols.ref'), wrap: true, render: r => <span className="break-all font-mono text-xs">{r.ref}</span> },
    { key: 'source', label: t('traffic.referrals.cols.source'), sort: r => r.source, render: r => label('source', r.source) },
    {
      key: 'status',
      label: t('traffic.referrals.cols.status'),
      sort: r => r.status,
      render: r => (
        <span className="flex flex-col items-start gap-0.5">
          <Badge tone={TONE[r.status as keyof typeof TONE] ?? 'muted'}>{label('status', r.status)}</Badge>
          {r.note && r.status !== 'rewarded' && <span className="text-xs text-foreground-muted">{label('note', r.note)}</span>}
        </span>
      ),
    },
    { key: 'signedUp', label: t('traffic.referrals.cols.signedUp'), sort: r => r.createdAt, render: r => day(r.createdAt) },
    { key: 'rewardedOn', label: t('traffic.referrals.cols.rewardedOn'), sort: r => r.rewardedAt ?? '', render: r => day(r.rewardedAt) },
    {
      key: 'credit',
      label: t('traffic.referrals.cols.credit'),
      num: true,
      sort: r => (r.referrerRewardInr ?? 0) + (r.refereeRewardInr ?? 0),
      render: r => (r.status === 'rewarded' ? `${inr(r.referrerRewardInr ?? 0)} / ${inr(r.refereeRewardInr ?? 0)}` : '-'),
    },
  ]
  const poweredCols: Col<PoweredByRow>[] = [
    { key: 'source', label: t('traffic.referrals.poweredBy.source'), sort: r => r.source, render: r => <span className="font-mono text-xs">{r.source}</span> },
    { key: 'signups', label: t('traffic.referrals.poweredBy.signups'), num: true, sort: r => r.signups, render: r => count(r.signups) },
    { key: 'rewarded', label: t('traffic.referrals.poweredBy.rewarded'), num: true, sort: r => r.rewarded, render: r => count(r.rewarded) },
  ]

  return (
    <div className="space-y-5">
      <Section title={t('traffic.referrals.title')}>
        <div className="space-y-4">
          <p className="text-sm text-foreground-muted">{t('traffic.referrals.description')}</p>
          <WidgetArea area="console.marketing.traffic.referrals.kpis" title={t('traffic.referrals.title')}>
            <Kpi key="total" label={t('traffic.referrals.kpi.total')} value={count(totals.referrals)} />
            <Kpi key="pending" label={t('traffic.referrals.kpi.pending')} value={count(totals.pending)} />
            <Kpi key="rewarded" label={t('traffic.referrals.kpi.rewarded')} value={count(totals.rewarded)} />
            <Kpi
              key="paid_out"
              label={t('traffic.referrals.kpi.paidOut')}
              value={inr(totals.referrerInr + totals.refereeInr)}
              sub={t('traffic.referrals.kpi.paidOutSub', { referrer: inr(totals.referrerInr), referee: inr(totals.refereeInr) })}
            />
          </WidgetArea>
          <Table rows={report.rows} cols={cols} rowKey={r => r.id} empty={t('traffic.referrals.empty')} />
        </div>
      </Section>
      <WidgetArea area="console.marketing.traffic.referrals.powered_by" kind="blocks" cols={1}>
        <Section key="powered_by" title={t('traffic.referrals.poweredBy.title')}>
          <div className="space-y-3">
            <p className="text-sm text-foreground-muted">{t('traffic.referrals.poweredBy.description')}</p>
            <Table rows={report.poweredBy} cols={poweredCols} rowKey={r => r.source} empty={t('traffic.referrals.poweredBy.empty')} />
          </div>
        </Section>
      </WidgetArea>
    </div>
  )
}

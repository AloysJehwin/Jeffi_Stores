import { getLocale, getTranslations } from 'next-intl/server'
import { Gift } from 'lucide-react'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { readTenantRegion } from '@controller/lib/region/tenant-region'
import { ecomOrigin } from '@/lib/google-ads/ecom-presets'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { ensureOwnerCode } from '@controller/lib/referrals/code'
import { MAX_REWARDED_PER_MONTH, referralRewards } from '@controller/lib/referrals/config'
import { listOwnerReferrals } from '@controller/lib/referrals/queries'
import PageHeader from '../_components/PageHeader'
import { Card, StatTile } from '../_components/Card'
import { EmptyState } from '../_components/EmptyState'
import { fmtDate, fmtWhole } from '../_components/finance'
import { Badge } from '../../onboard/ui'
import ReferClient from './ReferClient'

export const dynamic = 'force-dynamic'
export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('refer.title') }
}

// i18n-keys: controller.ecom.refer.status.*
export default async function ReferPage() {
  const { owner, tenant } = await loadOwnerContext()
  const [code, referrals, { timeZone }] = await Promise.all([ensureOwnerCode(owner.id), listOwnerReferrals(owner.id).catch(() => null), readTenantRegion(tenant.id)])
  const t = await getTranslations('controller.ecom')
  const locale = await getLocale()
  const { referrerInr, refereeInr } = referralRewards()
  const link = `${ecomOrigin()}/?ref=${code}`
  const waHref = `https://wa.me/?text=${encodeURIComponent(t('refer.shareText', { amount: refereeInr, link }))}`
  const rows = referrals?.rows ?? []
  return (
    <>
      <PageHeader eyebrow={t('refer.eyebrow')} title={t('refer.title')} description={t('refer.description')} />
      <div className="space-y-6 max-md:space-y-4">
        <Card zari>
          <ReferClient link={link} waHref={waHref} />
        </Card>
        <Card title={t('refer.howTitle')}>
          <p className="text-sm text-foreground-secondary">{t('refer.how', { referrer: referrerInr, referee: refereeInr, cap: MAX_REWARDED_PER_MONTH })}</p>
        </Card>
        <WidgetArea area="portal.refer.kpis" className="grid grid-cols-1 gap-3 max-md:gap-4 min-[480px]:grid-cols-3">
          <StatTile key="referrals" label={t('refer.stats.referrals')} value={rows.length} />
          <StatTile key="rewarded" label={t('refer.stats.rewarded')} value={referrals?.rewarded ?? 0} />
          <StatTile key="earned" label={t('refer.stats.earned')} value={fmtWhole(referrals?.earnedInr ?? 0)} accent />
        </WidgetArea>
        <Card title={t('refer.listTitle')}>
          {rows.length === 0 ? (
            <EmptyState bare icon={Gift} title={t('refer.emptyTitle')}>{t('refer.emptyBody')}</EmptyState>
          ) : (
            <>
            <ul className="divide-y divide-border-default sm:hidden">
              {rows.map((r, i) => (
                <li key={i} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="break-all text-sm font-medium">{r.label}</p>
                    <p className="mt-0.5 text-xs text-foreground-muted">{fmtDate(r.signedUpAt, locale, timeZone)}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge tone={r.status === 'rewarded' ? 'sage' : 'muted'}>{t(`refer.status.${r.status}`)}</Badge>
                    <span className="text-sm font-semibold tabular-nums">{r.rewardInr != null ? fmtWhole(r.rewardInr) : '-'}</span>
                  </div>
                </li>
              ))}
            </ul>
            <div className="overflow-x-auto max-sm:hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border-default text-start text-xs uppercase tracking-widest text-foreground-muted">
                    <th className="px-4 py-3 font-semibold">{t('refer.col.merchant')}</th>
                    <th className="px-4 py-3 font-semibold">{t('refer.col.signedUp')}</th>
                    <th className="px-4 py-3 font-semibold">{t('refer.col.status')}</th>
                    <th className="px-4 py-3 text-end font-semibold">{t('refer.col.reward')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} className="border-b border-border-default/60 last:border-0">
                      <td className="px-4 py-3 font-medium break-all">{r.label}</td>
                      <td className="px-4 py-3 text-foreground-secondary whitespace-nowrap">{fmtDate(r.signedUpAt, locale, timeZone)}</td>
                      <td className="px-4 py-3"><Badge tone={r.status === 'rewarded' ? 'sage' : 'muted'}>{t(`refer.status.${r.status}`)}</Badge></td>
                      <td className="px-4 py-3 text-end font-semibold tabular-nums">{r.rewardInr != null ? fmtWhole(r.rewardInr) : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </Card>
      </div>
    </>
  )
}

import { getLocale, getTranslations } from 'next-intl/server'
import { notFound } from 'next/navigation'
import { Handshake, Wallet } from 'lucide-react'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { readTenantRegion } from '@controller/lib/region/tenant-region'
import { ecomOrigin } from '@/lib/google-ads/ecom-presets'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { ensureOwnerCode } from '@controller/lib/referrals/code'
import { partnerDashboard, partnerForOwner } from '@controller/lib/partners/queries'
import PageHeader from '../_components/PageHeader'
import { Card, StatTile } from '../_components/Card'
import { EmptyState } from '../_components/EmptyState'
import { fmt, fmtDate } from '../_components/finance'
import ReferClient from '../refer/ReferClient'
import { CardFigure } from '../ledger/MoneyTable'
import Ltr from '@/components/ui/Ltr'

export const dynamic = 'force-dynamic'
export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('partnerConsole.title') }
}

const th = 'px-4 py-3 font-semibold'

// The partner's page: their referral link (the refer page's link and copy buttons), their terms, the merchants they
// brought (names masked) with months of commission left, commission totals and payouts. Only for a signed-in partner.
export default async function PartnerPage() {
  const { owner, tenant } = await loadOwnerContext()
  const partner = await partnerForOwner(owner.id)
  if (!partner) notFound()
  const [code, board, { timeZone }] = await Promise.all([ensureOwnerCode(owner.id), partnerDashboard(partner), readTenantRegion(tenant.id)])
  const t = await getTranslations('controller.ecom')
  const locale = await getLocale()
  const link = `${ecomOrigin()}/?ref=${code}`
  const waHref = `https://wa.me/?text=${encodeURIComponent(t('partnerConsole.shareText', { link }))}`
  const rupees = (paise: number) => fmt(paise / 100)
  return (
    <>
      <PageHeader eyebrow={t('partnerConsole.eyebrow')} title={t('partnerConsole.title')} description={t('partnerConsole.description')} />
      <div className="space-y-6 max-md:space-y-4">
        {partner.status === 'paused' && <p role="status" className="rounded-2xl org-gold-soft px-5 py-3 text-sm">{t('partnerConsole.paused')}</p>}
        <Card zari>
          <ReferClient link={link} waHref={waHref} />
        </Card>
        <Card title={t('partnerConsole.termsTitle')}>
          <p className="text-sm text-foreground-secondary">{t('partnerConsole.terms', { pct: partner.commissionPct, months: partner.commissionMonths })}</p>
        </Card>
        <WidgetArea area="portal.partner.kpis" className="grid grid-cols-1 gap-3 max-md:gap-4 min-[480px]:grid-cols-3">
          <StatTile key="accrued" label={t('partnerConsole.stats.accrued')} value={rupees(board.totals.accruedPaise)} />
          <StatTile key="paid" label={t('partnerConsole.stats.paid')} value={rupees(board.totals.paidPaise)} />
          <StatTile key="outstanding" label={t('partnerConsole.stats.outstanding')} value={rupees(board.totals.outstandingPaise)} accent />
        </WidgetArea>
        <Card title={t('partnerConsole.merchantsTitle')}>
          {board.merchants.length === 0 ? (
            <EmptyState bare icon={Handshake} title={t('partnerConsole.emptyMerchantsTitle')}>{t('partnerConsole.emptyMerchantsBody')}</EmptyState>
          ) : (
            <>
            <ul className="divide-y divide-border-default sm:hidden">
              {board.merchants.map((m, i) => (
                <li key={i} className="py-3 first:pt-0 last:pb-0">
                  <p className="break-all text-sm font-medium">{m.label}</p>
                  <dl className="mt-1.5 space-y-1 text-sm">
                    <CardFigure label={t('partnerConsole.col.signedUp')} className="text-foreground-secondary">{fmtDate(m.signedUpAt, locale, timeZone)}</CardFigure>
                    <CardFigure label={t('partnerConsole.col.firstPaid')} className="text-foreground-secondary">{m.firstPaidAt ? fmtDate(m.firstPaidAt, locale, timeZone) : t('partnerConsole.notPaidYet')}</CardFigure>
                    <CardFigure label={t('partnerConsole.col.monthsLeft')} className="font-semibold">{m.monthsLeft == null ? '-' : m.monthsLeft === 0 ? t('partnerConsole.ended') : m.monthsLeft}</CardFigure>
                  </dl>
                </li>
              ))}
            </ul>
            <div className="overflow-x-auto max-sm:hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border-default text-start text-xs uppercase tracking-widest text-foreground-muted">
                    <th className={th}>{t('partnerConsole.col.merchant')}</th>
                    <th className={th}>{t('partnerConsole.col.signedUp')}</th>
                    <th className={th}>{t('partnerConsole.col.firstPaid')}</th>
                    <th className={`${th} text-end`}>{t('partnerConsole.col.monthsLeft')}</th>
                  </tr>
                </thead>
                <tbody>
                  {board.merchants.map((m, i) => (
                    <tr key={i} className="border-b border-border-default/60 last:border-0">
                      <td className="px-4 py-3 font-medium break-all">{m.label}</td>
                      <td className="px-4 py-3 text-foreground-secondary whitespace-nowrap">{fmtDate(m.signedUpAt, locale, timeZone)}</td>
                      <td className="px-4 py-3 text-foreground-secondary whitespace-nowrap">{m.firstPaidAt ? fmtDate(m.firstPaidAt, locale, timeZone) : t('partnerConsole.notPaidYet')}</td>
                      <td className="px-4 py-3 text-end font-semibold tabular-nums">{m.monthsLeft == null ? '-' : m.monthsLeft === 0 ? t('partnerConsole.ended') : m.monthsLeft}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </Card>
        <Card title={t('partnerConsole.payoutsTitle')}>
          {board.payouts.length === 0 ? (
            <EmptyState bare icon={Wallet} title={t('partnerConsole.emptyPayoutsTitle')}>{t('partnerConsole.emptyPayoutsBody')}</EmptyState>
          ) : (
            <>
            <ul className="divide-y divide-border-default sm:hidden">
              {board.payouts.map(p => (
                <li key={p.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="text-sm text-foreground-secondary">{fmtDate(p.paidAt, locale, timeZone)}</p>
                    <p className="mt-0.5 break-all text-xs text-foreground-muted"><Ltr>{p.reference}</Ltr></p>
                  </div>
                  <span className="shrink-0 text-sm font-semibold tabular-nums">{rupees(p.amountPaise)}</span>
                </li>
              ))}
            </ul>
            <div className="overflow-x-auto max-sm:hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border-default text-start text-xs uppercase tracking-widest text-foreground-muted">
                    <th className={th}>{t('partnerConsole.col.paidOn')}</th>
                    <th className={th}>{t('partnerConsole.col.reference')}</th>
                    <th className={`${th} text-end`}>{t('partnerConsole.col.amount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {board.payouts.map(p => (
                    <tr key={p.id} className="border-b border-border-default/60 last:border-0">
                      <td className="px-4 py-3 text-foreground-secondary whitespace-nowrap">{fmtDate(p.paidAt, locale, timeZone)}</td>
                      <td className="px-4 py-3 break-all"><Ltr>{p.reference}</Ltr></td>
                      <td className="px-4 py-3 text-end font-semibold tabular-nums">{rupees(p.amountPaise)}</td>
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

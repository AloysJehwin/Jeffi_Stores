import { getLocale, getTranslations } from 'next-intl/server'
import { TIME_ZONE } from '@jeffi/i18n'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { requireIndia } from '@controller/lib/ecom/require-store'
import { getOwnerBankWithRoute, getPinnedBankWithRoute, listLinkedPayouts } from '@/lib/tenant-registry'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { Landmark } from 'lucide-react'
import PageHeader from '../_components/PageHeader'
import { Card } from '../_components/Card'
import { EmptyState } from '../_components/EmptyState'
import { fmt, fmtDate } from '../_components/finance'
import MoneyHero, { HeroLabel, HeroStat, HeroStats, Money, heroFigure } from '../wallet/MoneyHero'
import Rise from '../wallet/Rise'
import PayoutsClient, { type BankState } from './PayoutsClient'
import Timeline from './Timeline'

export const dynamic = 'force-dynamic'
export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('payouts.title') }
}

// i18n-keys: controller.ecom.payouts.status.*
const STATUS: Record<string, { key: string; color: string; dot: string }> = {
  created: { key: 'payouts.status.created', color: 'org-amber-soft org-amber-text', dot: 'bg-[var(--org-coral)]' },
  processed: { key: 'payouts.status.processed', color: 'org-mint org-mint-text', dot: 'bg-[var(--org-mint-deep)]' },
  failed: { key: 'payouts.status.failed', color: 'org-blush org-accent-text', dot: 'bg-[var(--org-accent)]' },
}
const STEPS = ['sale', 'split', 'bank'] as const

export default async function PayoutsPage() {
  const { owner, tenant, tenants } = await loadOwnerContext()
  await requireIndia(tenant)
  const hasStore = (tenant.service_types ?? ['store']).includes('store')
  // The selected store's bank: the row pinned to it (a merged customer's) first, else the owner's.
  const [bank, payouts] = await Promise.all([
    getPinnedBankWithRoute(tenant.id)
      .then(pinned => pinned ?? getOwnerBankWithRoute(owner.id))
      .catch(() => null),
    listLinkedPayouts(tenant.id).catch(() => []),
  ])
  // With more than one business the page says whose bank this is.
  const store = tenants.length > 1 ? tenant.display_name || tenant.slug : null
  // Only the last four digits leave the server.
  const initial: BankState | null =
    bank && bank.accountNumber
      ? {
          last4: bank.accountNumber.slice(-4),
          ifsc: bank.ifsc,
          holderName: bank.holderName,
          verifiedName: bank.verifiedName,
          verificationStatus: bank.verificationStatus,
          verificationRef: bank.verificationRef,
          hasRouteAccount: !!bank.linkedAccountId,
          upiId: bank.upiId,
        }
      : null

  const t = await getTranslations('controller.ecom')
  const locale = await getLocale()
  const paid = payouts.filter(p => p.status === 'processed')
  const latest = paid.find(p => p.settled_at)
  const sum = (key: 'amount' | 'fees') => paid.reduce((a, p) => a + Number(p[key]), 0)
  return (
    <>
      <PageHeader eyebrow={t('payouts.eyebrow')} title={t('payouts.title')} description={t('payouts.description')} />
      <div className="space-y-6 max-md:space-y-4">
        {paid.length > 0 && (
          <WidgetArea area="portal.payouts.summary" kind="blocks" cols={1} className="max-md:space-y-4">
            <MoneyHero key="paid">
              <HeroLabel>{t('payouts.summary.label')}</HeroLabel>
              <p className={`mt-2 ${heroFigure}`}><Money value={sum('amount')} /></p>
              <p className="mt-2 text-sm opacity-75">{t('payouts.summary.note', { count: paid.length })}</p>
              <HeroStats>
                <HeroStat label={t('payouts.col.fees')}><Money value={sum('fees')} /></HeroStat>
                {latest?.settled_at && (
                  <HeroStat label={t('payouts.summary.latest')}>
                    <Money value={Number(latest.amount)} />
                    <span className="mt-1 block font-sans text-xs font-normal opacity-75">{fmtDate(latest.settled_at, locale, TIME_ZONE)}</span>
                  </HeroStat>
                )}
              </HeroStats>
            </MoneyHero>
          </WidgetArea>
        )}
        <PayoutsClient initial={initial} hasStore={hasStore} tenant={tenant.slug} store={store} />
        <Card title={t('payouts.recent')}>
          {payouts.length === 0 ? (
            <EmptyState
              bare
              icon={Landmark}
              title={t('payouts.emptyTitle')}
              action={hasStore ? { href: '/dashboard/transactions', label: t('payouts.viewTransactions') } : { href: '/dashboard/add-store', label: t('transactions.next.addStore') }}
            >
              {hasStore ? t('payouts.emptyStore') : t('payouts.emptyNone')}
            </EmptyState>
          ) : (
            <Timeline
              items={payouts.map(p => {
                const status = p.status ? STATUS[p.status] : undefined
                return {
                  key: p.id,
                  dot: status?.dot ?? 'bg-[var(--org-coral)]',
                  body: (
                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground">{p.settled_at ? fmtDate(p.settled_at, locale, TIME_ZONE) : '-'}</p>
                        <p className="mt-0.5 break-all text-xs text-foreground-muted">{t('payouts.col.utr')}: <span className="font-mono">{p.utr || '-'}</span></p>
                      </div>
                      <div className="ms-auto text-end">
                        <p className="font-display text-lg font-black tabular-nums text-foreground">{fmt(Number(p.amount))}</p>
                        <p className="text-xs tabular-nums text-foreground-muted">{t('payouts.col.fees')}: {fmt(Number(p.fees))}</p>
                        {p.status && <span className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${status?.color ?? 'org-mist text-foreground-secondary'}`}>{status ? t(status.key) : p.status}</span>}
                      </div>
                    </div>
                  ),
                }
              })}
            />
          )}
        </Card>
        {hasStore && (
          <Card title={t('payouts.how.title')}>
            <ol className="grid gap-3 sm:grid-cols-3">
              {/* i18n-keys: controller.ecom.payouts.how.* */}
              {STEPS.map((step, i) => (
                <Rise as="li" key={step} i={i * 3} listCard className="min-w-0 break-words rounded-2xl max-md:rounded-xl org-mist p-4">
                  <span aria-hidden className="org-accent-bg flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold">{i + 1}</span>
                  <p className="mt-3 text-sm font-semibold text-foreground">{t(`payouts.how.${step}Title`)}</p>
                  <p className="mt-1 text-xs text-foreground-secondary">{t(`payouts.how.${step}`)}</p>
                </Rise>
              ))}
            </ol>
          </Card>
        )}
      </div>
    </>
  )
}

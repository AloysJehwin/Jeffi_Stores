import { getTranslations } from 'next-intl/server'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { getOwnerBankWithRoute, listLinkedPayouts } from '@/lib/tenant-registry'
import { Landmark } from 'lucide-react'
import PageHeader from '../_components/PageHeader'
import { Card } from '../_components/Card'
import { EmptyState } from '../_components/EmptyState'
import { PayoutsTable } from '../_components/finance'
import PayoutsClient, { type BankState } from './PayoutsClient'

export const dynamic = 'force-dynamic'
export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('payouts.title') }
}

export default async function PayoutsPage() {
  const { owner, tenant } = await loadOwnerContext()
  const hasStore = (tenant.service_types ?? ['store']).includes('store')
  const [bank, payouts] = await Promise.all([
    getOwnerBankWithRoute(owner.id).catch(() => null),
    listLinkedPayouts(tenant.id).catch(() => []),
  ])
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
  return (
    <>
      <PageHeader eyebrow={t('payouts.eyebrow')} title={t('payouts.title')} description={t('payouts.description')} />
      <div className="space-y-6">
        <PayoutsClient initial={initial} hasStore={hasStore} />
        <Card title={t('payouts.recent')}>
          <PayoutsTable
            payouts={payouts}
            empty={
              <EmptyState
                bare
                icon={Landmark}
                title={t('payouts.emptyTitle')}
                action={hasStore ? { href: '/dashboard/transactions', label: t('payouts.viewTransactions') } : { href: '/dashboard/add-store', label: t('transactions.next.addStore') }}
              >
                {hasStore ? t('payouts.emptyStore') : t('payouts.emptyNone')}
              </EmptyState>
            }
          />
        </Card>
      </div>
    </>
  )
}

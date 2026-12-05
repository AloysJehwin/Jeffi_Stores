import { getTranslations } from 'next-intl/server'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { getTenantBilling } from '@/lib/tenant-registry'
import { Receipt } from 'lucide-react'
import PageHeader from '../_components/PageHeader'
import { EmptyState } from '../_components/EmptyState'
import { TransactionsTable, salesNextStep } from '../_components/finance'
import { PageLinks, PAGE_SIZE, pageParam } from '../_components/Pagination'

export const dynamic = 'force-dynamic'
export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('transactions.title') }
}

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { tenant } = await loadOwnerContext()
  const want = pageParam((await searchParams).page, Number.MAX_SAFE_INTEGER)
  const load = (p: number) => getTenantBilling(tenant.id, { transactions: { limit: PAGE_SIZE, offset: (p - 1) * PAGE_SIZE }, ledger: { limit: 0 } })
  let billing = await load(want)
  const page = pageParam(String(want), Math.ceil(billing.transactionCount / PAGE_SIZE))
  if (page !== want) billing = await load(page)
  const t = await getTranslations('controller.ecom')
  return (
    <>
      <PageHeader eyebrow={t('transactions.eyebrow')} title={t('transactions.title')} description={t('transactions.description')} />
      <TransactionsTable
        transactions={billing.transactions}
        totals={billing.totals}
        empty={
          <EmptyState icon={Receipt} title={t('transactions.emptyTitle')} action={salesNextStep(t, tenant)}>
            {t('transactions.emptyText')}
          </EmptyState>
        }
      />
      <PageLinks page={page} total={billing.transactionCount} base="/dashboard/transactions" />
    </>
  )
}

import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { razorpayAccountFor } from '@/lib/payments/rzp-account'
import FinancialClient from './FinancialClient'

export const dynamic = 'force-dynamic'

export default async function FinancialPage() {
  // Route stores see their share and payouts; the platform and own-key accounts their Razorpay settlements.
  const account = await razorpayAccountFor().catch(() => null)
  const t = await getTranslations('admin.commerce')

  return (
    <PageBody>
      <PageHeader title={t('financial.title')} description={t('financial.description')} />
      <FinancialClient
        razorpayTab={account ? { route: account.kind === 'route', ownPending: account.kind === 'route' && account.ownFlag } : null}
      />
    </PageBody>
  )
}

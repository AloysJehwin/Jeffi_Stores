import { getTranslations } from 'next-intl/server'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { getTenantWallet } from '@/lib/payments/wallet'
import PageHeader from '../_components/PageHeader'
import WalletClient from './WalletClient'
import { walletUpiAvailable } from '@/lib/payments/upi/creds'
import { centralRazorpay } from '@/lib/integrations/central'

export const dynamic = 'force-dynamic'
export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('wallet.title') }
}

export default async function WalletPage() {
  const { tenant } = await loadOwnerContext()
  const w = await getTenantWallet(tenant.id, 100)
  const upiEnabled = await walletUpiAvailable().catch(() => false)
  const t = await getTranslations('controller.ecom')
  return (
    <>
      <PageHeader eyebrow={t('wallet.eyebrow')} title={t('wallet.title')} description={t('wallet.description')} />
      <WalletClient initial={{ balance: w.balance, ledger: w.ledger.map(e => ({ ...e, amount: Number(e.amount) })) }} keyId={(await centralRazorpay().catch(() => null))?.key_id ?? process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ?? ''} tenantName={tenant.display_name} upiEnabled={upiEnabled} />
    </>
  )
}

import { getTranslations } from 'next-intl/server'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { getTenantWallet } from '@/lib/payments/wallet'
import PageHeader from '../_components/PageHeader'
import WalletClient from './WalletClient'
import { walletUpiAvailable } from '@/lib/payments/upi/creds'
import { centralRazorpay } from '@/lib/integrations/central'
import { loadUsdInr } from '@/lib/billing/fx'
import { platformPay } from '@controller/lib/region/intl-billing'
import { shownWallet } from '@controller/lib/billing/wallet-currency'

export const dynamic = 'force-dynamic'
export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('wallet.title') }
}

export default async function WalletPage() {
  const { tenant } = await loadOwnerContext()
  const w = shownWallet(await getTenantWallet(tenant.id, 100))
  const pay = await platformPay(tenant.id)
  const upiEnabled = pay === 'india' && (await walletUpiAvailable().catch(() => false))
  const usdRate = pay === 'card' && !w.own ? (await loadUsdInr().catch(() => null))?.rate : null
  const t = await getTranslations('controller.ecom')
  return (
    <>
      <PageHeader eyebrow={t('wallet.eyebrow')} title={t('wallet.title')} description={pay === 'india' ? t('wallet.description') : t('wallet.descriptionAbroad')} />
      <WalletClient initial={{ balance: w.balance, ledger: w.ledger }} own={w.own} keyId={(await centralRazorpay().catch(() => null))?.key_id ?? process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ?? ''} tenantName={tenant.display_name} upiEnabled={upiEnabled} pay={pay} usdRate={usdRate} />
    </>
  )
}

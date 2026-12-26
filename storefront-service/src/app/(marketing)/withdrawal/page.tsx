import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { getStoreIdentity } from '@/lib/catalog/site-controls'
import { withStoreName } from '@/lib/catalog/listing-seo'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { isEuropeanStore } from '@/lib/legals/europe'
import WithdrawalClient from './WithdrawalClient'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const [identity, t] = await Promise.all([getStoreIdentity(), getTranslations('account')])
  return { title: withStoreName(t('withdrawal.title'), identity.name), robots: { index: false, follow: true } }
}

// The withdrawal button's page (§ 356a BGB): a store in Europe's, served without a session; a 404 for other stores.
export default async function WithdrawalPage() {
  const region = await getStoreRegion()
  if (!isEuropeanStore(region.country)) notFound()
  return <WithdrawalClient />
}

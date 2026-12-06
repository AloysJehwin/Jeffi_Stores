import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import PackingSlipsTabs from './_components/PackingSlipsTabs'
import Loading from './loading'
import { getStoreIdentity } from '@/lib/catalog/site-controls'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function generateMetadata() {
  const t = await getTranslations('admin.commerce')
  const { name } = await getStoreIdentity()
  return { title: t('packingSlips.metaTitle', { name }) }
}

// The slips list fetches page by page from /api/admin/packing-slips/list.
export default async function PackingSlipsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <PackingSlipsTabs />
    </Suspense>
  )
}

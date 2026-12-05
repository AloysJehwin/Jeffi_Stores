import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import ScanTabs from './_components/ScanTabs'
import Loading from './loading'
import { getStoreIdentity } from '@/lib/catalog/site-controls'

export async function generateMetadata() {
  const t = await getTranslations('admin.commerce')
  const { name } = await getStoreIdentity()
  return { title: t('scan.metaTitle', { name }), robots: 'noindex, nofollow' }
}

export default function ScanPage() {
  return (
    <Suspense fallback={<Loading />}>
      <ScanTabs />
    </Suspense>
  )
}

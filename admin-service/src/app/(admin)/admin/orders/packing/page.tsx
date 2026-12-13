import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import PackingClient from './PackingClient'
import Loading from './loading'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('admin.packing')
  return { title: t('metaTitle'), robots: 'noindex, nofollow' }
}

export default function PackingPage() {
  return (
    <Suspense fallback={<Loading />}>
      <PackingClient />
    </Suspense>
  )
}

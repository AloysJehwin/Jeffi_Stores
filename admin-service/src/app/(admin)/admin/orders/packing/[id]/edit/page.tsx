import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import PackingClient from '../../PackingClient'
import Loading from '../../loading'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function generateMetadata() {
  const t = await getTranslations('admin.packing')
  return { title: t('metaTitle'), robots: 'noindex, nofollow' }
}

/** The packing station with this order open on the bench: a draft resumes where it stopped. */
export default async function PackingOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.test(id)) notFound()
  return (
    <Suspense fallback={<Loading />}>
      <PackingClient orderId={id} />
    </Suspense>
  )
}

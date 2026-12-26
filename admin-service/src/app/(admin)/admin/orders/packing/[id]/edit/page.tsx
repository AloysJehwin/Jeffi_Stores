import { recordId } from '@/lib/admin/record-id'
import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import PackingClient from '../../PackingClient'
import Loading from '../../loading'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('admin.packing')
  return { title: t('metaTitle'), robots: 'noindex, nofollow' }
}

/** The packing station with this order open on the bench: a draft resumes where it stopped. */
export default async function PackingOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const id = recordId((await params).id)
  return (
    <Suspense fallback={<Loading />}>
      <PackingClient orderId={id} />
    </Suspense>
  )
}

import { Suspense } from 'react'
import { useTranslations } from 'next-intl'
import { PageBody, PageHeader } from '@/components/admin/kit'
import ReturnsTabs from './_components/ReturnsTabs'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export default function AdminReturnsPage() {
  const t = useTranslations('admin.commerce')
  return (
    <PageBody>
      <PageHeader title={t('returns.title')} description={t('returns.description')} />
      <Suspense fallback={null}>
        <ReturnsTabs />
      </Suspense>
    </PageBody>
  )
}

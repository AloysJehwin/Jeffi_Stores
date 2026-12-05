import { Suspense } from 'react'
import { useTranslations } from 'next-intl'
import { PageBody, PageHeader } from '@/components/admin/kit'
import ReplacementsTabs from './_components/ReplacementsTabs'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export default function AdminReplacementsPage() {
  const t = useTranslations('admin.commerce')
  return (
    <PageBody>
      <PageHeader title={t('replacements.title')} description={t('replacements.description')} />
      <Suspense fallback={null}>
        <ReplacementsTabs />
      </Suspense>
    </PageBody>
  )
}

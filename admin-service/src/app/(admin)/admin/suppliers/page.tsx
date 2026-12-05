import { Suspense } from 'react'
import { useTranslations } from 'next-intl'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import SuppliersClient from './_components/SuppliersClient'

export const dynamic = 'force-dynamic'

export default function SuppliersPage() {
  const t = useTranslations('admin.commerce')
  return (
    <PageBody>
      <PageHeader title={t('suppliers.page.title')} description={t('suppliers.page.description')} />
      <Suspense fallback={null}>
        <SuppliersClient />
      </Suspense>
    </PageBody>
  )
}

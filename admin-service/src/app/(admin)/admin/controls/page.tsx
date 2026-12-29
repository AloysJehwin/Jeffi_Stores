import { headers } from 'next/headers'
import { getTranslations } from 'next-intl/server'
import { Lock } from 'lucide-react'
import { getAllCategories, getAllBrands } from '@/lib/queries'
import { getSpecFilterFields } from '@/lib/catalog/product-attribute-filters'
import { isStoreOwner } from '@/lib/auth/scopes'
import { EmptyState, PageBody } from '@/components/admin/kit'
import ControlsClient from './ControlsClient'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// The store owner's alone, as every Controls route checks too: a team member or a controller session sees why not.
export default async function ControlsPage() {
  if (!isStoreOwner((await headers()).get('x-user-role') || '')) {
    const t = await getTranslations('admin.core')
    return (
      <PageBody>
        <EmptyState icon={<Lock className="h-5 w-5" />} title={t('controls.jobs.ownerOnlyTitle')} body={t('controls.jobs.ownerOnlyBody')} />
      </PageBody>
    )
  }
  const [categories, brands, specFields] = await Promise.all([
    getAllCategories().catch(() => []),
    getAllBrands().catch(() => []),
    getSpecFilterFields(),
  ])
  return <ControlsClient categories={categories || []} brands={brands || []} specFields={specFields} />
}

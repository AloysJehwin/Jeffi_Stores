import { getTranslations } from 'next-intl/server'
import { TaxonomyIndexSkeleton } from '@/components/visitor/skeletons/listing'
import { studioSkeleton } from '@/components/visitor/skeletons/studio'

// In (index) so this skeleton covers /brands only: above [slug] it was sent first on every detail page.
export default async function Loading() {
  const t = await getTranslations('storefront.brands')
  const own = <TaxonomyIndexSkeleton kind="brand" title={t('title')} subtitle={t('subtitle')} />
  return (await studioSkeleton('brands', own)) ?? own
}

import { getTranslations } from 'next-intl/server'
import { TaxonomyIndexSkeleton } from '@/components/visitor/skeletons/listing'
import { studioSkeleton } from '@/components/visitor/skeletons/studio'

// In (index) so this skeleton covers /categories only: above [slug] it was sent first on every detail page.
export default async function Loading() {
  const t = await getTranslations('storefront.categories')
  const own = <TaxonomyIndexSkeleton kind="category" title={t('title')} subtitle={t('subtitle')} />
  return (await studioSkeleton('categories', own)) ?? own
}

import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { getStoreIdentity } from '@/lib/catalog/site-controls'
import { withStoreName } from '@/lib/catalog/listing-seo'
import { getStoreRegion } from '@/lib/region/store-region-server'
import AccessibilityStatement from '@/components/visitor/AccessibilityStatement'

export async function generateMetadata(): Promise<Metadata> {
  const [identity, t] = await Promise.all([getStoreIdentity(), getTranslations('common.accessibility')])
  return { title: withStoreName(t('metaTitle'), identity.name), description: t('intro', { name: identity.name }), robots: { index: true, follow: true } }
}

// Generic, translated, and served without a session: every store carries it, linked from its footer.
export default async function AccessibilityPage() {
  const [identity, region] = await Promise.all([getStoreIdentity(), getStoreRegion()])
  return <AccessibilityStatement name={identity.name} email={identity.email || null} kind="store" abroad={!region.isIndia} />
}

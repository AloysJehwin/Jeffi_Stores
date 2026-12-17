import { getTranslations } from 'next-intl/server'
import { ecomMetadata } from '@controller/lib/ecom/seo'
import AccessibilityStatement from '@/components/visitor/AccessibilityStatement'

export const dynamic = 'force-dynamic'

// The platform's support address, as in the footer and the legal pages.
const SUPPORT_EMAIL = 'support@jeffistores.in'

export async function generateMetadata() {
  const t = await getTranslations('common.accessibility')
  return ecomMetadata({ path: '/accessibility', title: t('metaTitle'), description: t('intro', { name: 'Jeffi Commerce' }) })
}

export default function EcomAccessibilityPage() {
  return <AccessibilityStatement name="Jeffi Commerce" email={SUPPORT_EMAIL} kind="platform" />
}

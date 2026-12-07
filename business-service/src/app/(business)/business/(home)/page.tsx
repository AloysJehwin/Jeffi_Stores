import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { bp } from '@/lib/shared/business-path'
import { getStoreIdentity } from '@/lib/catalog/site-controls'
import { getPageSections, loadSectionData } from '@/lib/catalog/homepage-model'
import { rowAudience } from '@/lib/catalog/homepage-sections'
import { CartProvider } from '@/contexts/CartContext'
import BusinessHeader from '@/components/business/Header'
import BusinessPublicHeader from '@/components/business/PublicHeader'
import LanguageSwitcher from '@/components/i18n/LanguageSwitcher'
import HomeSections from '@/components/visitor/home/HomeSections'
import { previewRows } from '@/lib/site/preview'
import BusinessHomeProvider from '@/components/visitor/home/business/BusinessHomeProvider'
import { businessHomeQuery } from '@/components/visitor/home/business/business-home'
import BusinessLanding, { getBusinessAuthState } from '../_components/BusinessLanding'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const identity = await getStoreIdentity()
  const t = await getTranslations('business.home')
  return {
    title: t('metaTitle', { name: identity.name }),
    description: t('metaDescription'),
  }
}

export default async function BusinessHomePage({ searchParams }: { searchParams: Promise<{ layout?: string; preview?: string }> }) {
  const hdrs = await headers()
  const host = hdrs.get('x-forwarded-host') ?? hdrs.get('host') ?? ''
  const authState = await getBusinessAuthState()
  const params = await searchParams
  // Admin preview: a signed token names the draft to render (a homepage or Site Builder draft).
  const { surface, draft, selectable } = await previewRows(params.preview, params.layout)

  // The business homepage when one is published and the plan has it; otherwise the store's rows
  // come back, and the landing (or, for a signed-in business, the catalog) stands in.
  const sections = await getPageSections({ surface, page: 'home', audience: 'business', draft })
  if (!sections.some(s => rowAudience(s) === 'business')) {
    if (authState === 'approved') redirect(bp('/business/products', host))
    return <BusinessLanding host={host} authState={authState} />
  }

  const data = await loadSectionData(sections, { surface, page: 'home', audience: 'business', draft })
  const approved = authState === 'approved'
  const portal = approved ? 'business' : 'storefront'

  return (
    <CartProvider>
      <div className="bg-surface min-h-screen">
        {approved ? <BusinessHeader /> : <BusinessPublicHeader authState={authState} />}

        <main className="pt-16 lg:pt-20">
          <BusinessHomeProvider query={businessHomeQuery(sections)} approved={approved} host={host}>
            <HomeSections sections={sections} data={data} portal={portal} selectable={selectable} />
          </BusinessHomeProvider>
        </main>
        {/* Approved accounts choose on their account page. */}
        {!approved && (
          <footer>
            <LanguageSwitcher showLabel className="flex justify-center px-4 py-5" />
          </footer>
        )}
      </div>
    </CartProvider>
  )
}

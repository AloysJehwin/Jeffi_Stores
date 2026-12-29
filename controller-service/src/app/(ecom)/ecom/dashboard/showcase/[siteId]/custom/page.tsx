import { notFound } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { getOwnedShowcase } from '@/lib/showcase/store'
import { showcasePreviewUrl } from '@/lib/showcase/host'
import { customState, priceFor } from '@controller/lib/showcase-custom/flow'
import { priceText } from '@controller/lib/showcase-custom/price-text'
import { customDesignOn } from '@controller/lib/showcase-custom/switch'
import { customView } from '@controller/lib/showcase-custom/view'
import { wishesFromCall } from '@controller/lib/showcase-custom/wishes'
import PageHeader from '../../../_components/PageHeader'
import CustomDesign from './CustomDesign'

export const dynamic = 'force-dynamic'
export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('showcaseCustom.title') }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A Showcase's custom design, made from its owner's wishes for a price. Only its owner; nothing while the switch is off.
 *  The way back is the trail over the title; the price stands under it only while there is something to order. */
export default async function ShowcaseCustomPage({ params, searchParams }: { params: Promise<{ siteId: string }>; searchParams: Promise<{ tenant?: string }> }) {
  if (!customDesignOn()) notFound()
  const [{ siteId }, { tenant: tenantSlug }] = await Promise.all([params, searchParams])
  const { owner, tenant } = await loadOwnerContext({ tenantSlug })
  const site = UUID_RE.test(siteId) ? await getOwnedShowcase(siteId, owner.id) : null
  if (!site) notFound()
  const state = await customState(site)
  const [t, locale] = await Promise.all([getTranslations('controller.ecom'), getLocale()])
  const price = await priceFor(site, state.ok ? state.design : null).catch(() => null)
  const nowUrl = site.status === 'live' ? showcasePreviewUrl(site.slug) : null
  const view = state.ok ? customView(state.design, price) : null
  const asking = !view || view.stage === 'wishes' || view.stage === 'failed' || view.stage === 'dropped'
  const query = `?tenant=${encodeURIComponent(tenant.slug)}`
  return (
    <>
      <div className="break-words">
        <PageHeader
          crumbs={[
            { label: t('shared.serviceName.showcase'), href: `/dashboard/showcase${query}` },
            { label: site.business?.name || t('showcase.actions.site'), href: `/dashboard/showcase/${site.id}${query}` },
          ]}
          title={t('showcaseCustom.title')}
          description={!asking ? undefined : price ? t('showcaseCustom.intro', { price: priceText(price, locale) }) : t('showcaseCustom.introNoPrice')}
        />
      </div>
      <CustomDesign
        siteId={site.id}
        tenantSlug={tenant.slug}
        siteName={site.business?.name ?? ''}
        initial={view}
        callWishes={wishesFromCall(site.content)}
        price={price}
        nowUrl={nowUrl}
      />
    </>
  )
}

import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { getLocale, getTranslations } from 'next-intl/server'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { getOwnedShowcase } from '@/lib/showcase/store'
import { showcasePreviewUrl } from '@/lib/showcase/host'
import { customState } from '@controller/lib/showcase-custom/flow'
import { CUSTOM_PRICE_INR, customDesignOn } from '@controller/lib/showcase-custom/switch'
import { customView } from '@controller/lib/showcase-custom/view'
import { wishesFromCall } from '@controller/lib/showcase-custom/wishes'
import PageHeader from '../../../_components/PageHeader'
import Truncate from '../../Truncate'
import CustomDesign from './CustomDesign'

export const dynamic = 'force-dynamic'
export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('showcaseCustom.title') }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const secondary =
  'inline-flex max-w-full items-center gap-1.5 rounded-full border border-border-default px-4 py-2 max-md:py-1.5 text-sm font-semibold text-foreground transition-colors hover:bg-surface-secondary max-md:min-h-control'

/** A Showcase's custom design, made from its owner's wishes for a price. Only its owner; nothing while the switch is off. */
export default async function ShowcaseCustomPage({ params, searchParams }: { params: Promise<{ siteId: string }>; searchParams: Promise<{ tenant?: string }> }) {
  if (!customDesignOn()) notFound()
  const [{ siteId }, { tenant: tenantSlug }] = await Promise.all([params, searchParams])
  const { owner, tenant } = await loadOwnerContext({ tenantSlug })
  const site = UUID_RE.test(siteId) ? await getOwnedShowcase(siteId, owner.id) : null
  if (!site) notFound()
  const state = await customState(site)
  const [t, locale] = await Promise.all([getTranslations('controller.ecom'), getLocale()])
  const price = formatPlatformMoney(CUSTOM_PRICE_INR, { fractionDigits: 0, locale })
  const nowUrl = site.status === 'live' ? showcasePreviewUrl(site.slug) : null
  return (
    <>
      <div className="break-words">
        <PageHeader
          eyebrow={t('shared.serviceName.showcase')}
          title={t('showcaseCustom.title')}
          description={t('showcaseCustom.intro', { price })}
          actions={
            <Link href={`/dashboard/showcase/${site.id}?tenant=${encodeURIComponent(tenant.slug)}`} className={secondary}>
              <ArrowLeft className="h-4 w-4 shrink-0 rtl:rotate-180" /> <Truncate>{t('showcase.actions.site')}</Truncate>
            </Link>
          }
        />
      </div>
      <CustomDesign
        siteId={site.id}
        tenantSlug={tenant.slug}
        siteName={site.business?.name ?? ''}
        initial={state.ok ? customView(state.design) : null}
        callWishes={wishesFromCall(site.content)}
        priceInr={CUSTOM_PRICE_INR}
        nowUrl={nowUrl}
      />
    </>
  )
}

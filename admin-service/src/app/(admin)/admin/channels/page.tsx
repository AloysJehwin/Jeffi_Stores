import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit'
import ChannelOffers, { type ChannelOfferRow } from '@/components/admin/marketplace/ChannelOffers'
import { getAdminSession } from '@/lib/auth/admin-auth'
import { hasScope } from '@/lib/auth/scopes'
import { storeInIndia } from '@/lib/marketplace/channel-gate'
import { channelOffers } from '@/lib/marketplace/channel-offers'
import { channelPagePath, channelScopes } from '@/lib/marketplace/channels'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// gate: middleware, orders:read (getScopeForPath); each card links only for a reader holding the channel's own scope.
export default async function SalesChannelsPage() {
  const [session, india, host, t, tc] = await Promise.all([
    getAdminSession(),
    storeInIndia(),
    getHost(),
    getTranslations('admin.marketing'),
    getTranslations('admin.core'),
  ])
  const text = (key: string) => (t.has(key) ? t(key) : '')
  const rows: ChannelOfferRow[] = (await channelOffers(india)).map(({ spec, connected }) => ({
    id: spec.id,
    name: spec.name,
    mark: spec.mark,
    // i18n-keys: admin.marketing.marketplace.info.*
    line: text(spec.id === 'amazon' ? 'amazon.page.description' : `marketplace.info.${spec.id}.description`),
    needs: text(`marketplace.info.${spec.id}.needs`),
    connected,
    href: session && hasScope(session.role, session.scopes ?? [], channelScopes(spec.id).read) ? ap(`/admin${channelPagePath(spec)}`, host) : null,
  }))
  return (
    <PageBody>
      <PageHeader title={tc('nav.items.addASalesChannel')} description={t('marketplace.offers.description')} />
      <ChannelOffers rows={rows} />
    </PageBody>
  )
}

import { getTranslations } from 'next-intl/server'
import { EmptyState, PageBody, PageHeader } from '@/components/admin/kit'
import ChannelOffers, { type ChannelOfferRow } from '@/components/admin/marketplace/ChannelOffers'
import { getAdminSession } from '@/lib/auth/admin-auth'
import { hasScope } from '@/lib/auth/scopes'
import { ENQUIRY_PROVIDER } from '@/lib/enquiries/creds'
import { ENQUIRY_SOURCES } from '@/lib/enquiries/sources'
import { storeInIndia } from '@/lib/marketplace/channel-gate'
import { channelOffers, connectedProviders } from '@/lib/marketplace/channel-offers'
import { channelPagePath, channelScopes } from '@/lib/marketplace/channels'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// gate: middleware, orders:read (getScopeForPath); each card links only for a reader holding its own scope.
// Beside the marketplaces, the sites that send enquiries (India only, like their scopes).
export default async function SalesChannelsPage() {
  const [session, india, host, providers, t, tc, tq] = await Promise.all([
    getAdminSession(),
    storeInIndia(),
    getHost(),
    connectedProviders(),
    getTranslations('admin.marketing'),
    getTranslations('admin.core'),
    getTranslations('admin.customers'),
  ])
  const may = (scope: string) => !!session && hasScope(session.role, session.scopes ?? [], scope)
  const text = (key: string) => (t.has(key) ? t(key) : '')
  const channels: ChannelOfferRow[] = (await channelOffers(india, providers)).map(({ spec, connected }) => ({
    id: spec.id,
    name: spec.name,
    mark: spec.mark,
    // i18n-keys: admin.marketing.marketplace.info.*
    line: text(spec.id === 'amazon' ? 'amazon.page.description' : `marketplace.info.${spec.id}.description`),
    needs: text(`marketplace.info.${spec.id}.needs`),
    connected,
    href: may(channelScopes(spec.id).read) ? ap(`/admin${channelPagePath(spec)}`, host) : null,
  }))
  const sources: ChannelOfferRow[] = (india ? ENQUIRY_SOURCES : []).map(s => ({
    id: s.id,
    name: s.name,
    mark: { letters: s.initials, color: null },
    line: tq(s.lineKey),
    needs: tq(s.needsKey),
    connected: providers.has(ENQUIRY_PROVIDER[s.id]),
    href: may('enquiries:read') ? ap(s.settingsPath, host) : null,
  }))
  return (
    <PageBody>
      <PageHeader title={tc('nav.items.addASalesChannel')} description={t('marketplace.offers.description')} />
      {channels.length > 0 ? <ChannelOffers title={tc('search.tabs.marketplaces')} rows={channels} /> : <EmptyState title={t('marketplace.offers.none')} />}
      {sources.length > 0 && <ChannelOffers title={tq('enquiries.sourcesLink')} rows={sources} />}
    </PageBody>
  )
}

import { readSetting, writeSettings } from '@/lib/google-ads/notify'
import { credentialOwnerId } from '@/lib/integrations/owner'
import { listIntegrationCredentials } from '@/lib/tenant-registry'
import { sharedSpec, storeInIndia } from './channel-gate'
import { offeredIn, salesChannels, sharedRouteSpecs, type SalesChannelSpec } from './channels'

// The sales channels a store can add: every channel of the description offered in its country, whether it is
// connected, and whether the menu lists it. The first four keep their place; a newer one joins the menu once it is
// connected or opened from the page that offers them.

const OPENED = 'sales_channels_opened'

export async function openedChannels(): Promise<string[]> {
  try {
    const ids = JSON.parse((await readSetting(OPENED)) ?? '[]')
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

export async function rememberOpened(id: string): Promise<void> {
  const ids = await openedChannels()
  if (!ids.includes(id)) await writeSettings({ [OPENED]: JSON.stringify([...ids, id]) })
}

export interface ChannelOffer {
  spec: SalesChannelSpec
  connected: boolean
  /** In the menu: one of the first four, connected, or opened. */
  listed: boolean
}

/** The credential providers the store has a live connection of its own for. */
export async function connectedProviders(): Promise<Set<string>> {
  const rows = await listIntegrationCredentials(await credentialOwnerId())
  return new Set(rows.filter(r => r.status === 'connected').map(r => r.provider))
}

export async function channelOffers(india: boolean, connected?: Set<string>): Promise<ChannelOffer[]> {
  const [providers, opened] = await Promise.all([connected ?? connectedProviders(), openedChannels()])
  return salesChannels()
    .filter(spec => offeredIn(spec, india))
    .map(spec => {
      const connected = providers.has(spec.provider)
      return { spec, connected, listed: !!spec.own || connected || opened.includes(spec.id) }
    })
}

/** The menu's channels without pages of their own. */
export async function menuChannels(india: boolean): Promise<SalesChannelSpec[]> {
  if (!sharedRouteSpecs().length) return []
  return (await channelOffers(india)).filter(o => o.listed && !o.spec.own).map(o => o.spec)
}

/** What /admin/channels/[channel] shows: a channel without pages of its own, offered in the store's country. */
export async function pageChannel(id: string): Promise<SalesChannelSpec | null> {
  const spec = sharedSpec(id)
  return spec && offeredIn(spec, await storeInIndia()) ? spec : null
}

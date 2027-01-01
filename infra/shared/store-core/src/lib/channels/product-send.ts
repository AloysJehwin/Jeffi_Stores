import { AMAZON_PUSH_DISABLED, amazonConfigured } from '@/lib/amazon/client'
import { pushAmazonStock } from '@/lib/amazon/stock'
import { syncAllProductsToAmazon } from '@/lib/amazon/sync'
import { deleteTakenOff, unlistedOnAmazon } from '@/lib/amazon/taken-off'
import { resolveMarketplaceCreds } from '@/lib/integrations/resolve'
import { loadSellableUnits } from '@/lib/marketplace/catalog-load'
import { submitUnits } from '@/lib/marketplace/listings'
import { getAdapter } from '@/lib/marketplace/registry'
import { pushMarketplaceStock } from '@/lib/marketplace/stock'
import type { MarketplaceChannel, OrderChannel } from '@/lib/marketplace/types'
import { merchantConfigured } from '@/lib/merchant/client'
import { syncAllProductsToMerchant } from '@/lib/merchant/sync'
import { queryMany, queryOne } from '@/lib/shared/db'
import { catalogAccess, lacksCatalogScope, savedCatalog, syncProducts } from '@/lib/social/catalog'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { productScope } from './brand-approvals'
import { runChange, type ChangeOutcome } from './change-log'
import { listedSql } from './product-choice'
import { productChannel, type ProductChannel } from './product-channels'
import { forgetWaiting } from './product-ready'
import { standingSql } from './product-state'
import { ChannelJobBusyError, errorText } from './sync-run'
import type { ChangeActor } from './types'

// "Send now": what the store just chose for a channel, or took off it, reaches the channel at once instead of with the
// next push. Exactly these products, through the channel's own push.

export interface SendOutcome {
  /** What the channel took: listings, offers or options. */
  sent: number
  /** What went off sale there. */
  off: number
  /** Taken off and still on sale there: it goes with a later push. */
  still: number
  /** Stored and shipped by the channel, so its stock there isn't ours to set. */
  theirs: number
  /** What it refused, or what can't go yet, with the reason. */
  problems: { sku: string; error: string }[]
}

export interface Reach {
  connected: boolean
  /** What the store lists can be sent from here. */
  sends: boolean
  /** What it takes off goes off sale at once. */
  takesOff: boolean
}

async function metaCatalog() {
  const [access, catalog] = await Promise.all([resolveTenantId().then(catalogAccess), savedCatalog()])
  return access && catalog && !lacksCatalogScope(access) ? { id: catalog.id, token: access.token } : null
}

/** What can be done on a channel from here, by its account. */
export async function channelReach(channel: ProductChannel): Promise<Reach> {
  const all = (connected: boolean): Reach => ({ connected, sends: connected, takesOff: connected })
  if (channel === 'amazon') return all(await amazonConfigured())
  if (channel === 'gmc') return all(await merchantConfigured())
  if (channel === 'meta_ads') return all(!!(await metaCatalog().catch(() => null)))
  const creds = await resolveMarketplaceCreds(channel).catch(() => null)
  if (!creds) return all(false)
  const adapter = getAdapter(channel, creds)
  return { connected: true, sends: !!adapter.submitListings, takesOff: !adapter.fileOnly }
}

type Sent = Pick<SendOutcome, 'sent' | 'problems'>

/** A push that didn't start (no account, switched off here) says so in its only error. */
function started(r: { errors: { sku: string; error: string }[] }): void {
  const refused = r.errors.find(e => ['__config__', '__disabled__', '__datasource__'].includes(e.sku))
  if (refused) throw new Error(refused.error)
}

async function toAmazon(ids: string[], remove: boolean): Promise<Sent> {
  if (AMAZON_PUSH_DISABLED) throw new Error('Amazon push is disabled in this environment')
  const on = await listedOf('amazon', ids)
  const r = on.length ? await syncAllProductsToAmazon(productScope(on)) : null
  if (r) started(r)
  const problems = r ? [...r.errors, ...(r.heldBack ?? [])] : []
  if (remove) problems.push(...(await deleteTakenOff(ids)).errors)
  if ((await unlistedOnAmazon(ids)).some(l => l.takenOff && l.mfn && l.pushed_qty !== 0)) await pushAmazonStock()
  return { sent: r?.synced ?? 0, problems }
}

async function toMarketplace(channel: MarketplaceChannel, ids: string[]): Promise<Sent> {
  const creds = await resolveMarketplaceCreds(channel)
  if (!creds) throw new Error('Connect the account first.')
  const adapter = getAdapter(channel, creds)
  const out: Sent = { sent: 0, problems: [] }
  if (adapter.submitListings) {
    const units = await loadSellableUnits(channel, { productIds: ids, listed: true })
    const missing = units.filter(u => !['mapped', 'submitted', 'live'].includes(u.listing?.status ?? ''))
    if (missing.length) {
      const r = await submitUnits(channel, adapter, creds, missing.map(u => u.key))
      const sku = new Map(missing.map(u => [u.key, u.ourSku || u.name]))
      out.sent = r.submitted
      out.problems = r.skipped.map(s => ({ sku: sku.get(s.key) ?? s.key, error: s.reason }))
    }
  }
  // The stock of what is new there, and 0 for what is off.
  if (!adapter.fileOnly) await pushMarketplaceStock(channel, { onlyIfChanged: true })
  return out
}

/** Takes the stock numbers of some products to a sales channel now: `file` where they go with the next stock file,
 *  `later` when another run holds the channel. */
export async function sendStock(channel: OrderChannel, products?: string[]): Promise<{ sent: 'now' | 'later' | 'file' | 'no_account'; problem: string | null }> {
  const creds = channel === 'amazon' ? await amazonConfigured() : await resolveMarketplaceCreds(channel)
  if (!creds) return { sent: 'no_account', problem: null }
  if (creds !== true && getAdapter(channel as MarketplaceChannel, creds).fileOnly) return { sent: 'file', problem: null }
  if (channel === 'amazon' && AMAZON_PUSH_DISABLED) return { sent: 'later', problem: null }
  try {
    const run = channel === 'amazon' ? await pushAmazonStock(products) : await pushMarketplaceStock(channel, { onlyIfChanged: true, products })
    return { sent: 'now', problem: run?.errors?.[0]?.message ?? null }
  } catch (e) {
    if (e instanceof ChannelJobBusyError) return { sent: 'later', problem: null }
    return { sent: 'later', problem: errorText(e) }
  }
}

async function toGoogle(ids: string[]): Promise<Sent> {
  const r = await syncAllProductsToMerchant(productScope(ids))
  started(r)
  return { sent: r.synced, problems: r.errors }
}

async function listedOf(channel: ProductChannel, ids: string[]): Promise<string[]> {
  return (await queryMany<{ id: string }>(`SELECT p.id::text FROM products p WHERE p.id = ANY($1::uuid[]) AND ${listedSql(channel)}`, [ids])).map(r => r.id)
}

/** What of these products is on sale there although the store doesn't list it; `theirs` of it can't be changed from here. */
async function leftThere(channel: ProductChannel, ids: string[]): Promise<{ still: number; theirs: number }> {
  const row = await queryOne<{ still: number; theirs: number }>(
    `SELECT COALESCE(sum(s.still), 0)::int AS still, COALESCE(sum(s.kept), 0)::int AS theirs
       FROM products p CROSS JOIN LATERAL ${standingSql(channel)} s WHERE p.id = ANY($1::uuid[])`,
    [ids]
  )
  return row ?? { still: 0, theirs: 0 }
}

async function send(channel: ProductChannel, ids: string[], remove: boolean): Promise<SendOutcome> {
  if (channel === 'meta_ads') {
    const to = await metaCatalog()
    if (!to) throw new Error('Connect the account first.')
    const r = await syncProducts(to.id, to.token, ids)
    return { sent: r.sent, off: r.removed, still: 0, theirs: 0, problems: [] }
  }
  const before = await leftThere(channel, ids)
  const done = channel === 'amazon' ? await toAmazon(ids, remove) : channel === 'gmc' ? await toGoogle(ids) : await toMarketplace(channel, ids)
  const after = await leftThere(channel, ids)
  return { ...done, off: Math.max(0, before.still - after.still), still: after.still - after.theirs, theirs: after.theirs }
}

export interface SendOptions {
  /** Also delete at Amazon what the store took off there. */
  remove?: boolean
}

/** Sends these products to the channel: the ones listed there go up, the others go off sale. Logged as one change. */
export async function sendNow(channel: ProductChannel, productIds: string[], opts: SendOptions, actor: ChangeActor): Promise<ChangeOutcome<SendOutcome>> {
  const { name } = productChannel(channel)
  const remove = !!opts.remove && channel === 'amazon'
  const count = `${productIds.length} ${productIds.length === 1 ? 'product' : 'products'}`
  // The log shows what came of it: nobody waits for the answer when it is many.
  const after: Record<string, number> = { products: productIds.length }
  const outcome = await runChange(
    {
      channel,
      action: remove ? 'products.delete' : 'products.send',
      entityType: 'product',
      entityId: productIds.length === 1 ? productIds[0] : null,
      summary: remove ? `${count}: listings deleted at ${name}` : `${count} sent to ${name}`,
      after,
      validate: () => (productIds.length ? [] : ['There is nothing to send.']),
      apply: async () => {
        const { problems, ...r } = await send(channel, productIds, remove)
        Object.assign(after, r, { problems: problems.length })
        return { ...r, problems }
      },
    },
    actor,
    false
  )
  forgetWaiting()
  return outcome
}

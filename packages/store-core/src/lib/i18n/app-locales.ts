// The languages an app offers its signed-in people: staff, business buyers, a store's owner. The storefront's are the
// store's own list (store-locales.ts).
import { offeredLocales, staffLocaleChoices, type Locale } from '@jeffi/i18n'
import { controlPlanePool } from '@/lib/tenant-registry/shared'
import type { LocalePrincipal } from './preference'
import { getAppRegion } from './store-formatters'
import type { IntlApp } from './surfaces'

const TTL_MS = 60_000
const owners = new Map<string, { country: string | null; expiresAt: number }>()

/** The country of an owner's store abroad, null while all of theirs are in India. */
async function ownerCountry(id: string): Promise<string | null> {
  const hit = owners.get(id)
  if (hit && Date.now() < hit.expiresAt) return hit.country
  const { rows } = await controlPlanePool().query<{ country: string }>(
    `SELECT t.country FROM owner_tenants ot JOIN tenants t ON t.id = ot.tenant_id
      WHERE ot.owner_id = $1 AND COALESCE(t.country, 'IN') <> 'IN' ORDER BY ot.created_at DESC LIMIT 1`,
    [id],
  )
  const country = rows[0]?.country ?? null
  if (owners.size > 1000) owners.clear()
  owners.set(id, { country, expiresAt: Date.now() + TTL_MS })
  return country
}

/** Never throws: without an answer the live ones are on offer. */
export async function getAppLocales(app: IntlApp, principal?: LocalePrincipal | null): Promise<Locale[]> {
  try {
    if (app === 'admin' || app === 'business') return staffLocaleChoices((await getAppRegion(app)).country)
    if (principal?.type === 'owner') return staffLocaleChoices(await ownerCountry(principal.id))
  } catch (error) {
    console.error('[i18n] could not read the languages on offer', error)
  }
  return offeredLocales()
}

import { redirect } from 'next/navigation'
import { INDIA_REGION } from '@jeffi/i18n'
import { hasService } from '@/lib/tenant-registry'
import { readTenantRegion } from '@controller/lib/region/tenant-region'

const ADD_STORE_HREF = '/dashboard/add-store'

/** Store-only console pages (nav `requires: 'store'`) call this after loadOwnerContext(): a workspace without the store goes to Add a store. */
export function requireStore(tenant: { service_types?: string[] | null }): void {
  if (!hasService(tenant, 'store')) redirect(ADD_STORE_HREF)
}

/** Pages only an Indian store has (nav `indiaOnly`) call this after loadOwnerContext(): a store abroad goes to its overview. */
export async function requireIndia(tenant: { id: string }): Promise<void> {
  const region = await readTenantRegion(tenant.id).catch(() => INDIA_REGION)
  if (!region.isIndia) redirect('/dashboard')
}

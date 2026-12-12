import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit'
import { getSiteControls } from '@/lib/catalog/site-controls'
import { ap } from '@/lib/shared/admin-path'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { controlPlanePool } from '@/lib/tenant-registry'
import { PROVIDER_IDS, getProvider, providerStates } from '@/lib/shipping/providers'
import { Suspense } from 'react'
import type { DeliveryMode } from './DelhiveryPageClient'
import DelhiveryTabs, { type CarrierTab } from './_components/DelhiveryTabs'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// A carrier tab per connected carrier. Jeffi Stores (kind 'flagship') ships on the central accounts; others are own or platform per carrier.
async function resolveCarriers(): Promise<CarrierTab[]> {
  const id = await billingTenantId()
  const [states, kind] = await Promise.all([
    providerStates(id),
    controlPlanePool()
      .query(`SELECT kind FROM tenants WHERE id = $1`, [id])
      .then(r => r.rows[0]?.kind as string | undefined)
      .catch(() => undefined),
  ])
  const connected = PROVIDER_IDS.filter(p => states[p] !== 'not_connected')
  // Nothing connected yet: keep Delhivery's tab so the page is never empty.
  return (connected.length ? connected : (['delhivery'] as const)).map(p => ({
    id: p,
    label: getProvider(p).label,
    mode: (kind === 'flagship' ? 'central' : states[p] === 'own' ? 'own' : 'platform') as DeliveryMode,
  }))
}

export default async function DelhiveryPage() {
  const [c, carriers] = await Promise.all([getSiteControls(), resolveCarriers()])
  const t = await getTranslations('admin.commerce')

  return (
    <PageBody>
      <PageHeader back={{ href: ap('/admin/orders'), label: t('delhivery.ordersBack') }} title={t('delhivery.tabs.pickups')} description={t('delhivery.description')} />

      <Suspense fallback={null}>
        <DelhiveryTabs
          carriers={carriers}
          defaultWarehouse={{
            pickupLocation: c.values.pickupLocation,
            sellerName: c.values.sellerName,
            sellerAddress: c.values.sellerAddress,
            sellerPhone: c.values.sellerPhone,
            originPincode: c.values.delhiveryOriginPincode,
          }}
        />
      </Suspense>
    </PageBody>
  )
}

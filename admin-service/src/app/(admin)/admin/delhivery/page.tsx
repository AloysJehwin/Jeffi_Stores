import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit'
import { getSiteControls } from '@/lib/catalog/site-controls'
import { ap } from '@/lib/shared/admin-path'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { controlPlanePool } from '@/lib/tenant-registry'
import { Suspense } from 'react'
import DelhiveryPageClient, { type DeliveryMode } from './DelhiveryPageClient'
import DelhiveryTabs from './_components/DelhiveryTabs'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// A tenant's mode comes from the control-plane row; Jeffi Stores (kind 'flagship') ships on the central account.
async function resolveDeliveryMode(): Promise<DeliveryMode> {
  const res = await controlPlanePool()
    .query(`SELECT own_delhivery, kind FROM tenants WHERE id = $1`, [await billingTenantId()])
    .catch(() => null)
  const row = res?.rows[0]
  if (row?.kind === 'flagship') return 'central'
  return row?.own_delhivery ? 'own' : 'platform'
}

export default async function DelhiveryPage() {
  const [c, deliveryMode] = await Promise.all([getSiteControls(), resolveDeliveryMode()])
  const t = await getTranslations('admin.commerce')

  return (
    <PageBody>
      <PageHeader back={{ href: ap('/admin/orders'), label: t('delhivery.ordersBack') }} title="Delhivery" description={t('delhivery.description')} />

      <Suspense fallback={null}>
        <DelhiveryTabs
          pickups={
            <DelhiveryPageClient
              deliveryMode={deliveryMode}
              defaultWarehouse={{
                pickupLocation: c.values.pickupLocation,
                sellerName: c.values.sellerName,
                sellerAddress: c.values.sellerAddress,
                sellerPhone: c.values.sellerPhone,
                originPincode: c.values.delhiveryOriginPincode,
              }}
            />
          }
        />
      </Suspense>
    </PageBody>
  )
}

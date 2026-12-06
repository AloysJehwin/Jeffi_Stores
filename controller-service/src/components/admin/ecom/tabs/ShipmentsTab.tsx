import { useTranslations } from 'next-intl'
import type { ShipmentRow } from '@controller/lib/orders/tenant-shipments-shared'
import { Section } from '../EcomUI'
import ShipmentsTable from '../detail/ShipmentsTable'
import BillingReconcile from './BillingReconcile'

export default function ShipmentsTab({ tenantId, ownDelhivery, shipments }: { tenantId: string; ownDelhivery: boolean; shipments: ShipmentRow[] }) {
  const t = useTranslations('controller.console')
  return (
    <div className="space-y-5 sm:space-y-6 min-w-0">
      <Section title={t('tenantTabs.shipments.title')}>
        <p className="text-xs text-foreground-muted mb-4">
          {ownDelhivery ? t('tenantTabs.shipments.ownDelhivery') : t('tenantTabs.shipments.platformDelhivery')}
        </p>
        <ShipmentsTable tenantId={tenantId} ownDelhivery={ownDelhivery} shipments={shipments} />
        {shipments.length >= 100 && <p className="text-xs text-foreground-muted mt-3">{t('tenantTabs.shipments.latest')}</p>}
      </Section>
      {!ownDelhivery && (
        <Section title={t('tenantTabs.shipments.reconciliation')}>
          <BillingReconcile tenantId={tenantId} />
        </Section>
      )}
    </div>
  )
}

import { useTranslations } from 'next-intl'
import type { ShipmentRow } from '@controller/lib/orders/tenant-shipments-shared'
import { Section } from '../EcomUI'
import ShipmentsTable from '../detail/ShipmentsTable'
import BillingReconcile from './BillingReconcile'

export default function ShipmentsTab({ tenantId, ownDelhivery, ownShiprocket = false, shipments }: { tenantId: string; ownDelhivery: boolean; ownShiprocket?: boolean; shipments: ShipmentRow[] }) {
  const t = useTranslations('controller.console')
  return (
    <div className="space-y-5 sm:space-y-6 max-md:space-y-4 min-w-0">
      <Section title={t('tenantTabs.shipments.title')}>
        <p className="text-xs text-foreground-muted mb-4">
          {t('tenantTabs.shipments.accounts', { delhivery: ownDelhivery ? t('tenantTabs.shipments.own') : t('tenantTabs.shipments.platform'), shiprocket: ownShiprocket ? t('tenantTabs.shipments.own') : t('tenantTabs.shipments.platform') })}
        </p>
        <ShipmentsTable tenantId={tenantId} ownDelhivery={ownDelhivery} ownShiprocket={ownShiprocket} shipments={shipments} />
        {shipments.length >= 100 && <p className="text-xs text-foreground-muted mt-3">{t('tenantTabs.shipments.latest')}</p>}
      </Section>
      {(!ownDelhivery || !ownShiprocket) && (
        <Section title={t('tenantTabs.shipments.reconciliation')}>
          <BillingReconcile tenantId={tenantId} />
        </Section>
      )}
    </div>
  )
}

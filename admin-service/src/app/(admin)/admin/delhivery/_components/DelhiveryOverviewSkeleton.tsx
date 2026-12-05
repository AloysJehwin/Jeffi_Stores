import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingSection, LoadingTable } from '@/components/admin/kit/skeleton'

/** The Delhivery overview body while its data loads. */
export default function DelhiveryOverviewSkeleton() {
  const t = useTranslations('admin.commerce')
  const zoneNumeric = [t('delhivery.kpi.delivered'), t('delhivery.col.avgDays'), t('delhivery.col.promised'), t('delhivery.col.withinPromise')]
  return (
    <>
      <LoadingKpis
        labels={[
          t('delhivery.kpi.shipments'),
          t('delhivery.kpi.delivered'),
          t('delhivery.kpi.inTransit'),
          t('delhivery.kpi.ndr'),
          t('delhivery.kpi.rtoRate'),
          t('delhivery.kpi.transitTime'),
          t('delhivery.kpi.onTime'),
          t('delhivery.kpi.freightPerOrder'),
          t('delhivery.kpi.freightBilled'),
          t('delhivery.kpi.codCollected'),
          t('delhivery.kpi.codRemitted'),
          t('delhivery.kpi.pickupRequests'),
        ]}
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <LoadingSection title={t('delhivery.section.attention')} lines={3} />
        <LoadingSection title={t('delhivery.section.pickupsNotCollected')}>
          <LoadingTable
            bare
            rows={4}
            columns={[t('delhivery.col.pickupDateShort'), t('delhivery.col.request'), 'AWBs', t('delhivery.col.status'), t('delhivery.col.raised')]}
            numeric={['AWBs']}
          />
        </LoadingSection>
      </div>
      <LoadingChart title={t('delhivery.section.shippedDelivered')} />
      <LoadingSection title={t('delhivery.section.zoneTime')}>
        <LoadingTable bare rows={5} columns={[t('delhivery.col.zone'), ...zoneNumeric]} numeric={zoneNumeric} />
      </LoadingSection>
    </>
  )
}

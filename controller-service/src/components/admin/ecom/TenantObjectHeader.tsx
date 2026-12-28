import type { TenantDetailData } from '@controller/lib/ecom/detail'
import { useLocale, useTranslations } from 'next-intl'
import { DetailHeader } from '@/components/admin/kit/actions'
import { badgeCls } from '@/components/admin/kit/tones'
import { archiveRetentionDays } from '@/lib/tenant-registry/archives'
import { CLOUD_LABEL, FlagshipBadge, TenantStatus, abroadText, storeHost } from './cells'
import TenantActions from './TenantActions'
import PurgeCustomerButton from './PurgeCustomerButton'
import DeleteCustomerButton from './DeleteCustomer'
import KpiStrip from './detail/KpiStrip'
import { apiServices, type DetailSection } from './detail/labels'

export { apiServices }

/**
 * Shared header for the four tenant detail pages (Store, Instance, Status, Billing): title, actions and
 * that page's own KPIs. Each page lives under its own list's path prefix because the sidebar marks a group
 * active with startsWith(href + '/').
 */
export default function TenantObjectHeader({ d, back, section }: { d: TenantDetailData; back: { href: string; label: string }; section: DetailSection }) {
  const { t, job } = d
  const tr = useTranslations('controller.console')
  const locale = useLocale()
  const abroad = d.isStore ? abroadText(t, locale) : null
  // Jeffi Stores shows the same controls, disabled: the release pipeline deploys it (the API refuses them too).
  const locked = t.kind === 'flagship' ? tr('tenantDetail.pipelineReason') : undefined
  // A customer without a store (a site, Messaging or Documents alone) gets Delete, which keeps invoices and payments.
  const payPerUse = !d.isStore && t.kind !== 'flagship'
  return (
    <div className="space-y-4 min-w-0">
      <DetailHeader
        back={back}
        title={t.display_name}
        status={
          <>
            {t.kind === 'flagship' && <FlagshipBadge />}
            {d.isStore && <span className={badgeCls('muted')}>{CLOUD_LABEL[t.cloud] ?? t.cloud}</span>}
            {abroad && <span className={badgeCls('muted')}>{abroad}</span>}
          </>
        }
        // Where the customer stands goes below the actions; its kind, cloud and country stay by the name.
        states={
          <>
            <TenantStatus status={t.status} />
            {d.kycPending && <span className={badgeCls('amber')}>{tr('tenantDetail.header.reviewPending')}</span>}
          </>
        }
        subtitle={<span className="break-all">{d.isStore ? storeHost(t) : tr('tenantDetail.header.apiWorkspaceNoStore', { services: apiServices(t, tr) })}</span>}
        identifiers={[
          { label: tr('tenantDetail.header.slug'), value: t.slug },
          { label: tr('tenantDetail.header.id'), value: t.id, copy: true },
        ]}
        actions={
          d.isStore || payPerUse ? (
            <>
              {d.isStore && (
                <TenantActions
                  tenantId={t.id}
                  slug={t.slug}
                  status={t.status}
                  instanceState={t.instance_state}
                  jobStatus={job?.status ?? null}
                  jobStep={job?.step ?? null}
                  rolledBack={(job?.created_resources as Record<string, unknown> | null)?.rolledBack === true}
                  retentionDays={archiveRetentionDays()}
                  locked={locked}
                />
              )}
              {d.isStore && d.purgeable && <PurgeCustomerButton tenantId={t.id} slug={t.slug} afterHref="/tenants?tab=list" />}
              {payPerUse && <DeleteCustomerButton tenantId={t.id} />}
            </>
          ) : undefined
        }
      />
      <KpiStrip d={d} section={section} />
    </div>
  )
}

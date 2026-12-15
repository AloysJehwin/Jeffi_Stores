import { getTranslations } from 'next-intl/server'
import { Section } from '@controller/components/admin/ecom/EcomUI'
import MessagingSenders from '@controller/components/admin/ecom/detail/MessagingSenders'
import { listTenantSenders } from '@/lib/messaging/tenant-senders'
import { getSmsDltConfig } from '@/lib/providers/sms-dlt'
import { getMessagingAddon, messagingEntitlement } from '@/lib/billing/messaging-addon'
import { platformDefaultSenders } from '@/lib/shared/messaging'
import { PLATFORM_TENANT_ID } from '@/lib/messaging/audiences'

/** Store page → SMS & WhatsApp numbers: the store's add-on and the senders the platform assigns it. */
export default async function NumbersTab({ tenantId, storeName }: { tenantId: string; storeName: string }) {
  const t = await getTranslations('controller.console')
  const flagship = tenantId === PLATFORM_TENANT_ID
  const data = await Promise.all([
    getMessagingAddon(tenantId),
    listTenantSenders(tenantId),
    messagingEntitlement(tenantId, { maxAgeMs: 0 }),
    getSmsDltConfig(null).catch(() => null),
    flagship ? platformDefaultSenders().catch(() => undefined) : undefined,
  ])
    // The inbox number (Conversations > WhatsApp) is the store's own and not assigned here; the ecom portal's are on Numbers.
    .then(([addon, senders, entitlement, dlt, platformDefault]) => ({ addon, senders: senders.filter(s => s.audience === 'customer' || s.audience === 'admin'), entitlement, dltHeaders: dlt?.senderIds ?? [], platformDefault }))
    .catch(() => null)
  return (
    <Section title={t('tenantTabs.numbers.title')}>
      {data ? (
        <MessagingSenders tenantId={tenantId} storeName={storeName} addon={data.addon} senders={data.senders} entitlement={data.entitlement} dltHeaders={data.dltHeaders} platformDefault={data.platformDefault} />
      ) : (
        <p className="text-sm text-foreground-muted">{t('tenantTabs.numbers.loadFailed')}</p>
      )}
    </Section>
  )
}

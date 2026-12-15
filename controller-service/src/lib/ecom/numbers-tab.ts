import { getMessagingAddon } from '@/lib/billing/messaging-addon'
import { getRequestedAddons } from '@/lib/billing/requested-addons'
import { listTenantSenders } from '@/lib/messaging/tenant-senders'
import { PLATFORM_TENANT_ID } from '@/lib/messaging/audiences'
import { lineBillingState } from '@controller/lib/billing/subscription'

// A store's Numbers tab is for the SMS & WhatsApp add-on: picked at signup, on the bill or active. A store that
// already has numbers keeps the tab, so they can still be managed.
export async function showNumbersTab(tenantId: string): Promise<boolean> {
  // Jeffi Stores always has its customer and admin numbers here.
  if (tenantId === PLATFORM_TENANT_ID) return true
  const [status, line, requested, senders] = await Promise.all([
    getMessagingAddon(tenantId).catch(() => null),
    lineBillingState(tenantId, 'messaging_addon', 'both').catch(() => null),
    getRequestedAddons(tenantId).catch(() => [] as string[]),
    listTenantSenders(tenantId).catch(() => []),
  ])
  return !!status?.active || !!line?.lineStatus || requested.includes('messaging') || senders.some(s => s.audience === 'customer' || s.audience === 'admin')
}

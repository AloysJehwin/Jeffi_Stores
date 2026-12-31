import { query, queryOne } from '@jeffi/tenancy'
import { docText } from './doc-text'
import { currentAdminBaseUrlAsync } from './brand'
import { sendStoreMail } from './mail'
import { columnDay, pageDay } from './doc-region'
import { getStoreRegion } from './store-region'

// Tells the store about a supplier's shipment: a notice in the admin (the bell, for whoever may see purchase orders)
// and a mail to the store's business address, both in the store's language. Never fails the supplier's save.

export type ShipmentNotice = 'sent' | 'changed' | 'late' | 'delivered' | 'attention'

export interface NoticeRef { poId: string; poNumber: string; supplierName: string; shipmentId: string; seq: number; expectedOn?: string | null; changed?: string[] }

const SEVERITY: Record<ShipmentNotice, 'info' | 'warning'> = { sent: 'info', changed: 'info', late: 'warning', delivered: 'info', attention: 'warning' }

export async function notifyStore(kind: ShipmentNotice, ref: NoticeRef, { mail = kind !== 'delivered' } = {}): Promise<void> {
  try {
    const store = await queryOne<{ locale: string | null; email: string | null }>(
      `SELECT (SELECT value FROM site_settings WHERE key = 'locale_default') AS locale, (SELECT value FROM site_settings WHERE key = 'business_email') AS email`
    )
    const text = await docText(store?.locale)
    const zone = (await getStoreRegion()).timeZone
    const day = ref.expectedOn ? columnDay(ref.expectedOn) : null
    const values = { number: ref.poNumber, supplier: ref.supplierName, seq: ref.seq, date: day ? text.date(day, () => pageDay(day, zone)) : '' }
    // i18n-keys: documents.shipments.notice.*
    const title = text.t(`shipments.notice.${kind}.title`, values)
    const message = text.t(`shipments.notice.${kind}.body`, values)
    const path = `/admin/purchase-orders?tab=orders&po=${ref.poId}`
    // One unread notice per shipment and kind: a second correction before anyone looked does not add another.
    const kept = await query(
      `INSERT INTO admin_notifications (type, category, title, message, link, entity_type, entity_id, severity, scope)
       SELECT $1::varchar, 'inventory', $2::varchar, $3::text, $4::varchar, 'po_shipment', $5::varchar, $6::varchar, 'inventory:read'
        WHERE NOT EXISTS (SELECT 1 FROM admin_notifications WHERE type = $1::varchar AND entity_type = 'po_shipment' AND entity_id = $5::varchar AND is_read = false)
       RETURNING id`,
      [`po_shipment_${kind}`, title, message, path, ref.shipmentId, SEVERITY[kind]]
    )
    // Mail goes with a new bell notice only: while one is unread, more changes send nothing more.
    if (mail && store?.email && kept.rowCount) {
      const link = `${await currentAdminBaseUrlAsync()}${path}`
      await sendStoreMail(store.email, store.locale, title, message, link, `po_shipment_${kind}`, { poNumber: ref.poNumber, seq: ref.seq })
    }
  } catch (err) {
    console.error('[po-shipments] notice not kept', { kind, error: err instanceof Error ? err.message : 'unknown' })
  }
}

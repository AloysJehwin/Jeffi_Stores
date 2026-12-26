import { INDIA_REGION } from '@jeffi/i18n'
import { queryOne } from '@jeffi/tenancy'
import type { DocumentRegion } from './doc-region'

export interface BusinessBuyer {
  company?: string
  taxId: string | null
}

/** Whom an invoice outside India is made out to: a business buyer's company and tax ID from their account, or the tax
 * ID staff typed on the order. An Indian store's invoices keep the order's own field. */
export async function businessBuyer(order: { user_id?: string | null; buyer_gstin?: string | null }, region: Pick<DocumentRegion, 'country'>): Promise<BusinessBuyer> {
  const typed = order.buyer_gstin || null
  if (region.country === INDIA_REGION.country || !order.user_id) return { taxId: typed }
  const row = await queryOne<{ company_name: string | null; gst_number: string | null }>(
    'SELECT company_name, gst_number FROM business_profiles WHERE user_id = $1',
    [order.user_id]
  )
  return { company: row?.company_name?.trim() || undefined, taxId: typed ?? (row?.gst_number?.trim() || null) }
}

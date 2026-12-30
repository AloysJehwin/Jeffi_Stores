import type { PoolClient } from 'pg'
import { getFinancialYear, generateInvoiceNumber, getNextInvoiceSequence } from '@/lib/catalog/gst'
import { storeInvoiceNumber } from '@/lib/numbering/entry-number'
import { orderCurrencySql } from '@/lib/orders/store-money'
import { storeFinancialYear, type StoreRegion } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

export interface IssuedInvoice {
  invoiceNumber: string
  invoiceDate: string
  financialYear: string
  sequence: number
}

/** Numbers an order's invoice (the store's invoice format, else {prefix}/{FY}/{seq}) and records it, inside
 * the caller's transaction. Used by admin-created orders. The year is document-service's: India's April
 * series, else the store's own financial year (the region is read when the caller has none). */
export async function issueOrderInvoice(
  client: PoolClient,
  orderId: string,
  at: Date = new Date(),
  region?: StoreRegion
): Promise<IssuedInvoice> {
  const settingsResult = await client.query("SELECT value FROM site_settings WHERE key = 'invoice_prefix'")
  const prefix = settingsResult.rows[0]?.value || 'JS'
  const storeRegion = region ?? (await getStoreRegion())
  const financialYear = storeRegion.isIndia ? getFinancialYear(at) : storeFinancialYear(at, storeRegion)
  const sequence = await getNextInvoiceSequence(client, financialYear)
  const invoiceNumber = await storeInvoiceNumber(client, prefix, financialYear, sequence, () => generateInvoiceNumber(prefix, financialYear, sequence), at)
  const invoiceDate = at.toISOString()
  await client.query(`UPDATE orders SET invoice_number = $1, invoice_date = $2 WHERE id = $3`, [invoiceNumber, invoiceDate, orderId])
  await client.query(`INSERT INTO invoices (order_id, invoice_number, financial_year, sequence_number, currency) VALUES ($1, $2, $3, $4, ${orderCurrencySql('$1')})`, [
    orderId,
    invoiceNumber,
    financialYear,
    sequence,
  ])
  return { invoiceNumber, invoiceDate, financialYear, sequence }
}

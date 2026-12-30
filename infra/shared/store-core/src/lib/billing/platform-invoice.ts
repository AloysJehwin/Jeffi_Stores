import { EXPORT_ENDORSEMENT as EXPORT_WORDS, generateInvoiceNumber, indiaDay, lutYearOf, stateFromCode } from '@jeffi/gst'
import { countryInfo, formatMoney, resolveRecipientLocale } from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import { controlPlanePool } from '@/lib/tenant-registry'
import { fetchService } from '@/lib/ecom/service-client'
import { sendPlatformInvoiceEmail } from '@/lib/shared/ecom-emails'
import { FLAGSHIP_TENANT_ID } from '@/lib/payments/wallet'
import { INDIA_REGION, isIndiaStore } from '@/lib/region'
import { loadUsdInr } from './fx'
import { lutFor } from './export-lut'

// Jeffi's own tax invoices to tenants. Rendered by document-service as the flagship (no wallet charge),
// numbered JC/<FY>/NNN, emailed to the store owner with the PDF. One per payment: (kind, external_ref).
// Abroad an invoice is an export under the platform's letter of undertaking, in the currency the store paid. The letter is
// the one of the financial year the charge fell in; the invoice is dated and numbered the day it is issued. While that year
// has no letter none is issued: the row keeps error 'lut_missing' and the charge, and goes out once one is entered.

export interface PlatformCharge {
  tenantId: string
  kind: 'subscription' | 'wallet_topup' | 'site_design'
  externalRef: string // Razorpay payment id
  description: string
  sac: string
  amountInr: number // charged in another currency: its rupee value at own.inrRate
  pricesIncludeGst: boolean
  credited?: number // wallet top-ups: the amount added to the wallet, in own.currency when set
  /** Charged in the store's own currency: the amount in it and the rupees one unit was booked at. */
  own?: { currency: string; amount: number; inrRate: number }
  /** The day it was charged, in India (YYYY-MM-DD); default the day its invoice was first tried. */
  day?: string
}

/** What rule 46 of the CGST Rules wants on an export invoice under a letter of undertaking. Confirm the wording and the
 * undertaking with the tax adviser before INTL_BILLING_ENABLED goes on. */
export const EXPORT_ENDORSEMENT = EXPORT_WORDS.lut

const FLAGSHIP = { id: FLAGSHIP_TENANT_ID, slug: 'platform' }
const PREFIX = 'JC'

async function seller(pool: ReturnType<typeof controlPlanePool>) {
  const rows = (await pool.query<{ key: string; value: string }>(`SELECT key, value FROM site_settings WHERE key LIKE 'business_%'`)).rows
  const s = Object.fromEntries(rows.map(r => [r.key, r.value || '']))
  const gstin = (s.business_gstin || process.env.EINVOICE_GSTIN || '').trim()
  return {
    name: s.business_trade_name || s.business_legal_name || s.business_name || 'Jeffi Stores',
    address: s.business_address || undefined,
    state: s.business_state || stateFromCode(gstin.slice(0, 2)) || undefined,
    gstin: gstin.length === 15 ? gstin : undefined,
    email: s.business_email || undefined,
    phone: s.business_phone || undefined,
  }
}

async function buyer(pool: ReturnType<typeof controlPlanePool>, tenantId: string) {
  const r = (await pool.query(
    `SELECT t.display_name, t.country, k.business_name, k.gst_number, k.business_address, k.mobile, o.email, o.name AS owner_name, o.preferred_locale,
            k.pan, k.address_line, k.address_city, k.address_state, k.address_pincode
       FROM tenants t
       LEFT JOIN tenant_kyc k ON k.tenant_id = t.id
       LEFT JOIN owner_tenants ot ON ot.tenant_id = t.id
       LEFT JOIN owners o ON o.id = ot.owner_id
      WHERE t.id = $1 LIMIT 1`, [tenantId])).rows[0]
  if (!r) return null
  const who = {
    store: r.display_name as string,
    email: r.email as string | null,
    // The store owner's language, for the invoice itself.
    locale: resolveRecipientLocale({ preferred: r.preferred_locale }),
  }
  const country = (r.country ?? '').trim().toUpperCase() || INDIA_REGION.country
  if (!isIndiaStore({ country })) {
    const parts = r.address_line
      ? { address: r.address_line, city: r.address_city || undefined, state: r.address_state || undefined, pincode: r.address_pincode || undefined }
      : { address: r.business_address || undefined }
    // Outside India tenant_kyc.pan holds the tax ID.
    const party = { name: r.business_name || r.display_name, ...parts, country, tax_id: r.pan || undefined, email: r.email || undefined, phone: r.mobile || undefined }
    return { ...who, exportTo: country, party }
  }
  const gstin = (r.gst_number ?? '').trim().toUpperCase()
  return {
    ...who,
    exportTo: null,
    party: {
      name: r.business_name || r.display_name,
      address: r.business_address || undefined,
      gstin: gstin.length === 15 ? gstin : undefined,
      state: gstin.length === 15 ? stateFromCode(gstin.slice(0, 2)) || undefined : undefined,
      email: r.email || undefined,
      phone: r.mobile || undefined,
    },
  }
}

/** An export invoice's notes: the endorsement and the letter, where the supply goes, and the amount in the other currency:
 *  in rupees at the rate it was booked at when charged in the store's own, else in dollars at the day's rate. */
async function exportNotes(country: string, c: PlatformCharge, lut: string, words: Awaited<ReturnType<typeof getTranslator>>): Promise<string[]> {
  const inr = (n: number) => formatMoney(n, { currency: INDIA_REGION.currency, locale: 'en', fractionDigits: 2 })
  const own = ownOf(c)
  const rate = own ? null : (await loadUsdInr().catch(() => null))?.rate
  return [
    EXPORT_ENDORSEMENT,
    words('platform.lut', { number: lut }),
    words('platform.placeOfSupply', { country: countryInfo(country)?.english ?? country }),
    ...(own ? [words('platform.inRupees', { amount: formatMoney(own.amount, { currency: own.currency, locale: 'en' }), inr: inr(c.amountInr), rate: inr(own.inrRate), currency: own.currency })] : []),
    ...(rate ? [words('platform.inDollars', { amount: inr(c.amountInr), usd: formatMoney(c.amountInr / rate, { currency: 'USD', locale: 'en' }), rate: inr(rate) })] : []),
  ]
}

const ownOf = (c: PlatformCharge) => (c.own && c.own.currency !== INDIA_REGION.currency ? c.own : null)

export async function issuePlatformInvoice(c: PlatformCharge): Promise<void> {
  if (!c.tenantId || !c.externalRef || !(c.amountInr > 0)) return
  const pool = controlPlanePool()
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    await db.query(`INSERT INTO platform_invoices (tenant_id, kind, external_ref) VALUES ($1,$2,$3) ON CONFLICT (kind, external_ref) DO NOTHING`, [c.tenantId, c.kind, c.externalRef])
    // Row lock: concurrent callers for the same payment wait here, then see it already sent.
    const row = (await db.query(`SELECT * FROM platform_invoices WHERE kind=$1 AND external_ref=$2 FOR UPDATE`, [c.kind, c.externalRef])).rows[0]
    if (row.sent_at) return void (await db.query('COMMIT'))

    const to = await buyer(pool, c.tenantId)
    if (!to) throw new Error(`tenant ${c.tenantId} not found`)
    const own = ownOf(c)
    if (own && !to.exportTo) throw new Error(`a charge in ${own.currency} to a store in India; refused, not converted`)
    const day = c.day ?? indiaDay(row.created_at ? new Date(row.created_at) : new Date())
    const lut = to.exportTo ? await lutFor(day) : null
    if (to.exportTo && !lut) {
      await db.query(
        `UPDATE platform_invoices SET error='lut_missing', export_country=$2, currency=$3, total=$4, inr_rate=$5, total_inr=$6, charge=$7 WHERE id=$1`,
        [row.id, to.exportTo, own?.currency ?? INDIA_REGION.currency, own?.amount ?? c.amountInr, own?.inrRate ?? 1, c.amountInr, JSON.stringify({ ...c, day })]
      )
      await db.query('COMMIT')
      return void process.stderr.write(`[platform-invoice] ${c.kind} ${c.externalRef}: held, no letter of undertaking for the year of ${day}\n`)
    }

    let number: string = row.number
    if (!number) {
      const fy = lutYearOf(indiaDay()).slice(2)
      const seq = (await db.query(
        `INSERT INTO document_sequences (tenant_id, type, financial_year, next_seq) VALUES ($1,'platform_invoice',$2,2)
         ON CONFLICT (tenant_id, type, financial_year) DO UPDATE SET next_seq = document_sequences.next_seq + 1
         RETURNING next_seq - 1 AS seq`, [FLAGSHIP_TENANT_ID, fy])).rows[0].seq
      number = generateInvoiceNumber(PREFIX, fy, Number(seq))
    }

    const words = await getTranslator(to.locale, 'documents')
    const paid = words('platform.invoiceNote', { payment: c.externalRef })
    // An export is zero-rated: what was charged is the taxable value.
    const res = await fetchService('documents', FLAGSHIP, '/documents/invoice', {
      method: 'POST',
      internal: true,
      body: {
        number,
        reference: c.externalRef,
        seller: await seller(pool),
        buyer: to.party,
        items: [{ description: c.description, hsn: c.sac, quantity: 1, unit: 'service', unit_price: own ? own.amount : c.amountInr, gst_rate: to.exportTo ? 0 : 18 }],
        prices_include_gst: to.exportTo ? false : c.pricesIncludeGst,
        notes: to.exportTo ? [...(await exportNotes(to.exportTo, c, lut!, words)), paid].join('\n') : paid,
        locale: to.locale,
        ...(own ? { currency: own.currency } : {}),
      },
    })
    const doc = await res.json().catch(() => null)
    if (!res.ok || !doc?.id) throw new Error(`render failed: ${res.status} ${doc?.message ?? ''}`)
    const t = doc.totals
    const gst = Math.round((t.cgst + t.sgst + t.igst) * 100) / 100

    const pdfRes = await fetchService('documents', FLAGSHIP, `/documents/${doc.id}/pdf`)
    const pdf = Buffer.from(await pdfRes.arrayBuffer())
    if (to.email) {
      await sendPlatformInvoiceEmail(to.email, {
        kind: c.kind, number, store: to.store, description: c.description,
        taxable: Math.round((t.total - gst) * 100) / 100, gst, total: t.total, credited: c.credited, viewUrl: doc.view_url,
        ...(own ? { currency: own.currency } : {}),
      }, pdf)
    }
    // An export also keeps its currency, its total in it and the letter; in another currency the rupee columns hold its value.
    const abroad = to.exportTo ? { cols: ', currency=$10, total=$11, inr_rate=$12, lut_number=$13', params: [own?.currency ?? INDIA_REGION.currency, t.total, own?.inrRate ?? 1, lut] } : { cols: '', params: [] }
    await db.query(
      `UPDATE platform_invoices SET number=$2, document_id=$3, view_url=$4, taxable_inr=$5, gst_inr=$6, total_inr=$7, emailed_to=$8, export_country=$9${abroad.cols}, sent_at=now(), error=NULL WHERE id=$1`,
      [row.id, number, doc.id, doc.view_url, own ? c.amountInr : t.total - gst, gst, own ? c.amountInr : t.total, to.email, to.exportTo, ...abroad.params]
    )
    await db.query('COMMIT')
  } catch (e: any) {
    await db.query('ROLLBACK').catch(() => {})
    process.stderr.write(`[platform-invoice] ${c.kind} ${c.externalRef}: ${e?.message}\n`)
  } finally {
    db.release()
  }
}

/** Fire-and-forget: billing must never fail a payment confirmation. */
export const issuePlatformInvoiceLater = (c: PlatformCharge) => { void issuePlatformInvoice(c) }

/** Issues the invoices held for want of a letter of undertaking (after the console saves one, and daily); how many were
 *  held. One whose year still has no letter stays held. */
export async function issueHeldInvoices(): Promise<number> {
  const held = (await controlPlanePool().query<{ charge: PlatformCharge }>(
    `SELECT charge FROM platform_invoices WHERE error = 'lut_missing' AND sent_at IS NULL AND charge IS NOT NULL ORDER BY created_at`
  )).rows
  for (const h of held) await issuePlatformInvoice(h.charge)
  return held.length
}

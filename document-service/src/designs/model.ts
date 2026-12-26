import QRCode from 'qrcode'
import type { RenderDocumentRequest, DocumentType } from '@jeffi/api-contracts'
import { DATE_FORMAT, INDIA_REGION, formatDate, formatMoney } from '@jeffi/i18n'
import type { Totals } from '../totals.js'
import { ENGLISH_TEXT, type DocText } from '../lib/doc-text.js'
import { localityLine } from '../lib/address-lines.js'
import { countryName, documentDay, numberLocale, quantityFormat, unitIn } from '../lib/doc-region.js'
import { documentGst } from '../regime.js'

// One normalised view of a document; every design renders from this, so per-type rules live here once.

export type FontKey = 'modern' | 'geometric' | 'classic' | 'editorial' | 'technical' | 'system'

export interface Branding {
  accent?: string
  font?: FontKey
  logo?: Buffer | null
}

export interface PartyView {
  name: string
  lines: string[]
  gstin?: string
}

export interface LineView {
  description: string
  hsn: string | null
  quantity: number
  unit: string | null
  rate: number
  gstRate: number
  discount: number
  discountPct: number
  taxable: number
  total: number
}

export interface DocModel {
  text: DocText
  type: DocumentType
  title: string
  number: string
  date: string
  due?: { label: string; date: string }
  seller: PartyView
  buyer: PartyView
  shipTo?: PartyView
  labels: { from: string; to: string; ship: string }
  lines: LineView[]
  showPrices: boolean
  /** The GST breakdown (rate, taxable value, CGST/SGST/IGST): Indian GST documents that carry prices. */
  showTax: boolean
  /** Indian GST: GSTIN and HSN print too. */
  gst: boolean
  /** An amount in the document's currency. */
  money: (n: number) => string
  /** A quantity in the document's language. */
  qty: (n: number) => string
  totals: Totals
  /** Empty outside INR. */
  amountWords: string
  notes?: string
  terms?: string
  reference?: string
  stamp?: string
  viewUrl: string
  qr: string
  logo?: Buffer | null
}

// 'Tax Invoice' is wording the law names, so it stays beside the translation; outside GST it is a plain invoice.
// i18n-keys: documents.type.*
const title = (type: DocumentType, text: DocText, gst: boolean) =>
  type === 'invoice' ? (gst ? text.both('type.invoice') : text.t('view.type.invoice')) : text.t(`type.${type}`)

/** '24 Dec 2026' for a calendar day, which reads the same in every zone. */
export const fmtDate = (day: string, timeZone: string) => formatDate(day, 'en', DATE_FORMAT, timeZone)

export const money = (n: number) =>
  '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Amounts in a currency; INR keeps `money`'s form. */
export const moneyIn = (currency: string, locale?: string) =>
  currency === INDIA_REGION.currency ? money : (n: number) => formatMoney(n, { currency, locale })

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
const two = (n: number) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}`)
const three = (n: number) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : '', two(n % 100)].filter(Boolean).join(' ')

/** 125000.5 → "Rupees One Lakh Twenty Five Thousand and Fifty Paise Only" (Indian grouping). */
export function amountInWords(amount: number): string {
  const hundredths = Math.round(Math.abs(amount) * 100)
  const rupees = Math.floor(hundredths / 100)
  const paise = hundredths % 100
  const parts: string[] = []
  const crore = Math.floor(rupees / 1e7), lakh = Math.floor((rupees % 1e7) / 1e5)
  const thousand = Math.floor((rupees % 1e5) / 1e3), rest = rupees % 1e3
  if (crore) parts.push(`${three(crore)} Crore`)
  if (lakh) parts.push(`${two(lakh)} Lakh`)
  if (thousand) parts.push(`${two(thousand)} Thousand`)
  if (rest) parts.push(three(rest))
  const words = parts.join(' ') || 'Zero'
  return `Rupees ${words}${paise ? ` and ${two(paise)} Paise` : ''} Only`
}

// A party with no country is where the seller is. Outside India the town line follows the country; the country prints
// there, and for an Indian party of a seller abroad.
function party(p: RenderDocumentRequest['seller'] | undefined, gst: boolean, home: string, text: DocText): PartyView | undefined {
  if (!p) return undefined
  const country = p.country ?? home
  const india = country === INDIA_REGION.country
  return {
    name: p.name,
    gstin: gst ? p.gstin : undefined,
    lines: [
      p.address,
      india ? [p.city, p.state, p.pincode].filter(Boolean).join(', ') : localityLine(country, p.city, p.state, p.pincode),
      india && country === home ? undefined : countryName(country, numberLocale(text.locale, home)),
      p.tax_id && !india ? text.t('page.taxId', { id: p.tax_id }) : undefined,
      p.phone, p.email,
    ].filter(Boolean) as string[],
  }
}

export async function buildModel(
  type: DocumentType, req: RenderDocumentRequest, totals: Totals, number: string, viewUrl: string, branding: Branding = {},
  text: DocText = ENGLISH_TEXT, timeZone: string = INDIA_REGION.timeZone,
): Promise<DocModel> {
  const po = type === 'purchase_order'
  const { t } = text
  const gst = documentGst(req)
  const home = req.seller.country ?? INDIA_REGION.country
  // The server fills in the store's currency (withRegionDefaults); a request without one reads India's, as the seller does.
  const currency = req.currency ?? INDIA_REGION.currency
  const numbers = numberLocale(text.locale, home)
  const units = numbers === 'en' ? null : text.units
  const day = (s?: string) => {
    const d = documentDay(s, timeZone)
    return text.date(d, () => fmtDate(d, timeZone))
  }
  return {
    text,
    type,
    title: title(type, text, gst),
    number,
    date: day(req.date),
    due: req.due_date ? { label: type === 'quotation' ? t('design.validUntil') : po ? t('design.deliverBy') : t('design.due'), date: day(req.due_date) } : undefined,
    seller: party(req.seller, gst, home, text)!,
    buyer: party(req.buyer, gst, home, text)!,
    shipTo: party(req.ship_to, gst, home, text),
    labels: {
      from: po ? t('design.buyer') : t('design.from'),
      to: po ? t('design.supplier') : type === 'label' ? t('design.deliverTo') : t('design.billTo'),
      ship: t('design.shipTo'),
    },
    lines: totals.lines.map(l => ({
      description: l.description, hsn: l.hsn, quantity: l.quantity, unit: l.unit && unitIn(l.unit, units),
      rate: l.unit_price, gstRate: l.gst_rate, discount: l.discount, discountPct: l.discount_pct, taxable: l.taxable, total: l.total,
    })),
    showPrices: type !== 'packing_slip' && type !== 'label',
    showTax: gst && (type === 'invoice' || type === 'quotation' || type === 'receipt' || type === 'purchase_order'),
    gst,
    money: moneyIn(currency, text.locale),
    qty: units ? quantityFormat(currency, numbers) : String,
    totals,
    amountWords: currency === INDIA_REGION.currency ? amountInWords(totals.total) : '',
    notes: req.notes,
    terms: req.terms,
    reference: req.reference,
    stamp: type === 'receipt' ? t('design.paidStamp') : undefined,
    viewUrl,
    qr: await QRCode.toDataURL(viewUrl, { margin: 0, width: 240 }),
    logo: branding.logo ?? null,
  }
}

'use client'

import { Fragment, useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY, DEFAULT_LOCALE, numberTagFor, roundMoney } from '@jeffi/i18n'
import { ScanBarcode, SlidersHorizontal } from 'lucide-react'
import { CameraScanDialog } from '@/components/admin/scan/CameraScanner'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useIsMobile } from '@/hooks/useIsMobile'
import { toResolvableCode } from '@/lib/admin/scan-code'
import AdminSelect from '@/components/admin/AdminSelect'
import AdminTypeahead from '@/components/admin/AdminTypeahead'
import AdvancedFilterPanel from '@/components/admin/AdvancedFilterPanel'
import type { AdvancedFilterField } from '@/lib/catalog/product-attribute-filters-shared'
import { applyDiscount, mrpDiscountPct, lineItemInclGst } from '@/lib/catalog/pricing'
import { round2 } from '@/lib/catalog/gst'
import { isInterStateSupply, type SupplyParties } from '@jeffi/gst/src/states'
import { ALLOWED_GST_RATES, gstRateValue } from '@/lib/catalog/gst-rates'
import { fmtQty, round3 } from '@/lib/shared/number-display'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { signOf } from '@/components/admin/kit/format'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useToast } from '@/contexts/ToastContext'
import { productLabel, variantLabel } from '@/lib/catalog/product-label'
import { useBarcodeScanner } from '@/hooks/useBarcodeScanner'
import CopySku from '@/components/ui/CopySku'
import { badgeCls } from '@/components/admin/kit/tones'
import LineAddonOffers from '@/components/admin/line-items/LineAddonOffers'
import DocumentAddonPicker from '@/components/admin/line-items/DocumentAddonPicker'
import { TaxRows, useCheckoutTax, type CheckoutTax } from '@/components/shared/CheckoutTax'

export interface SellUnit {
  unit: string
  display_label: string
  factor: number
  dimension: string
  is_base: boolean
  min_qty: number
  max_qty: number | null
  qty_step: number
}

export interface LineItem {
  id: string
  product_id: string | null
  product_name: string
  product_sku: string
  variant_id: string | null
  sub_variant_id: string | null
  variant_name: string
  sub_variant_name?: string
  hsn_code: string
  gst_rate: string
  quantity: string | number
  unit: string
  buy_unit: string | null
  buy_mode: string | null
  sell_unit_factor: number
  sell_unit_dimension: string | null
  available_units: SellUnit[]
  selected_unit_key: string
  unit_price: string | number
  price_ex_gst?: number
  discount_pct: number
  mrp: number
  inventory_quantity: number | null
  /** Pieces of it a saved invoice already took from the stock; counted in inventory_quantity. */
  held_quantity?: number
  serialized?: boolean
  perishable?: boolean
  /** Ad-hoc line not in the store: free-text name/unit, never touches inventory. */
  is_custom?: boolean
  /** Client-only: read from a saved document, so its unit stays the one it was sold in. */
  saved?: boolean
  /** Client-only: this line is a paid add-on of the product line with this id. Never sent. */
  addon_of?: string
  addon_id?: string
  addon_per_unit?: boolean
}

/** Max custom unit length — order_items.buy_unit is varchar(10). */
export const CUSTOM_UNIT_MAX = 10

export function isCustomLine(it: LineItem): boolean {
  return !it.product_id && (!!it.is_custom || !!it.product_name.trim())
}

/** Untouched line (no product, no custom text) — dropped from save payloads. */
export function isBlankLine(it: LineItem): boolean {
  return !it.product_id && !it.is_custom && !it.product_name.trim()
}

/** A new line's GST rate: 18% in India, none abroad, where the server divides a price by the rate it is sent. No default: a forgotten flag gave a store abroad India's rate. */
export const startGstRate = (india: boolean): string => (india ? '18' : '0')

export function newCustomLineItem(india: boolean): LineItem {
  return { ...newLineItem(india), is_custom: true, gst_rate: startGstRate(india), unit: 'PCS' }
}

type Translator = ReturnType<typeof useTranslations>

/** Problems with one line, in admin wording. Empty array ⇒ valid. A draft may lack a name or rate.
 *  The helpers below take the 'admin.commerce' translator; without it they answer in English. */
export function lineItemIssues(it: LineItem, opts: { draft?: boolean } = {}, t?: Translator): string[] {
  const issues: string[] = []
  const custom = isCustomLine(it)
  if (!opts.draft && !it.product_name.trim())
    issues.push(
      custom
        ? (t ? t('lineItems.issues.itemName') : 'Enter an item name')
        : (t ? t('lineItems.issues.pickProduct') : 'Pick a product or add a custom item')
    )
  const qty = Number(it.quantity)
  if (!(qty > 0)) issues.push(t ? t('lineItems.issues.quantity') : 'Quantity must be greater than 0')
  const price = Number(it.unit_price)
  if (!Number.isFinite(price) || price < 0) issues.push(t ? t('lineItems.issues.rateNegative') : 'Rate cannot be negative')
  else if (!opts.draft && !(price > 0)) issues.push(t ? t('lineItems.issues.rateZero') : 'Enter a rate greater than 0')
  const gst = Number(it.gst_rate)
  if (!Number.isFinite(gst) || gst < 0 || gst > 40) issues.push(t ? t('lineItems.issues.gstRange') : 'GST % must be between 0 and 40')
  const disc = Number(it.discount_pct) || 0
  if (disc < 0 || disc > 100) issues.push(t ? t('lineItems.issues.discountRange') : 'Discount must be between 0 and 100%')
  if (custom && (it.unit || '').trim().length > CUSTOM_UNIT_MAX)
    issues.push(t ? t('lineItems.issues.unitTooLong', { max: CUSTOM_UNIT_MAX }) : `Unit must be at most ${CUSTOM_UNIT_MAX} characters`)
  return issues
}

function itemProblem(index: number, issue: string, t?: Translator): string {
  return t ? t('lineItems.issues.itemProblem', { number: index + 1, issue }) : `Item ${index + 1}: ${issue}`
}

/** First problem across non-blank lines as "Item N: …", or null when all valid. */
export function validateLineItems(items: LineItem[], t?: Translator): string | null {
  const live = items.filter(it => !isBlankLine(it))
  if (live.length === 0) return t ? t('lineItems.issues.addOne') : 'Add at least one line item'
  for (let i = 0; i < items.length; i++) {
    if (isBlankLine(items[i])) continue
    const issues = lineItemIssues(items[i], {}, t)
    if (issues.length) return itemProblem(i, issues[0], t)
  }
  return null
}

/** Draft check: keeps half-filled lines (custom ones included); only impossible values block it. */
export function validateDraftLines(items: LineItem[], t?: Translator): string | null {
  for (let i = 0; i < items.length; i++) {
    if (isBlankLine(items[i])) continue
    const issues = lineItemIssues(items[i], { draft: true }, t)
    if (issues.length) return itemProblem(i, issues[0], t)
  }
  return null
}

const FIELD_LABELS: Record<string, string> = {
  product_name: 'name',
  description: 'name',
  unit_price: 'rate',
  rate: 'rate',
  quantity: 'quantity',
  gst_rate: 'GST %',
  unit: 'unit',
  buy_unit: 'unit',
  hsn_code: 'HSN',
  discount_pct: 'discount',
  product_id: 'product',
}

// GST % and HSN stay as written in every language.
const WORD_FIELDS = new Set(['name', 'rate', 'quantity', 'unit', 'discount', 'product'])

function fieldLabel(field: string, t?: Translator): string {
  const label = FIELD_LABELS[field] ?? field
  // i18n-keys: admin.commerce.lineItems.fields.*
  return t && WORD_FIELDS.has(label) ? t(`lineItems.fields.${label}`) : label
}

/**
 * Human message for a failed API call: zod field errors as "Item 2 rate: …",
 * and the x-trace-id as "ref …" on 5xx so support can find the server log.
 */
export function apiErrorMessage(res: Response, data: any, fallback: string, t?: Translator): string {
  let msg: string = data?.error || fallback
  const fields = data?.fields as Record<string, string> | undefined
  if (fields && Object.keys(fields).length) {
    msg = Object.entries(fields)
      .map(([k, v]) => {
        const m = /^items\.(\d+)\.(\w+)$/.exec(k)
        if (m) {
          const number = Number(m[1]) + 1
          const field = fieldLabel(m[2], t)
          return t ? t('lineItems.issues.fieldError', { number, field, error: String(v) }) : `Item ${number} ${field}: ${v}`
        }
        return `${k}: ${v}`
      })
      .join('; ')
  }
  const ref = res.status >= 500 ? res.headers.get('x-trace-id') : null
  if (!ref) return msg
  return t ? t('lineItems.issues.withRef', { message: msg, ref }) : `${msg} (ref ${ref})`
}

/** A saved invoice's line may use the pieces it already holds as well as those on hand. */
export function withHeldStock(stock: number | string | null | undefined, held: number | string | null | undefined) {
  const h = Math.max(0, Number(held) || 0)
  return { inventory_quantity: stock == null ? null : Number(stock) + h, held_quantity: h }
}

/** Shortfall lines returned by the invoice APIs when stock is short. */
export function insufficientMessage(prefix: string, items: string[] | undefined): string {
  return `${prefix}: ${(items || []).join('; ')}`
}

/** Fields every line-items API needs; custom lines send their free-text unit. */
export function lineItemPayload(it: LineItem) {
  const custom = isCustomLine(it)
  return {
    product_id: custom ? null : it.product_id,
    product_name: it.product_name.trim(),
    product_sku: custom ? '' : it.product_sku,
    variant_id: custom ? null : it.variant_id,
    sub_variant_id: custom ? null : it.sub_variant_id || null,
    variant_name: custom ? '' : it.variant_name,
    hsn_code: it.hsn_code,
    gst_rate: it.gst_rate,
    quantity: it.quantity,
    unit: custom ? (it.unit || 'PCS').trim().toUpperCase() : it.unit,
    buy_unit: custom ? null : it.buy_unit || null,
    sell_unit_factor: custom ? 1 : (it.sell_unit_factor ?? 1),
    sell_unit_dimension: custom ? null : it.sell_unit_dimension,
    unit_price: Number(it.mrp) > 0 && !custom ? Number(it.mrp) : Number(it.unit_price),
    discount_pct: Number(it.discount_pct) || 0,
    is_custom: custom,
    temp_id: it.id,
  }
}

interface Suggestion {
  id: string
  product_id: string
  variant_id: string | null
  sub_variant_id: string | null
  name: string
  variant_name: string | null
  sub_variant_name?: string | null
  sku: string
  base_price: number | null
  price_ex_gst: number | null
  mrp: number | null
  gst_percentage: number | null
  hsn_code: string | null
  inventory_quantity: number | null
  discount_pct?: number | null
  serialized?: boolean | null
}

interface Category {
  id: string
  name: string
}

type SearchMode = 'name' | 'sku' | 'category' | 'scanner'

export function newLineItem(india: boolean): LineItem {
  return {
    id: Math.random().toString(36).slice(2),
    product_id: null,
    product_name: '',
    product_sku: '',
    variant_id: null,
    sub_variant_id: null,
    variant_name: '',
    hsn_code: '',
    gst_rate: startGstRate(india),
    quantity: 1,
    unit: 'PCS',
    buy_unit: null,
    buy_mode: null,
    sell_unit_factor: 1,
    sell_unit_dimension: null,
    available_units: [],
    selected_unit_key: '',
    unit_price: 0,
    discount_pct: 0,
    mrp: 0,
    inventory_quantity: null,
  }
}

// Build a seed LineItem from a resolved product suggestion. Units are left empty on
// purpose — LineItemsSection's mount backfill effect hydrates available_units from the
// product_id. Used for deep-link preseed (scan → quick action) so a scanned product
// lands as the first line item. Mirrors the internal buildLineItemFromSuggestion.
export function seedLineItemFromSuggestion(s: {
  product_id: string
  variant_id?: string | null
  sub_variant_id?: string | null
  name: string
  variant_name?: string | null
  sub_variant_name?: string | null
  sku: string
  base_price?: number | null
  price_ex_gst?: number | null
  mrp?: number | null
  gst_percentage?: number | null
  hsn_code?: string | null
  inventory_quantity?: number | null
  discount_pct?: number | null
  serialized?: boolean | null
}, india: boolean): LineItem {
  const mrp = Number(s.mrp) || 0
  const basePrice = Number(s.base_price) || 0
  const priceExGst = Number(s.price_ex_gst) || 0
  const gstRate = india ? Number(s.gst_percentage ?? 18) : 0
  const discount_pct = s.discount_pct != null ? Number(s.discount_pct) : mrpDiscountPct(mrp, basePrice)
  const unit_price = mrp > 0 ? mrp : round2(basePrice * (1 + gstRate / 100))
  return {
    ...newLineItem(india),
    product_id: s.product_id,
    product_name: productLabel(
      { product_name: s.name, variant_name: s.variant_name, sub_variant_name: s.sub_variant_name },
      ' — '
    ),
    product_sku: s.sku,
    variant_id: s.variant_id ?? null,
    sub_variant_id: s.sub_variant_id ?? null,
    variant_name: s.variant_name || '',
    sub_variant_name: s.sub_variant_name || '',
    hsn_code: s.hsn_code || '',
    gst_rate: gstRateValue(gstRate),
    unit_price,
    price_ex_gst: priceExGst || undefined,
    discount_pct,
    mrp,
    inventory_quantity: s.inventory_quantity ?? null,
    serialized: s.serialized ?? false,
  }
}

// Resolve a product/variant id to a suggestion via the shared scan resolver, then seed
// a LineItem. Returns null if the product can't be resolved. Reused by deep-link preseed.
export async function fetchSeedLineItem(productId: string, variantId: string | null | undefined, india: boolean): Promise<LineItem | null> {
  try {
    const res = await fetch('/api/admin/scan/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ code: variantId || productId }),
    })
    const data = await res.json().catch(() => ({}))
    const item = data?.item
    if (!item || !item.product_id) return null
    return seedLineItemFromSuggestion(item, india)
  } catch {
    return null
  }
}

async function fetchProductUnits(productId: string, variantId?: string | null, subVariantId?: string | null): Promise<SellUnit[]> {
  try {
    // Every unit this line can be sold in (sub-variant → variant → product), default first.
    const q = new URLSearchParams({ chain: '1', ...(variantId ? { variant_id: variantId } : {}), ...(subVariantId ? { sub_variant_id: subVariantId } : {}) })
    const res = await fetch(`/api/admin/products/${productId}/units?${q}`, { credentials: 'include' })
    if (!res.ok) return []
    return ((await res.json()).units || []).map((u: any) => ({
      unit: u.unit,
      display_label: u.display_label || u.unit,
      factor: Number(u.factor) || 1,
      dimension: u.dimension || 'count',
      is_base: !!u.is_base,
      min_qty: Number(u.min_qty) || 1,
      max_qty: u.max_qty != null ? Number(u.max_qty) : null,
      qty_step: Number(u.qty_step) || 1,
    }))
  } catch {
    return []
  }
}

function getSelectedUnit(it: LineItem): SellUnit | null {
  if (!it.available_units.length) return null
  if (it.selected_unit_key) {
    return it.available_units.find(u => u.unit === it.selected_unit_key) ?? it.available_units[0]
  }
  return it.available_units[0]
}

/** The unit a saved line was sold in, with the pieces it stood for then: the product's own, else the line's as an extra choice. */
function savedLineUnit(it: LineItem, units: SellUnit[]): SellUnit {
  const pieces = it.sell_unit_factor && it.sell_unit_factor > 1 ? it.sell_unit_factor : 1
  const same = units.filter(u => (u.dimension === 'count' && u.factor > 1 ? u.factor : 1) === pieces)
  const name = (it.buy_unit || '').toLowerCase()
  const label = it.buy_unit || it.unit || 'pcs'
  return (
    (name ? same.find(u => u.unit.toLowerCase() === name) : same[0]) ??
    { unit: label, display_label: label, factor: pieces, dimension: 'count', is_base: false, min_qty: 1, max_qty: null, qty_step: 1 }
  )
}

function calcLine(it: LineItem, gstEnabled: boolean = true) {
  const qty = Number(it.quantity) || 0
  const mrpIncl = Number(it.unit_price) || 0
  const gstRate = Number(it.gst_rate) || 0
  const discPct = Number(it.discount_pct) || 0
  const mrpEx = mrpIncl / (1 + gstRate / 100)
  // For count-dimension units, MRP is per piece; multiply qty by factor
  const su = getSelectedUnit(it)
  const effectiveQty = su && su.dimension === 'count' && su.factor > 1 ? qty * su.factor : qty
  // GST off ⇒ charge the ex-GST value (strip the entered GST, add none back).
  return lineItemInclGst(effectiveQty, mrpEx, discPct, gstEnabled ? gstRate : 0)
}

function fmt(n: number, currency: string = DEFAULT_CURRENCY) {
  return n.toLocaleString(numberTagFor(currency, DEFAULT_LOCALE), { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function decodeLineItemId(encoded: string) {
  const parts = encoded.split('|')
  const [
    product_id,
    variant_id_raw,
    base_price_raw,
    gst_raw,
    hsn_raw,
    mrp_raw,
    inv_raw,
    sub_variant_id_raw,
    discount_pct_raw,
    variant_name_raw,
    sub_variant_name_raw,
    serialized_raw,
  ] = parts
  const mrp = parseFloat(mrp_raw) || 0
  const basePrice = parseFloat(base_price_raw) || 0
  // unit_price = MRP incl. GST (anchor); fall back to base_price if no MRP
  const unit_price = mrp > 0 ? mrp : basePrice
  const discount_pct = discount_pct_raw !== undefined && discount_pct_raw !== '' ? parseFloat(discount_pct_raw) : 0
  return {
    product_id,
    variant_id: variant_id_raw || null,
    sub_variant_id: sub_variant_id_raw || null,
    unit_price,
    discount_pct,
    mrp,
    gst_percentage: gst_raw ? gstRateValue(parseFloat(gst_raw)) : '18',
    hsn_code: hsn_raw || '',
    inventory_quantity: inv_raw !== undefined && inv_raw !== '' ? parseFloat(inv_raw) : null,
    variant_name: variant_name_raw || '',
    sub_variant_name: sub_variant_name_raw || '',
    serialized: serialized_raw === '1',
  }
}

const inputCls =
  'field-sm w-full border border-border-secondary bg-surface text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent disabled:opacity-60 disabled:cursor-not-allowed'
const labelCls = 'block text-xs font-medium text-foreground-secondary mb-1'

type ScanFail = (message: string) => void

export interface ScannedSerial {
  serial_number: string
  serial_id: string | null
  product_id: string | null
  variant_id: string | null
  sub_variant_id: string | null
}

/** What an order's total holds beside its lines. */
export interface LineExtras {
  discount: number
  businessDiscount: number
  shipping: number
  codFee: number
  services: number
}

interface LineItemsSectionProps {
  items: LineItem[]
  /** The amounts of the order behind the document, which its lines don't show; an invoice typed in has none. */
  extras?: LineExtras
  onChange: (items: LineItem[]) => void
  onStockBadgeClick?: (item: LineItem) => void
  assignedBatchLabels?: Record<string, string>
  /** Fired when a SERIALIZED unit is added via a serial scan, so the parent can
   *  auto-record that serial as this line's assignment (keyed by the surviving
   *  line id). Lets a serial-scanned line skip the "assign serials" prompt. */
  onSerialScanned?: (lineId: string, serial: ScannedSerial) => void
  /** Fired when a line's quantity drops below its assigned-serial count, so the
   *  parent can trim the extra assignments. `keep` = new (lower) quantity. */
  onQuantityReduced?: (lineId: string, keep: number) => void
  /** Renders serial/batch assignment INLINE under a line, in an expandable panel.
   *  Only the invoice and cash-sale forms pass this; everywhere else the modal
   *  stays. Return null for a line that needs no assignment. */
  renderLineAssignment?: (item: LineItem) => React.ReactNode
  /** Short status for the collapsed row, e.g. "10 of 10 serials". */
  lineAssignmentSummary?: (item: LineItem) => { label: string; complete: boolean } | null
  /** The editor's own write scope: its holders get the camera without the QuickScan permission. */
  writeScope?: string
  /** Where the goods go, for the tax of a store abroad; left out, the store's own state counts. */
  taxState?: string
  /** The store's GST state code, Indian stores only: a sale taxed in another state carries IGST, as the saved one will. */
  storeStateCode?: string
  /** The buyer when it is not the consignee: with a GSTIN, its state sets the tax (supplyStateCode). */
  billTo?: SupplyParties['billTo']
  /** Hears the tax of a store abroad, for a total the page shows outside this section. */
  onStoreTax?: (tax: CheckoutTax) => void
}

export default function LineItemsSection({
  items,
  extras,
  onChange,
  onStockBadgeClick,
  assignedBatchLabels,
  onSerialScanned,
  onQuantityReduced,
  renderLineAssignment,
  lineAssignmentSummary,
  writeScope = 'quick_scan:write',
  taxState,
  storeStateCode,
  billTo,
  onStoreTax,
}: LineItemsSectionProps) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const { showToast } = useToast()
  const [scanEnabled, setScanEnabled] = useState(true)
  const isMobile = useIsMobile()
  // The resolve API takes either scope, so without both there is no camera button.
  const canQuickScan = useCanWrite('quick_scan:write')
  const canEdit = useCanWrite(writeScope)
  const canScan = canQuickScan || canEdit
  // Open camera scanner: the line it fills, or null to add / increment like the hardware scanner.
  const [camera, setCamera] = useState<{ itemId: string | null } | null>(null)
  // Per-line Scanner mode input text, keyed by line id. Predictive-search fields
  // debounce/re-render and drop characters mid-burst; a plain per-line scan field
  // (data-scan-box, ignored by the global wedge hook) doesn't.
  const [scanInputs, setScanInputs] = useState<Record<string, string>>({})
  const [expandedAssignments, setExpandedAssignments] = useState<Set<string>>(new Set())
  // Serials already scanned onto this line-item set, mapped serial_number → the
  // line id it landed on. Used to REJECT re-scanning the same physical unit, and
  // pruned when a line is removed / its product cleared so the serial frees up.
  const scannedSerialsRef = useRef<Map<string, string>>(new Map())
  // The serial identity captured by the most recent resolveScanToSuggestion() call
  // when it matched a serial (null otherwise). Read by the scan sinks to report the
  // assignment to the parent via onSerialScanned, keyed to the surviving line.
  const lastScannedSerialRef = useRef<ScannedSerial | null>(null)
  const gstEnabled = useStoreConfig().flags.gstEnabled
  const currency = useStoreConfig().region?.currency ?? DEFAULT_CURRENCY
  const sign = signOf(currency)
  const money = (n: number) => `${sign}${fmt(n, currency)}`
  const india = useStoreIsIndia()
  const [searchModes, setSearchModes] = useState<Record<string, SearchMode>>({})
  const [nameInputs, setNameInputs] = useState<Record<string, string>>({})
  const [skuInputs, setSkuInputs] = useState<Record<string, string>>({})
  const [categoryIds, setCategoryIds] = useState<Record<string, string>>({})

  const [categories, setCategories] = useState<Category[]>([])

  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerItemId, setPickerItemId] = useState<string | null>(null)
  const [pickerProducts, setPickerProducts] = useState<Suggestion[]>([])
  const [pickerLoading, setPickerLoading] = useState(false)
  const [pickerLoadingMore, setPickerLoadingMore] = useState(false)
  const [pickerHasMore, setPickerHasMore] = useState(false)
  const [pickerSearch, setPickerSearch] = useState('')
  // The popup's own filters; shared ones also write through to filterQuery.
  const [pickerQuery, setPickerQuery] = useState('')
  const [pickerShared, setPickerShared] = useState(false)
  const [pickerFiltersOpen, setPickerFiltersOpen] = useState(false)
  const [filterFields, setFilterFields] = useState<AdvancedFilterField[] | null>(null)
  // Product filters applied from the advanced-filters popup; narrow every line's predictive search.
  const [filterQuery, setFilterQuery] = useState('')
  const pickerReq = useRef(0)
  const pickerFilterCount = Array.from(new URLSearchParams(pickerQuery).values()).filter(Boolean).length
  const filterCount = Array.from(new URLSearchParams(filterQuery).values()).filter(Boolean).length

  useEffect(() => {
    fetch('/api/categories', { credentials: 'include' })
      .then(r => r.json())
      .then(d => setCategories(d.categories || d || []))
      .catch(() => {})
  }, [])

  // Backfill units for items loaded from an existing order (available_units is [])
  useEffect(() => {
    const needsUnits = items.filter(it => it.product_id && it.available_units.length === 0)
    if (!needsUnits.length) return
    let cancelled = false
    Promise.all(
      needsUnits.map(it => fetchProductUnits(it.product_id!, it.variant_id, it.sub_variant_id).then(units => ({ it, units })))
    ).then(results => {
      if (cancelled) return
      onChange(
        items.map(it => {
          const found = results.find(r => r.it.id === it.id)
          if (!found || (!found.units.length && !(it.saved && it.sell_unit_factor && it.sell_unit_factor > 1))) return it
          // Keep the unit the line was saved in; only lines without one take the default.
          const saved = (it.selected_unit_key || it.buy_unit || '').toLowerCase()
          const u = it.saved ? savedLineUnit(it, found.units) : found.units.find(x => x.unit.toLowerCase() === saved) ?? found.units[0]
          const normalizedQty =
            u.dimension === 'count' && !it.saved ? String(Math.round(parseFloat(String(it.quantity)) || 1)) : String(it.quantity)
          return {
            ...it,
            available_units: found.units.includes(u) ? found.units : [u, ...found.units],
            selected_unit_key: u.unit,
            buy_unit: u.unit,
            buy_mode: u.dimension === 'count' ? 'count' : u.dimension,
            sell_unit_factor: u.factor,
            sell_unit_dimension: u.dimension,
            unit: u.display_label.toUpperCase(),
            quantity: normalizedQty,
          }
        })
      )
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.map(i => i.id).join(',')])

  function openPicker(itemId: string, query: string, shared: boolean) {
    setPickerItemId(itemId)
    setPickerQuery(query)
    setPickerShared(shared)
    setPickerSearch('')
    setPickerProducts([])
    setPickerHasMore(false)
    setPickerLoading(true)
    setPickerFiltersOpen(false)
    setPickerOpen(true)
  }

  function changePickerQuery(q: string) {
    setPickerQuery(q)
    if (pickerShared) setFilterQuery(q)
  }

  async function fetchPickerPage(offset: number, query: string, q: string) {
    const req = offset === 0 ? ++pickerReq.current : pickerReq.current
    const params = new URLSearchParams(query)
    if (q.trim()) params.set('q', q.trim())
    params.set('offset', String(offset))
    params.set('limit', '40')
    if (offset === 0) setPickerLoading(true)
    else setPickerLoadingMore(true)
    try {
      const res = await fetch(`/api/admin/labels/products?${params}`, { credentials: 'include' })
      const data = await res.json()
      if (req !== pickerReq.current) return
      const rows: Suggestion[] = (data.products || []).map((p: any) => ({
        ...p,
        sub_variant_id: p.id?.startsWith('subvariant:') ? p.id.slice('subvariant:'.length) : null,
      }))
      setPickerProducts(prev => {
        if (offset === 0) return rows
        const seen = new Set(prev.map(x => x.id))
        return [...prev, ...rows.filter(x => !seen.has(x.id))]
      })
      setPickerHasMore(!!data.hasMore && rows.length > 0)
    } catch {
      if (req === pickerReq.current) {
        if (offset === 0) setPickerProducts([])
        setPickerHasMore(false)
      }
    } finally {
      if (req === pickerReq.current) {
        setPickerLoading(false)
        setPickerLoadingMore(false)
      }
    }
  }

  function loadMorePicker() {
    if (!pickerHasMore || pickerLoading || pickerLoadingMore) return
    fetchPickerPage(pickerProducts.length, pickerQuery, pickerSearch)
  }

  useEffect(() => {
    if (!pickerOpen) return
    const timer = setTimeout(() => fetchPickerPage(0, pickerQuery, pickerSearch), pickerSearch ? 250 : 0)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickerOpen, pickerQuery, pickerSearch])

  useEffect(() => {
    if (!pickerOpen || filterFields) return
    fetch('/api/admin/filters/products/fields', { credentials: 'include' })
      .then(r => r.json())
      .then(d => setFilterFields(d.fields || []))
      .catch(() => setFilterFields([]))
  }, [pickerOpen, filterFields])

  function buildLineItemFromSuggestion(it: LineItem, s: Suggestion): LineItem {
    const mrp = Number(s.mrp) || 0
    const basePrice = Number(s.base_price) || 0
    const priceExGst = Number(s.price_ex_gst) || 0
    const gstRate = india ? Number(s.gst_percentage ?? 18) : 0
    const discount_pct = s.discount_pct != null ? Number(s.discount_pct) : mrpDiscountPct(mrp, basePrice)
    // unit_price = MRP incl. GST (anchor); discount_pct is applied on top
    // Fall back to base_price if mrp is not set
    const unit_price = mrp > 0 ? mrp : round2(basePrice * (1 + gstRate / 100))
    return {
      ...it,
      product_id: s.product_id,
      product_name: productLabel(
        { product_name: s.name, variant_name: s.variant_name, sub_variant_name: s.sub_variant_name },
        ' — '
      ),
      product_sku: s.sku,
      variant_id: s.variant_id,
      sub_variant_id: s.sub_variant_id,
      variant_name: s.variant_name || '',
      sub_variant_name: s.sub_variant_name || '',
      hsn_code: s.hsn_code || '',
      gst_rate: gstRateValue(gstRate),
      unit_price,
      price_ex_gst: priceExGst || undefined,
      discount_pct,
      mrp,
      inventory_quantity: s.inventory_quantity ?? null,
      serialized: s.serialized ?? false,
      buy_unit: it.buy_unit,
      buy_mode: it.buy_mode,
      sell_unit_factor: it.sell_unit_factor,
      sell_unit_dimension: it.sell_unit_dimension,
      available_units: it.available_units,
    }
  }

  async function populateUnits(populated: LineItem): Promise<LineItem> {
    if (!populated.product_id) return populated
    const units = await fetchProductUnits(populated.product_id, populated.variant_id, populated.sub_variant_id)
    if (!units.length) return { ...populated, available_units: [], selected_unit_key: '', buy_unit: null }
    const defaultUnit = units[0]
    // Normalize quantity to the unit's grid so the input's min/step doesn't reject
    // it. Grid model matches the server (selling-unit.ts): a positive multiple of
    // qty_step, with min_qty as a floor. Snap the inherited quantity onto that grid.
    const step = defaultUnit.qty_step > 0 ? defaultUnit.qty_step : 1
    const floor = defaultUnit.min_qty || 0
    const minOnGrid = Math.max(step, Math.ceil((floor - 1e-9) / step) * step)
    const rawQty = parseFloat(String(populated.quantity)) || minOnGrid
    let qty = Math.round(Math.round(rawQty / step) * step * 1e9) / 1e9
    if (qty < minOnGrid) qty = minOnGrid
    if (defaultUnit.max_qty != null && qty > defaultUnit.max_qty) qty = defaultUnit.max_qty
    return {
      ...populated,
      available_units: units,
      selected_unit_key: defaultUnit.unit,
      buy_unit: defaultUnit.unit,
      buy_mode: defaultUnit.dimension === 'count' ? 'count' : defaultUnit.dimension,
      sell_unit_factor: defaultUnit.factor,
      sell_unit_dimension: defaultUnit.dimension,
      unit: defaultUnit.display_label.toUpperCase(),
      quantity: String(qty),
    }
  }

  function mergeOrReplaceItem(targetItemId: string, populated: LineItem): LineItem[] {
    if (!populated.product_id) {
      return items.map(it => (it.id === targetItemId ? populated : it))
    }
    const dupIdx = items.findIndex(
      it =>
        it.id !== targetItemId &&
        it.product_id === populated.product_id &&
        (it.variant_id || null) === (populated.variant_id || null) &&
        (it.sub_variant_id || null) === (populated.sub_variant_id || null)
    )
    if (dupIdx === -1) {
      return items.map(it => (it.id === targetItemId ? populated : it))
    }
    const addQty = Number(populated.quantity) || 1
    return items
      .map((it, i) => {
        if (i === dupIdx) {
          const existing = Number(it.quantity) || 0
          return { ...it, quantity: String(round3(existing + addQty)) }
        }
        return it
      })
      .filter(it => it.id !== targetItemId)
  }

  async function applyPickerProduct(s: Suggestion) {
    if (!pickerItemId) return
    const target = items.find(it => it.id === pickerItemId)
    if (!target) return
    const populated = buildLineItemFromSuggestion(target, s)
    const withUnits = await populateUnits(populated)
    onChange(mergeOrReplaceItem(pickerItemId, withUnits))
    setPickerOpen(false)
    setPickerItemId(null)
  }

  // ── Barcode scanning (hardware keyboard-wedge) ──────────────────────────────
  // A scan resolves to a product/variant and is added as a new line (or increments
  // an existing matching line). Uses a fresh blank line as the merge target so
  // mergeOrReplaceItem's dedupe logic collapses repeat scans into a qty bump.

  // Resolve a scanned code (SKU / barcode / GTIN / LOT / serial) to a common
  // Suggestion shape. Returns null (and toasts) if unresolved or a duplicate serial.
  // Shared by the always-on keyboard-wedge (handleScan → append) and the per-line
  // Scanner mode (fillScanLine → fill that line).
  async function resolveScanToSuggestion(scanned: string, fail: ScanFail): Promise<Suggestion | null> {
    const code = await toResolvableCode(scanned)
    const res = await fetch('/api/admin/scan/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ code }),
    })
    const data = await res.json().catch(() => ({}))
    if (res.status === 403) {
      fail(t('lineItems.toast.noPermission'))
      return null
    }
    if (!res.ok || data.kind === 'not_found' || (!data.item && !data.serial)) {
      fail(t('lineItems.toast.noProduct', { code }))
      return null
    }
    // Reset the captured serial each resolve; set only on a serial match below.
    lastScannedSerialRef.current = null

    // Resolve to a common { product_id, variant_id, sub_variant_id, name, sku,
    // pricing } shape regardless of whether it matched a SKU/barcode/GTIN (item),
    // a LOT/batch (item + sub_variant_id), or a SERIAL (serial payload).
    let src: any
    if (data.kind === 'serial') {
      // Only in-stock units can be sold. A serial already 'sold' (or 'reserved'
      // for another order) is not available — reject before it reaches a line.
      const status = String(data.serial.status || '')
      if (status && status !== 'in_stock') {
        const serial = String(data.serial.serial_number || code)
        fail(
          status === 'sold'
            ? t('lineItems.toast.serialSold', { serial })
            : status === 'reserved'
              ? t('lineItems.toast.serialReserved', { serial })
              : t('lineItems.toast.serialStatus', { serial, status })
        )
        return null
      }
      // Serial units are UNIQUE — a given serial may be added only once. A repeat
      // scan of the SAME serial is rejected (it's the same physical unit). Scanning
      // a DIFFERENT serial of the same product still increments that product's line.
      const sn = String(data.serial.serial_number || code)
      if (scannedSerialsRef.current.has(sn)) {
        fail(t('lineItems.toast.serialScanned', { serial: sn }))
        return null
      }
      // NOTE: recorded into scannedSerialsRef by the scan sink (handleScan /
      // fillScanLine) once the surviving line id is known, so it can be freed when
      // that line is removed / cleared.
      // Capture the serial identity so the scan sinks can report it to the parent
      // (onSerialScanned) as this line's auto-assignment.
      lastScannedSerialRef.current = {
        serial_number: sn,
        serial_id: data.serial.serial_id ?? null,
        product_id: data.serial.product_id ?? null,
        variant_id: data.serial.variant_id ?? null,
        sub_variant_id: data.serial.sub_variant_id ?? null,
      }
      // The resolve route now attaches the full priced product/variant `item` for a
      // serial too, so pricing/GST/HSN/discount populate exactly like a Name/SKU
      // scan. Fall back to the serial payload's identity fields if item is absent.
      const it = data.item ?? {}
      src = {
        id: it.id ?? (data.serial.variant_id || data.serial.product_id),
        product_id: data.serial.product_id,
        variant_id: data.serial.variant_id ?? null,
        sub_variant_id: data.serial.sub_variant_id ?? null,
        name: it.name ?? data.serial.product_name,
        variant_name: it.variant_name ?? data.serial.variant_name ?? null,
        sku: it.sku ?? data.serial.variant_sku ?? data.serial.product_sku,
        base_price: it.base_price ?? null,
        price_ex_gst: it.price_ex_gst ?? null,
        mrp: it.mrp ?? null,
        gst_percentage: it.gst_percentage ?? null,
        hsn_code: it.hsn_code ?? null,
        inventory_quantity: it.inventory_quantity ?? null,
        discount_pct: it.discount_pct ?? null,
        serialized: true,
      }
    } else {
      // product / variant / batch(lot) — all carry `item`. Batch includes
      // sub_variant_id + lot info; a lot re-scan increments qty (many units per lot).
      const it = data.item
      src = {
        id: it.id,
        product_id: it.product_id,
        variant_id: it.variant_id ?? null,
        sub_variant_id: it.sub_variant_id ?? null,
        name: it.name,
        variant_name: it.variant_name ?? null,
        sku: it.sku,
        base_price: it.base_price ?? null,
        price_ex_gst: it.price_ex_gst ?? null,
        mrp: it.mrp ?? null,
        gst_percentage: it.gst_percentage ?? null,
        hsn_code: it.hsn_code ?? null,
        inventory_quantity: it.inventory_quantity ?? null,
        discount_pct: it.discount_pct ?? null,
        serialized: it.serialized ?? null,
      }
      if (data.kind === 'batch')
        showToast(t('lineItems.toast.lotAdded', { lot: String(data.item.lot_number || code), name: String(it.name) }), 'info')
    }

    return {
      id: src.id,
      product_id: src.product_id,
      variant_id: src.variant_id,
      sub_variant_id: src.sub_variant_id,
      name: src.name,
      variant_name: src.variant_name,
      sku: src.sku,
      base_price: src.base_price ?? null,
      price_ex_gst: src.price_ex_gst ?? null,
      mrp: src.mrp ?? null,
      gst_percentage: src.gst_percentage ?? null,
      hsn_code: src.hsn_code ?? null,
      inventory_quantity: src.inventory_quantity ?? null,
      discount_pct: src.discount_pct ?? null,
      serialized: src.serialized ?? null,
    }
  }

  async function handleScan(code: string, fail: ScanFail = toastFail): Promise<boolean> {
    try {
      const suggestion = await resolveScanToSuggestion(code, fail)
      if (!suggestion) return false
      // Build the line with its selling-unit defaults, then merge — increments an
      // existing matching line by ONE selling unit (respects the unit factor via
      // populated.quantity), or adds a new line. Same path manual add uses.
      const blank = newLineItem(india)
      const populated = buildLineItemFromSuggestion(blank, suggestion)
      const withUnits = await populateUnits(populated)
      const addQty = Number(withUnits.quantity) || 1
      const dupIdx = items.findIndex(
        x =>
          x.product_id === withUnits.product_id &&
          (x.variant_id || null) === (withUnits.variant_id || null) &&
          (x.sub_variant_id || null) === (withUnits.sub_variant_id || null)
      )
      const survivingLineId = dupIdx === -1 ? withUnits.id : items[dupIdx].id
      if (dupIdx === -1) {
        onChange([...items, withUnits])
      } else {
        onChange(
          items.map((x, i) =>
            i === dupIdx ? { ...x, quantity: String(round3((Number(x.quantity) || 0) + addQty)) } : x
          )
        )
      }
      // Auto-assign the scanned serial to the surviving line (parent dedupes).
      const scanned = lastScannedSerialRef.current
      if (scanned) {
        scannedSerialsRef.current.set(scanned.serial_number, survivingLineId)
        if (onSerialScanned) onSerialScanned(survivingLineId, scanned)
      }
      showToast(t('lineItems.toast.added', { name: withUnits.product_name }), 'success')
      return true
    } catch {
      fail(t('lineItems.toast.lookupFailed'))
      return false
    }
  }

  // captureInInputs: true — operators scan while a form field (customer name, qty,
  // etc.) is focused, so the burst must be captured regardless of focus. The hook
  // swallows the fast burst chars so the scanned code isn't also typed into the
  // focused field; slow manual typing is unaffected.
  useBarcodeScanner({ onScan: handleScan, enabled: scanEnabled, captureInInputs: true })

  // Per-line Scanner mode: resolve the scanned code and FILL that specific line
  // (item.id) — same manual-add path as the Name/SKU typeahead onSelect handlers.
  // mergeOrReplaceItem fills the target row, or (if a matching row already exists)
  // increments that row by one selling unit and drops the now-empty target. Then
  // auto-append a fresh blank line in Scanner mode so scanning continues hands-free.
  async function fillScanLine(
    itemId: string,
    code: string,
    { fail = toastFail, nextScanLine = true }: { fail?: ScanFail; nextScanLine?: boolean } = {}
  ): Promise<boolean> {
    const trimmed = code.trim()
    if (!trimmed) return false
    const target = items.find(it => it.id === itemId)
    if (!target) return false
    try {
      const suggestion = await resolveScanToSuggestion(trimmed, fail)
      if (!suggestion) {
        // Not found (or duplicate serial) — clear this line's field so the operator
        // can immediately re-scan without manually clearing the bad value.
        setScanInputs(p => {
          const n = { ...p }
          delete n[itemId]
          return n
        })
        return false
      }
      const populated = buildLineItemFromSuggestion(target, suggestion)
      const withUnits = await populateUnits(populated)
      // Determine the surviving line id BEFORE merge: if a matching line already
      // exists (other than this target), mergeOrReplaceItem bumps THAT line's qty
      // and drops the target — so the serial belongs to the pre-existing line.
      const dupLine = items.find(
        it =>
          it.id !== itemId &&
          it.product_id === withUnits.product_id &&
          (it.variant_id || null) === (withUnits.variant_id || null) &&
          (it.sub_variant_id || null) === (withUnits.sub_variant_id || null)
      )
      const survivingLineId = dupLine ? dupLine.id : itemId
      const merged = mergeOrReplaceItem(itemId, withUnits)
      if (nextScanLine) {
        const blank = newLineItem(india)
        onChange([...merged, blank])
        setSearchModes(p => ({ ...p, [blank.id]: 'scanner' }))
      } else {
        onChange(merged)
      }
      setScanInputs(p => {
        const n = { ...p }
        delete n[itemId]
        return n
      })
      // Auto-assign the scanned serial to the surviving line (parent dedupes).
      const scanned = lastScannedSerialRef.current
      if (scanned) {
        scannedSerialsRef.current.set(scanned.serial_number, survivingLineId)
        if (onSerialScanned) onSerialScanned(survivingLineId, scanned)
      }
      showToast(t('lineItems.toast.added', { name: withUnits.product_name }), 'success')
      return true
    } catch {
      fail(t('lineItems.toast.lookupFailed'))
      return false
    }
  }

  function toastFail(message: string) {
    showToast(message, 'error')
  }

  // A camera read: errors stay inside the scanner so the operator can aim again.
  async function addFromCamera(code: string): Promise<string | null> {
    let message: string = t('lineItems.toast.noProductThatCode')
    const fail: ScanFail = m => {
      message = m
    }
    const target = camera?.itemId ?? items.find(isBlankLine)?.id ?? null
    const added = target ? await fillScanLine(target, code, { fail, nextScanLine: false }) : await handleScan(code, fail)
    return added ? null : message
  }

  function cameraButton(itemId: string) {
    if (!canScan) return null
    return (
      <button
        type="button"
        onClick={() => setCamera({ itemId })}
        aria-label={t('lineItems.scanCamera')}
        title={t('lineItems.scanCamera')}
        className="hit-44 relative inline-flex h-control-sm w-11 shrink-0 items-center justify-center rounded-lg bg-accent-500 text-white hover:bg-accent-600 md:hidden"
      >
        <ScanBarcode className="h-5 w-5" aria-hidden />
      </button>
    )
  }

  function filterButton(itemId: string) {
    return (
      <button
        type="button"
        onClick={() => openPicker(itemId, filterQuery, true)}
        aria-label={t('lineItems.advancedFilters')}
        title={t('lineItems.advancedFilters')}
        className={`relative inline-flex h-control-sm w-10 shrink-0 items-center justify-center rounded-lg border bg-surface transition-colors hover:bg-surface-secondary ${filterCount > 0 ? 'border-accent-500 text-accent-600' : 'border-border-secondary text-foreground-secondary'}`}
      >
        <SlidersHorizontal className="h-4 w-4" aria-hidden />
        {filterCount > 0 && (
          <span
            title={t('lineItems.filtersActive', { count: filterCount })}
            className="absolute -end-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-500 px-1 text-[10px] font-bold leading-none text-white"
          >
            {filterCount}
          </span>
        )}
      </button>
    )
  }

  // Free every scanned-serial dedupe entry that belongs to a line, so those physical
  // units can be scanned again after the line is removed or its product cleared.
  function freeScannedSerialsForLine(lineId: string) {
    for (const [sn, lid] of scannedSerialsRef.current) {
      if (lid === lineId) scannedSerialsRef.current.delete(sn)
    }
  }

  function clearProduct(itemId: string) {
    freeScannedSerialsForLine(itemId)
    onChange(
      items.map(it =>
        it.id !== itemId
          ? it
          : {
              ...it,
              product_id: null,
              product_name: '',
              product_sku: '',
              variant_id: null,
              variant_name: '',
              hsn_code: '',
              gst_rate: startGstRate(india),
              unit_price: 0,
              discount_pct: 0,
              mrp: 0,
              inventory_quantity: null,
              buy_unit: null,
              buy_mode: null,
              sell_unit_factor: 1,
              sell_unit_dimension: null,
              available_units: [],
              selected_unit_key: '',
            }
      )
    )
    setNameInputs(p => {
      const n = { ...p }
      delete n[itemId]
      return n
    })
    setSkuInputs(p => {
      const n = { ...p }
      delete n[itemId]
      return n
    })
    setScanInputs(p => {
      const n = { ...p }
      delete n[itemId]
      return n
    })
    setSearchModes(p => {
      const n = { ...p }
      delete n[itemId]
      return n
    })
  }

  // Turn a line into a free-text custom item (keeps qty / GST / HSN already typed).
  function makeCustom(itemId: string) {
    freeScannedSerialsForLine(itemId)
    onChange(
      items.map(it =>
        it.id !== itemId
          ? it
          : {
              ...newCustomLineItem(india),
              id: it.id,
              product_name: nameInputs[itemId] ?? '',
              hsn_code: it.hsn_code,
              gst_rate: it.gst_rate || startGstRate(india),
              quantity: it.quantity || 1,
            }
      )
    )
  }

  // Custom line → back to store-product search.
  function customToSearch(itemId: string) {
    onChange(items.map(it => (it.id !== itemId ? it : { ...newLineItem(india), id: it.id, quantity: it.quantity || 1 })))
  }

  function clearCustom(itemId: string) {
    onChange(
      items.map(it =>
        it.id !== itemId
          ? it
          : { ...it, product_name: '', hsn_code: '', unit_price: 0, discount_pct: 0, unit: 'PCS', quantity: 1 }
      )
    )
  }

  function updateItem(id: string, field: keyof LineItem, value: string) {
    if (field === 'quantity') {
      // If quantity drops, tell the parent so it can trim any serial assignments
      // beyond the new count (a serialized line needs exactly `quantity` serials).
      const prev = items.find(it => it.id === id)
      const prevQty = prev ? Number(prev.quantity) || 0 : 0
      const nextQty = Number(value) || 0
      if (nextQty < prevQty) {
        if (onQuantityReduced) onQuantityReduced(id, nextQty)
        // Free the dedupe entries for the trimmed tail (insertion order mirrors scan
        // order) so those physical units can be scanned again.
        const forLine = [...scannedSerialsRef.current.entries()].filter(([, lid]) => lid === id)
        for (const [sn] of forLine.slice(Math.max(0, nextQty))) scannedSerialsRef.current.delete(sn)
      }
    }
    // Per-unit add-ons follow their product line's quantity.
    const addonQty = field === 'quantity' ? Math.max(1, Math.round(Number(value) || 1)) : 0
    onChange(
      items.map(it =>
        it.id === id
          ? {
              ...it,
              [field]: value,
              // Papers save a catalogue line at its MRP, so a typed price moves the line's own MRP with it.
              ...(field === 'unit_price' && it.product_id && Number(it.mrp) > 0 ? { mrp: Number(value) || 0 } : {}),
            }
          : addonQty && it.addon_of === id && it.addon_per_unit
            ? { ...it, quantity: addonQty }
            : it
      )
    )
  }

  const rawTotal = items.reduce((s, it) => s + calcLine(it, gstEnabled), 0)
  const taxableValue = items.reduce((s, it) => {
    const qty = Number(it.quantity) || 0
    const gstRate = Number(it.gst_rate) || 0
    const mrpEx = (Number(it.unit_price) || 0) / (1 + gstRate / 100)
    const su = getSelectedUnit(it)
    const effectiveQty = su && su.dimension === 'count' && su.factor > 1 ? qty * su.factor : qty
    return s + lineItemInclGst(effectiveQty, mrpEx, Number(it.discount_pct) || 0, 0)
  }, 0)
  const cgst = gstEnabled
    ? items.reduce((s, it) => {
        const qty = Number(it.quantity) || 0
        const gstRate = Number(it.gst_rate) || 0
        const mrpEx = (Number(it.unit_price) || 0) / (1 + gstRate / 100)
        const su = getSelectedUnit(it)
        const effectiveQty = su && su.dimension === 'count' && su.factor > 1 ? qty * su.factor : qty
        const exAmt = lineItemInclGst(effectiveQty, mrpEx, Number(it.discount_pct) || 0, 0)
        return s + (exAmt * gstRate) / 200
      }, 0)
    : 0
  const sgst = cgst
  // Another Indian state is charged IGST at the whole rate (IGST Act s.10(1)(ca)), GSTIN or not.
  const interState = gstEnabled && isInterStateSupply({ shipTo: taxState, billTo, store: storeStateCode })
  const linesTotal = round2(rawTotal)
  const roundOff = round2(linesTotal - rawTotal)
  const total = extras
    ? round2(Math.max(0, linesTotal - extras.discount - extras.businessDiscount + extras.shipping + extras.codFee) + extras.services)
    : linesTotal
  const extraRows: [label: string, amount: number][] = extras
    ? [
        [t('invoices.detail.couponDiscount'), -extras.discount],
        [t('invoices.detail.businessDiscount'), -extras.businessDiscount],
        [t('invoices.detail.shipping'), extras.shipping],
        [india ? t('orders.view.codFee') : t('orders.view.abroad.codFee'), extras.codFee],
        [t('productForm.tabs.services'), extras.services],
      ]
    : []
  // A store abroad that charges its own tax: what the document will carry once saved.
  const storeTax = useCheckoutTax(
    {
      lines: [
        ...items.filter(it => !isBlankLine(it)).map(it => ({ productId: it.product_id || null, amount: roundMoney(calcLine(it, false), currency) })),
        ...(extras?.services ? [{ productId: null, amount: extras.services }] : []),
      ],
      ...(extras && { discount: extras.discount + extras.businessDiscount, shipping: extras.shipping }),
      state: taxState,
    },
    { url: '/api/admin/taxes/preview', wait: 300 }
  )
  useEffect(() => onStoreTax?.(storeTax), [onStoreTax, storeTax])

  return (
    <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('lineItems.title')}</h2>
        <div className="flex flex-wrap items-center gap-4 md:gap-3">
          {canScan && (
            <button
              type="button"
              onClick={() => setCamera({ itemId: null })}
              aria-label={t('lineItems.scanAdd')}
              title={t('lineItems.scanAdd')}
              className="hit-44 relative flex items-center gap-1.5 text-xs font-semibold px-2 h-control-sm rounded-lg border border-accent-500 text-accent-500 md:hidden"
            >
              <ScanBarcode className="h-4 w-4" aria-hidden />
              {t('lineItems.scan')}
            </button>
          )}
          <button
            type="button"
            onClick={() => setScanEnabled(v => !v)}
            title={scanEnabled ? t('lineItems.scanningOnTitle') : t('lineItems.scanningOffTitle')}
            className={`hidden md:flex items-center gap-1.5 text-xs font-semibold px-2 h-control-sm rounded-lg border transition-colors ${scanEnabled ? 'border-accent-500 bg-accent-500/10 text-accent-500' : 'border-border-default text-foreground-muted hover:bg-surface-secondary'}`}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M4 6h1m3 0h1m3 0v12M4 18h1m11-12h1M8 18h1m7-12v12m3-12h1v12h-1"
              />
            </svg>
            {scanEnabled ? t('lineItems.scanOn') : t('lineItems.scanOff')}
          </button>
          <DocumentAddonPicker items={items} gstEnabled={gstEnabled} onInsert={line => onChange([...items.filter(it => !isBlankLine(it)), line])} />
          <button
            type="button"
            onClick={() => onChange([...items.filter(it => !isBlankLine(it)), newCustomLineItem(india)])}
            title={t('lineItems.customTitle')}
            className="hit-44 relative text-xs text-foreground-secondary font-semibold hover:text-foreground transition-colors"
          >
            {t('lineItems.customItem')}
          </button>
          <button
            type="button"
            onClick={() => onChange([...items, newLineItem(india)])}
            className="hit-44 relative flex items-center gap-1 text-xs text-accent-500 font-semibold hover:text-accent-600 transition-colors"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            {t('lineItems.addItem')}
          </button>
        </div>
      </div>

      <div className="space-y-3">
        {items.map((item, idx) => {
          // Phones have no hardware scanner: name search first, the camera button beside it.
          const mode = searchModes[item.id] ?? (isMobile ? 'name' : 'scanner')
          const custom = isCustomLine(item)
          const hasProduct = !!item.product_id
          const issues = custom && (item.product_name || Number(item.unit_price)) ? lineItemIssues(item, {}, t) : []

          return (
            <div key={item.id} className="border border-border-default rounded-lg p-3 space-y-3 bg-surface-elevated">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground-muted uppercase tracking-wide">
                  {t('lineItems.itemN', { number: idx + 1 })}
                </span>
                {items.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      freeScannedSerialsForLine(item.id)
                      onChange(items.filter(i => i.id !== item.id && i.addon_of !== item.id))
                    }}
                    className="hit-44 relative text-xs text-red-500 hover:text-red-600 font-medium"
                  >
                    {tc('actions.remove')}
                  </button>
                )}
              </div>

              <div className="relative">
                {custom ? (
                  <div className="px-3 py-2 bg-surface-secondary rounded-lg border border-dashed border-amber-500/60 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={badgeCls('amber')}>
                        {t('lineItems.customBadge')}
                      </span>
                      <span className="flex items-center gap-3 shrink-0">
                        <button
                          type="button"
                          onClick={() => clearCustom(item.id)}
                          className="text-xs text-foreground-secondary font-semibold hover:text-foreground transition-colors"
                        >
                          {tc('actions.clear')}
                        </button>
                        <button
                          type="button"
                          onClick={() => customToSearch(item.id)}
                          className="text-xs text-accent-500 font-semibold hover:text-accent-600 transition-colors"
                        >
                          {t('lineItems.searchStore')}
                        </button>
                      </span>
                    </div>
                    <div>
                      <label className={labelCls}>
                        {t('lineItems.itemNameLabel')} <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={item.product_name}
                        onChange={e => updateItem(item.id, 'product_name', e.target.value)}
                        maxLength={255}
                        className={inputCls}
                        placeholder={t('lineItems.itemNamePlaceholder')}
                        autoFocus={!item.product_name}
                      />
                    </div>
                  </div>
                ) : hasProduct ? (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 bg-surface-secondary rounded-lg border border-border-default">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground truncate" title={item.product_name}>{item.product_name}</p>
                      {variantLabel({ variant_name: item.variant_name, sub_variant_name: item.sub_variant_name }) && (
                        <p className="text-xs text-foreground-secondary truncate" title={variantLabel({ variant_name: item.variant_name, sub_variant_name: item.sub_variant_name }) || undefined}>
                          {variantLabel({ variant_name: item.variant_name, sub_variant_name: item.sub_variant_name })}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-2 mt-0.5">
                        {item.product_sku && (
                          <p className="min-w-0 text-xs text-foreground-muted font-mono [overflow-wrap:anywhere]">
                            <span className="inline-flex items-center gap-1">
                              {item.product_sku}
                              <CopySku sku={item.product_sku} />
                            </span>
                          </p>
                        )}
                        {assignedBatchLabels?.[item.id] ? (
                          <button
                            type="button"
                            onClick={() => onStockBadgeClick?.(item)}
                            className={`${badgeCls('blue')} !whitespace-normal text-start cursor-pointer hover:opacity-80 transition-opacity`}
                          >
                            {t('lineItems.batch', { label: assignedBatchLabels[item.id] })}
                          </button>
                        ) : (
                          item.inventory_quantity !== null &&
                          (() => {
                            const su = getSelectedUnit(item)
                            const factor = su && su.dimension === 'count' && su.factor > 1 ? su.factor : 1
                            const stockInUnits =
                              factor > 1 ? Math.floor(item.inventory_quantity / factor) : Number(item.inventory_quantity)
                            const unitLabel = factor > 1 ? (su?.display_label ?? item.buy_unit ?? t('lineItems.units')) : t('lineItems.pcs')
                            const isOut = stockInUnits === 0
                            const isLow = !isOut && stockInUnits <= 5
                            return onStockBadgeClick && !isOut ? (
                              <button
                                type="button"
                                onClick={() => onStockBadgeClick(item)}
                                className={`${badgeCls(isLow ? 'amber' : 'green')} cursor-pointer hover:opacity-80 transition-opacity`}
                              >
                                {t('lineItems.stock', { count: fmtQty(stockInUnits), unit: unitLabel })}
                              </button>
                            ) : (
                              <span className={badgeCls(isOut ? 'red' : isLow ? 'amber' : 'green')}>
                                {isOut ? t('lineItems.outOfStock') : t('lineItems.stock', { count: fmtQty(stockInUnits), unit: unitLabel })}
                              </span>
                            )
                          })()
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => clearProduct(item.id)}
                      className="hit-44 relative shrink-0 text-xs text-accent-500 font-semibold hover:text-accent-600 transition-colors"
                    >
                      {t('lineItems.change')}
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-1 mb-2 p-1 bg-surface-secondary rounded-lg w-fit max-w-full">
                      {(['name', 'sku', 'category', 'scanner'] as SearchMode[]).map(m => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setSearchModes(p => ({ ...p, [item.id]: m }))
                            setNameInputs(p => {
                              const n = { ...p }
                              delete n[item.id]
                              return n
                            })
                            setSkuInputs(p => {
                              const n = { ...p }
                              delete n[item.id]
                              return n
                            })
                            setScanInputs(p => {
                              const n = { ...p }
                              delete n[item.id]
                              return n
                            })
                          }}
                          className={`px-3 py-1 max-md:min-h-control rounded-md text-xs font-medium transition-colors ${mode === m ? 'bg-accent-500 text-white shadow-sm' : 'text-foreground-secondary hover:text-foreground'}`}
                        >
                          {m === 'name' ? t('lineItems.mode.name') : m === 'sku' ? 'SKU' : m === 'category' ? t('lineItems.mode.category') : t('lineItems.mode.scanner')}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => makeCustom(item.id)}
                        title={t('lineItems.notInStoreTitle')}
                        className="px-3 py-1 max-md:min-h-control rounded-md text-xs font-medium text-amber-700 dark:text-amber-400 hover:text-amber-800 transition-colors"
                      >
                        {t('lineItems.customItem')}
                      </button>
                    </div>

                    {mode === 'name' && (
                      <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <AdminTypeahead
                            type="line_items"
                            field="name"
                            params={filterQuery}
                            value={nameInputs[item.id] ?? ''}
                            onChange={v => setNameInputs(p => ({ ...p, [item.id]: v }))}
                            onSelect={async s => {
                              const d = decodeLineItemId(s.id)
                              const populated: LineItem = {
                                ...item,
                                product_id: d.product_id,
                                product_name: s.label,
                                product_sku: s.sublabel?.split(' · ')[0] ?? '',
                                variant_id: d.variant_id,
                                sub_variant_id: d.sub_variant_id,
                                variant_name: d.variant_name,
                                sub_variant_name: d.sub_variant_name,
                                hsn_code: d.hsn_code,
                                gst_rate: india ? d.gst_percentage : startGstRate(false),
                                unit_price: d.unit_price,
                                discount_pct: d.discount_pct,
                                mrp: d.mrp,
                                inventory_quantity: d.inventory_quantity,
                                serialized: d.serialized,
                                buy_unit: item.buy_unit,
                                buy_mode: item.buy_mode,
                                sell_unit_factor: item.sell_unit_factor,
                                sell_unit_dimension: item.sell_unit_dimension,
                                available_units: item.available_units,
                              }
                              const withUnits = await populateUnits(populated)
                              onChange(mergeOrReplaceItem(item.id, withUnits))
                            }}
                            inputClassName={inputCls}
                            placeholder={t('lineItems.namePlaceholder')}
                          />
                        </div>
                        {filterButton(item.id)}
                        {cameraButton(item.id)}
                      </div>
                    )}

                    {mode === 'sku' && (
                      <div className="flex items-start gap-2">
                        <div className="min-w-0 flex-1">
                          <AdminTypeahead
                            type="line_items"
                            field="sku"
                            params={filterQuery}
                            value={skuInputs[item.id] ?? ''}
                            onChange={v => setSkuInputs(p => ({ ...p, [item.id]: v }))}
                            onSelect={async s => {
                              const d = decodeLineItemId(s.id)
                              const sku = s.sublabel?.split(' · ')[0] ?? ''
                              const populated: LineItem = {
                                ...item,
                                product_id: d.product_id,
                                product_name: s.label,
                                product_sku: sku,
                                variant_id: d.variant_id,
                                sub_variant_id: d.sub_variant_id,
                                variant_name: d.variant_name,
                                sub_variant_name: d.sub_variant_name,
                                hsn_code: d.hsn_code,
                                gst_rate: india ? d.gst_percentage : startGstRate(false),
                                unit_price: d.unit_price,
                                discount_pct: d.discount_pct,
                                mrp: d.mrp,
                                inventory_quantity: d.inventory_quantity,
                                serialized: d.serialized,
                                buy_unit: item.buy_unit,
                                buy_mode: item.buy_mode,
                                sell_unit_factor: item.sell_unit_factor,
                                sell_unit_dimension: item.sell_unit_dimension,
                                available_units: item.available_units,
                              }
                              const withUnits = await populateUnits(populated)
                              onChange(mergeOrReplaceItem(item.id, withUnits))
                            }}
                            inputClassName={inputCls + ' font-mono'}
                            placeholder={t('lineItems.skuPlaceholder')}
                          />
                        </div>
                        {filterButton(item.id)}
                        {cameraButton(item.id)}
                      </div>
                    )}

                    {mode === 'category' && (
                      <div className="flex gap-2">
                        <div className="flex-1 min-w-0">
                          <AdminSelect
                            value={categoryIds[item.id] ?? ''}
                            onChange={v => setCategoryIds(p => ({ ...p, [item.id]: v }))}
                            placeholder={t('lineItems.categoryPlaceholder')}
                            options={categories.map(c => ({ value: c.id, label: c.name }))}
                          />
                        </div>
                        <button
                          type="button"
                          disabled={!categoryIds[item.id]}
                          onClick={() => openPicker(item.id, `category_id=${encodeURIComponent(categoryIds[item.id] ?? '')}`, false)}
                          className="px-3 h-control-sm bg-accent-500 hover:bg-accent-600 disabled:opacity-40 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                        >
                          {t('lineItems.selectProduct')}
                        </button>
                      </div>
                    )}

                    {mode === 'scanner' && (
                      <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-accent-500 bg-accent-500/10">
                        <svg
                          className="w-4 h-4 shrink-0 text-accent-500"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                          strokeWidth={2}
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M4 6h1m3 0h1m3 0v12M4 18h1m11-12h1M8 18h1m7-12v12m3-12h1v12h-1"
                          />
                        </svg>
                        <input
                          data-scan-box
                          type="text"
                          value={scanInputs[item.id] ?? ''}
                          onChange={e => setScanInputs(p => ({ ...p, [item.id]: e.target.value }))}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              e.stopPropagation()
                              fillScanLine(item.id, scanInputs[item.id] ?? '')
                            }
                          }}
                          className="flex-1 min-w-0 bg-transparent border-none outline-none text-sm text-foreground placeholder:text-foreground-muted"
                          placeholder={t('lineItems.scanPlaceholder')}
                          autoComplete="off"
                          spellCheck={false}
                          autoFocus
                        />
                        {cameraButton(item.id)}
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                {india && <div>
                  <label className={labelCls}>{t('lineItems.hsnCode')}</label>
                  <input
                    type="text"
                    value={item.hsn_code}
                    onChange={e => updateItem(item.id, 'hsn_code', e.target.value)}
                    className={inputCls + ' font-mono'}
                    placeholder="9999"
                  />
                </div>}
                {gstEnabled && (
                  <div>
                    {/* i18n-ignore */}
                    <label className={labelCls}>GST %</label>
                    <AdminSelect
                      sm
                      value={item.gst_rate}
                      onChange={v => updateItem(item.id, 'gst_rate', v)}
                      options={ALLOWED_GST_RATES.map(r => ({ value: String(r), label: `${r}%` }))}
                    />
                  </div>
                )}
                <div>
                  <label className={labelCls}>
                    {t('lineItems.quantity')} <span className="text-red-500">*</span>
                  </label>
                  {(() => {
                    const su = getSelectedUnit(item)
                    // Grid model MUST match the server (src/lib/selling-unit.ts):
                    // a valid quantity is a positive multiple of qty_step (offset 0),
                    // with min_qty a FLOOR — not a grid offset. (An earlier bug used
                    // `min + n·step`, so a stored min_qty like 0.001 made the browser
                    // reject clean integers such as 2 → "nearest valid 1.001, 2.001".)
                    // Custom lines take any positive quantity (e.g. 2.5 m).
                    const qStep = su ? (su.qty_step > 0 ? su.qty_step : 1) : custom ? 0.001 : 1
                    const qFloor = su ? su.min_qty : 0
                    // Smallest step-multiple that is still ≥ the min_qty floor.
                    const qMin = Math.max(qStep, Math.round(Math.ceil((qFloor - 1e-9) / qStep) * qStep * 1e9) / 1e9)
                    // UI only caps at product_units.max_qty — stock is checked at finalization
                    const qMax: number | undefined = su?.max_qty != null ? su.max_qty : undefined
                    const clamp = (v: number) => {
                      // Snap to the nearest positive step-multiple, then apply floor/cap.
                      let r = Math.round(Math.round(v / qStep) * qStep * 1e9) / 1e9
                      if (r < qMin) r = qMin
                      if (qMax != null && r > qMax) r = qMax
                      return r
                    }
                    const cur = parseFloat(String(item.quantity)) || qMin
                    return (
                      <div>
                        {su ? (
                          // The same field box as the inputs beside it.
                          <div className="field-sm w-full flex items-center gap-0.5 px-0.5 border border-border-secondary bg-surface focus-within:ring-2 focus-within:ring-accent-500 focus-within:border-transparent">
                            <button
                              type="button"
                              aria-label={t('lineItems.decrease')}
                              onClick={() => updateItem(item.id, 'quantity', String(clamp(cur - qStep)))}
                              disabled={cur <= qMin}
                              className="h-full px-1.5 text-foreground-secondary hover:text-foreground disabled:opacity-30 transition-colors"
                            >
                              <svg
                                className="w-3 h-3 rtl:-scale-x-100"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth={2.5}
                              >
                                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                              </svg>
                            </button>
                            <input
                              type="number"
                              min={qMin}
                              step={qStep}
                              max={qMax}
                              value={item.quantity}
                              onChange={e => updateItem(item.id, 'quantity', e.target.value)}
                              onBlur={e => {
                                let v = parseFloat(e.target.value)
                                updateItem(item.id, 'quantity', String(clamp(isNaN(v) ? qMin : v)))
                              }}
                              required
                              className="!h-full flex-1 min-w-0 p-0 text-center text-sm font-medium bg-transparent border-none outline-none focus:ring-0 text-foreground [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                            />
                            <button
                              type="button"
                              aria-label={t('lineItems.increase')}
                              onClick={() => updateItem(item.id, 'quantity', String(clamp(cur + qStep)))}
                              disabled={qMax != null && cur >= qMax}
                              className="h-full px-1.5 text-foreground-secondary hover:text-foreground disabled:opacity-30 transition-colors"
                            >
                              <svg
                                className="w-3 h-3 rtl:-scale-x-100"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth={2.5}
                              >
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                              </svg>
                            </button>
                          </div>
                        ) : (
                          <input
                            type="number"
                            min={qMin}
                            step={custom ? 'any' : qStep}
                            max={qMax}
                            value={item.quantity}
                            onChange={e => updateItem(item.id, 'quantity', e.target.value)}
                            onBlur={e => {
                              let v = parseFloat(e.target.value)
                              if (isNaN(v) || v < qMin) v = custom ? 1 : qMin
                              if (qMax != null && v > qMax) v = qMax
                              updateItem(item.id, 'quantity', String(v))
                            }}
                            required
                            className={inputCls}
                          />
                        )}
                        {su && su.factor > 1 && Number(item.quantity) > 0 && (
                          <p className="text-[10px] text-foreground-secondary mt-0.5">
                            {t('lineItems.pcsTotal', { count: Math.round(Number(item.quantity) * su.factor) })}
                            {item.inventory_quantity != null && (
                              <span
                                className={
                                  Number(item.quantity) * su.factor > item.inventory_quantity
                                    ? ' text-amber-500 font-medium'
                                    : ''
                                }
                              >
                                {' · '}
                                {item.held_quantity
                                  ? t('lineItems.stockPcsHeld', { count: fmtQty(item.inventory_quantity), held: fmtQty(item.held_quantity) })
                                  : t('lineItems.stockPcs', { count: fmtQty(item.inventory_quantity) })}
                              </span>
                            )}
                          </p>
                        )}
                      </div>
                    )
                  })()}
                </div>
                <div>
                  <label className={labelCls}>{t('lineItems.unit')}</label>
                  {custom ? (
                    <input
                      type="text"
                      value={item.unit}
                      onChange={e => updateItem(item.id, 'unit', e.target.value.toUpperCase())}
                      maxLength={CUSTOM_UNIT_MAX}
                      className={inputCls + ' uppercase'}
                      // i18n-ignore: the stored unit code
                      placeholder="PCS"
                      title={t('lineItems.freeUnitTitle', { max: CUSTOM_UNIT_MAX })}
                    />
                  ) : (
                    (() => {
                      const countUnits = item.available_units.filter(u => u.dimension === 'count')
                      if (countUnits.length > 1) {
                        const selectedKey = item.selected_unit_key || countUnits[0].unit
                        return (
                          <AdminSelect
                            sm
                            value={selectedKey}
                            onChange={v => {
                              const picked = item.available_units.find(u => u.unit === v)
                              if (!picked) return
                              onChange(
                                items.map(it =>
                                  it.id !== item.id
                                    ? it
                                    : {
                                        ...it,
                                        selected_unit_key: picked.unit,
                                        buy_unit: picked.unit,
                                        sell_unit_factor: picked.factor,
                                        unit: picked.display_label.toUpperCase(),
                                      }
                                )
                              )
                            }}
                            options={countUnits.map(u => ({
                              value: u.unit,
                              label: u.display_label + (u.factor > 1 ? ` ${t('lineItems.packSize', { count: u.factor })}` : ''),
                            }))}
                          />
                        )
                      }
                      return (
                        <div
                          className={
                            inputCls +
                            ' flex items-center justify-center font-medium text-center select-none bg-surface-secondary text-foreground'
                          }
                        >
                          {item.buy_unit ? (getSelectedUnit(item)?.display_label ?? item.buy_unit) : item.unit || '—'}
                        </div>
                      )
                    })()
                  )}
                </div>
                <div>
                  <label className={labelCls}>
                    {custom ? (gstEnabled ? t('lineItems.rateInclGst') : t('lineItems.rate')) : gstEnabled ? t('lineItems.mrpInclGst') : india ? 'MRP' : t('products.abroad.listPrice')}{' '}
                    <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={typeof item.unit_price === 'number' ? round2(item.unit_price) : item.unit_price}
                    onChange={e => updateItem(item.id, 'unit_price', e.target.value)}
                    required
                    className={inputCls}
                    placeholder="0.00"
                  />
                </div>
                <div>
                  <label className={labelCls}>{t('lineItems.discountPct')}</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={item.discount_pct}
                    onChange={e => updateItem(item.id, 'discount_pct', e.target.value)}
                    className={inputCls}
                    placeholder="0"
                  />
                </div>
              </div>

              {issues.length > 0 && (
                <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                  {issues.join(' · ')}
                </p>
              )}

              {Number(item.unit_price) > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-foreground-secondary tabular-nums">
                  {Number(item.discount_pct) > 0 ? (
                    (() => {
                      // MRP is per piece; a pack unit (set of 10) also shows the net for one pack.
                      const su = getSelectedUnit(item)
                      const pack = su && su.dimension === 'count' && su.factor > 1 ? su : null
                      const perPiece = pack ? calcLine({ ...item, quantity: 1 / pack.factor }, gstEnabled) : calcLine({ ...item, quantity: 1 }, gstEnabled)
                      return (
                        <span>
                          {india ? 'MRP' : t('products.abroad.listPrice')}: <span className="line-through text-foreground-muted">{money(Number(item.unit_price))}</span>
                          {pack ? t('lineItems.perPiece') : ''}
                          {' · '}{t('lineItems.disc')}{' '}
                          <span className="text-green-700 dark:text-green-400 font-medium">{item.discount_pct}%</span>
                          {' · '}{t('lineItems.net')}{' '}
                          <span className="font-medium text-foreground">{money(perPiece)}</span>
                          {pack ? (
                            <>
                              {t('lineItems.perPiece')}{' · '}
                              <span className="font-medium text-foreground">{money(calcLine({ ...item, quantity: 1 }, gstEnabled))}</span>/
                              {pack.display_label}
                            </>
                          ) : null}
                        </span>
                      )
                    })()
                  ) : (
                    <span />
                  )}
                  <span className="ms-auto">
                    {t('lineItems.lineTotal')}{' '}
                    <span className="font-semibold text-foreground">{money(calcLine(item, gstEnabled))}</span>
                  </span>
                </div>
              )}

              {hasProduct && (
                <LineAddonOffers
                  line={item}
                  items={items}
                  onInsert={added => {
                    // After the product line's last add-on, so they keep the order they were added in.
                    let at = items.findIndex(i => i.id === item.id)
                    while (at + 1 < items.length && items[at + 1].addon_of === item.id) at++
                    onChange([...items.slice(0, at + 1), added, ...items.slice(at + 1)])
                  }}
                />
              )}

              {hasProduct &&
                renderLineAssignment &&
                (() => {
                  const panel = renderLineAssignment(item)
                  if (!panel) return null
                  const summary = lineAssignmentSummary?.(item) ?? null
                  const open = expandedAssignments.has(item.id)
                  return (
                    <div className="rounded-lg border border-border-default bg-surface-secondary/40">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedAssignments(prev => {
                            const next = new Set(prev)
                            if (next.has(item.id)) next.delete(item.id)
                            else next.add(item.id)
                            return next
                          })
                        }
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 max-md:min-h-control text-start"
                      >
                        <span className="min-w-0 text-xs font-medium text-foreground-secondary [overflow-wrap:anywhere]">
                          {summary?.label ?? t('lineItems.assignDefault')}
                        </span>
                        <span className="flex items-center gap-2 shrink-0">
                          {summary && (
                            <span className={badgeCls(summary.complete ? 'green' : 'amber')}>
                              {summary.complete ? t('lineItems.ready') : t('lineItems.needed')}
                            </span>
                          )}
                          <span className={`text-foreground-muted transition-transform ${open ? 'rotate-180' : ''}`}>
                            ⌄
                          </span>
                        </span>
                      </button>
                      {open && <div className="px-3 pb-3">{panel}</div>}
                    </div>
                  )
                })()}
            </div>
          )
        })}
      </div>

      {items.length > 0 && (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => onChange([...items, newLineItem(india)])}
            className="flex-1 flex items-center justify-center gap-1.5 h-control md:h-control-sm rounded-lg border border-dashed border-border-default text-xs font-semibold text-accent-500 hover:bg-surface-secondary hover:border-accent-500 transition-colors"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            {t('lineItems.addItem')}
          </button>
          {canScan && (
            <button
              type="button"
              onClick={() => setCamera({ itemId: null })}
              aria-label={t('lineItems.scanAnother')}
              title={t('lineItems.scanAnother')}
              className="inline-flex h-11 max-md:h-control w-14 shrink-0 items-center justify-center rounded-lg bg-accent-500 text-white hover:bg-accent-600 md:hidden"
            >
              <ScanBarcode className="h-5 w-5" aria-hidden />
            </button>
          )}
        </div>
      )}

      <CameraScanDialog open={!!camera} onClose={() => setCamera(null)} onCode={addFromCamera} title={t('lineItems.cameraTitle')} />

      <div className="flex justify-end border-t border-border-default pt-3 mt-1">
        <div className="text-end space-y-1 min-w-[220px] tabular-nums">
          <div className="flex justify-between gap-8 text-xs text-foreground-secondary">
            <span>{gstEnabled ? t('lineItems.taxableValue') : t('lineItems.subtotal')}</span>
            <span>{money(taxableValue)}</span>
          </div>
          {gstEnabled && !interState && (
            <div className="flex justify-between gap-8 text-xs text-foreground-secondary">
              {/* i18n-ignore */}
              <span>CGST</span>
              <span>{money(cgst)}</span>
            </div>
          )}
          {gstEnabled && !interState && (
            <div className="flex justify-between gap-8 text-xs text-foreground-secondary">
              {/* i18n-ignore */}
              <span>SGST</span>
              <span>{money(sgst)}</span>
            </div>
          )}
          {interState && (
            <div className="flex justify-between gap-8 text-xs text-foreground-secondary">
              {/* i18n-ignore */}
              <span>IGST</span>
              <span>{money(cgst + sgst)}</span>
            </div>
          )}
          {Math.abs(roundOff) >= 0.005 && (
            <div className="flex justify-between gap-8 text-xs text-foreground-secondary">
              <span>{t('lineItems.roundOff')}</span>
              <span>
                {roundOff >= 0 ? '+' : ''}{money(roundOff)}
              </span>
            </div>
          )}
          {extraRows.map(([label, amount]) =>
            amount ? (
              <div key={label} className="flex justify-between gap-8 text-xs text-foreground-secondary">
                <span>{label}</span>
                <span>
                  {amount < 0 && '−'}
                  {money(Math.abs(amount))}
                </span>
              </div>
            ) : null
          )}
          <div className="text-xs">
            <TaxRows tax={storeTax} place="above" />
          </div>
          <div className="flex justify-between gap-8 border-t border-border-default pt-1 mt-1">
            <span className="text-xs text-foreground-secondary font-medium">
              {gstEnabled ? t('lineItems.totalInclGst') : t('lineItems.total')}
            </span>
            <span className="text-xl font-bold text-foreground">{storeTax.pending ? '…' : money(total + storeTax.added)}</span>
          </div>
          <TaxRows tax={storeTax} place="below" />
        </div>
      </div>

      {pickerOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/50">
            <div className="bg-surface-elevated border border-border-default rounded-xl shadow-2xl w-full max-w-4xl max-h-[85vh] flex flex-col">
              <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border-default shrink-0">
                <div className="min-w-0 break-words">
                  <h3 className="text-sm font-semibold text-foreground">{t('lineItems.selectProduct')}</h3>
                  <p className="text-xs text-foreground-muted mt-0.5">
                    {categories.find(c => c.id === new URLSearchParams(pickerQuery).get('category_id'))?.name || t('lineItems.allProducts')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  aria-label={tc('actions.close')}
                  className="shrink-0 p-1.5 text-foreground-secondary hover:text-foreground transition-colors"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              <div className="flex min-h-0 flex-1 flex-col md:flex-row">
                <div className="shrink-0 border-b border-border-default md:w-[300px] md:border-b-0 md:border-e md:flex md:flex-col md:min-h-0">
                  <button
                    type="button"
                    onClick={() => setPickerFiltersOpen(o => !o)}
                    className="flex w-full items-center justify-between px-4 py-2.5 max-md:min-h-control text-xs font-semibold text-foreground-secondary md:hidden"
                  >
                    <span>
                      {pickerFiltersOpen ? t('lineItems.hideFilters') : t('lineItems.showFilters')}
                      {pickerFilterCount > 0 && ` (${pickerFilterCount})`}
                    </span>
                  </button>
                  <div className={`${pickerFiltersOpen ? 'block' : 'hidden'} max-h-[40vh] overflow-y-auto overscroll-contain px-3 pb-3 md:block md:max-h-none md:min-h-0 md:flex-1 md:pt-3`}>
                    <p className="mb-2 hidden text-xs font-semibold uppercase tracking-wide text-foreground-muted md:block">
                      {t('lineItems.filters')}
                    </p>
                    {filterFields === null ? (
                      <p className="py-4 text-center text-xs text-foreground-muted">{t('lineItems.loading')}</p>
                    ) : (
                      <AdvancedFilterPanel
                        fields={filterFields}
                        mode="content"
                        forceExpanded
                        compact
                        valuesEndpoint="/api/admin/filters/products/values"
                        query={pickerQuery}
                        onQueryChange={changePickerQuery}
                      />
                    )}
                  </div>
                </div>

                <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div className="px-4 py-3 border-b border-border-default shrink-0">
                <input
                  type="text"
                  value={pickerSearch}
                  onChange={e => setPickerSearch(e.target.value)}
                  className={inputCls}
                  placeholder={t('lineItems.filterPlaceholder')}
                  autoFocus
                />
              </div>

              <div
                className="overflow-y-auto overscroll-contain min-h-0 flex-1"
                onScroll={e => {
                  const el = e.currentTarget
                  if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) loadMorePicker()
                }}
              >
                {pickerLoading ? (
                  <div className="p-8 text-center text-foreground-muted text-sm">{t('lineItems.loading')}</div>
                ) : pickerProducts.length === 0 ? (
                  <div className="p-8 text-center text-foreground-muted text-sm space-y-2">
                    <p>{t('lineItems.noMatchingProducts')}</p>
                    {pickerFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={() => changePickerQuery('')}
                        className="text-xs font-semibold text-accent-500 hover:text-accent-600"
                      >
                        {t('lineItems.clearFilters')}
                      </button>
                    )}
                  </div>
                ) : (
                  (() => {
                    const groups: { productId: string; name: string; items: Suggestion[] }[] = []
                    for (const p of pickerProducts) {
                      const g = groups.find(g => g.productId === p.product_id)
                      if (g) g.items.push(p)
                      else groups.push({ productId: p.product_id, name: p.name, items: [p] })
                    }
                    return (
                      <table className="w-full text-sm">
                        <thead className="sticky top-0 bg-surface-secondary">
                          <tr>
                            <th className="px-4 py-2 text-start text-xs font-semibold text-foreground-secondary">
                              {t('lineItems.productVariant')}
                            </th>
                            {/* i18n-ignore */}
                            <th className="px-4 py-2 text-start text-xs font-semibold text-foreground-secondary">SKU</th>
                            <th className="px-4 py-2 text-end text-xs font-semibold text-foreground-secondary tabular-nums">
                              {t('lineItems.price')}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {groups.map(g => (
                            <Fragment key={g.productId}>
                              {g.items.length > 1 && (
                                <tr key={`${g.productId}-header`}>
                                  <td
                                    colSpan={3}
                                    className="px-4 pt-2.5 pb-1 text-xs font-semibold text-foreground-muted uppercase tracking-wider bg-surface-secondary"
                                  >
                                    {g.name}
                                  </td>
                                </tr>
                              )}
                              {g.items.map(s => (
                                <tr
                                  key={s.id}
                                  onClick={() => applyPickerProduct(s)}
                                  className="border-t border-border-default hover:bg-surface-secondary cursor-pointer transition-colors"
                                >
                                  <td className="px-4 py-2.5">
                                    {g.items.length > 1 ? (
                                      <span className="text-foreground ps-2">{s.variant_name || s.name}</span>
                                    ) : (
                                      <span className="font-medium text-foreground">{s.name}</span>
                                    )}
                                  </td>
                                  <td className="px-4 py-2.5 font-mono text-xs text-foreground-muted">
                                    <span className="inline-flex items-center gap-1">
                                      {s.sku}
                                      {s.sku && <CopySku sku={s.sku} />}
                                    </span>
                                  </td>
                                  <td className="px-4 py-2.5 text-end tabular-nums text-foreground font-medium">
                                    {s.base_price != null ? `${sign}${s.base_price}` : '—'}
                                  </td>
                                </tr>
                              ))}
                            </Fragment>
                          ))}
                        </tbody>
                      </table>
                    )
                  })()
                )}
                {pickerLoadingMore && (
                  <div className="py-3 text-center text-xs text-foreground-muted">{t('lineItems.loadingMore')}</div>
                )}
              </div>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}

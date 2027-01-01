'use client'

import React, { startTransition, useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { Badge, Banner, Dialog, DraftLockBanner, FormFooter, LockedFieldset, Tabs, stickyAboveFooter } from '@/components/admin/kit'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY, currencySymbol } from '@jeffi/i18n'
import { ap } from '@/lib/shared/admin-path'
import { ChevronUp, Pencil, ScanBarcode, Star, Trash2 } from 'lucide-react'
import { CameraScanDialog } from '@/components/admin/scan/CameraScanner'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { signLabel } from '@/components/admin/kit/format'
import { signedAmount } from '@/components/visitor/prices'
import { parseLabelUrl } from '@/lib/admin/scan-code'
import IconButton from '@/components/ui/IconButton'
import ImageUpload from './ImageUpload'
import ImageGalleryEditor from './ImageGalleryEditor'
import GalleryPicker from './GalleryPicker'
import AdminSelect from './AdminSelect'
import ProductSupplierList, { SupplierRow } from './ProductSupplierList'
import Toggle from '@/components/ui/Toggle'
import MadeByUsSwitch from '@/components/admin/MadeByUsSwitch'
import DatePicker from '@/components/ui/DatePicker'
import AIEnrichButton from './AIEnrichButton'
import { useTranslationsTab } from './translations/RecordTabs'
import GoogleDocsActions from './google-docs/GoogleDocsActions'
import AiMediaButton from './ai/AiMediaButton'
import { AI_SIZE_PRESETS } from '@/lib/ai/media-features'
import UnitsManager from './UnitsManager'
import VariantUnitsLine from './product-form/VariantUnitsLine'
import { sellingUnitPrice, unitsInForce } from '@jeffi/api-contracts/src/selling-units'
import type { LineUnits, ProductUnitRow } from '@/lib/catalog/option-units'
import { useUnitWords } from '@/hooks/useUnitWords'
import {
  deriveSellableItems,
  monthlyEquivalentLabel,
  priceInputs,
  subscriptionPriceError,
  subscriptionPriceHint,
  type SellableItem,
} from '@/lib/subscriptions/sellable'
import {
  MAX_BILLING_CYCLES,
  MAX_CYCLE_AMOUNT_INR,
  cycleLimitsError,
  isSubscriptionInterval,
  normalizeCycleCount,
} from '@/lib/subscriptions/intervals'
import { DIGITAL_UNIT_MESSAGE } from '@/lib/catalog/digital-units'
import DigitalFilesPanel from './DigitalFilesPanel'
import SubVariantEditor, { emptySubVariantDraft, SubVariantDraft } from './SubVariantEditor'
import { generateSerialNumber, generateLotNumber, generateSerialRun } from '@/lib/catalog/selling-unit'
import { applyDiscount } from '@/lib/catalog/pricing'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useToast } from '@/contexts/ToastContext'
import { ALLOWED_GST_RATES, gstMsg, msgText, paiseString, priceMsgs, productScope, publishShippingMsg, samePrices, type ProductMsg } from '@/lib/catalog/product-validation'
import { useEditSession } from '@/hooks/useEditSession'
import type { AutosaveStatus } from '@/hooks/useAutosaveDraft'
import AutosaveStatusPill from '@/components/admin/AutosaveStatusPill'
import { useDraftLock } from '@/hooks/useDraftLock'
import { lockHeaders, type DraftLockState } from '@/lib/client/draft-lock-client'
import MergeDialog from '@/components/admin/drafts/MergeDialog'
import { ProductAddonsEditor, ProductAddonsHiddenInput, useProductAddons } from './product-form/ProductAddonsEditor'
import { AiInsightsPanel, ExtraFieldsGroup, FaqEditor, type FaqRow } from './product-form/ProductExtraSections'
import MediaManager, { type MediaVariant } from './product-form/MediaManager'
import { usePackageTypeOptions } from './product-form/usePackageTypeOptions'
import ChannelsTab from './product-form/ChannelsTab'
import PriceHistoryPanel, { type PricesThen } from './product-form/PriceHistoryPanel'
import type { PriceKind } from '@/lib/catalog/price-versions-shared'
import RibbonPanel from './product-form/RibbonPanel'
import { isAxisKind } from '@/lib/channel-standard/axes'
import type { FormPlace } from '@/lib/channel-standard/types'
import { storePriceMsg } from '@/lib/catalog/store-price-msg'
import { DEFAULT_MEDIA_LIMITS, scopeKey, type MediaLimits, type MediaScope, type StagedMedia } from '@/lib/catalog/product-media-shared'
import type { MergeConflict } from '@/lib/admin/draft-merge'
import { hsnMatchesPrefixes, resolveCategoryDefaults } from '@/lib/catalog/category-fields'
import Ltr from '@/components/ui/Ltr'

interface Category {
  id: string
  name: string
  parent_category_id: string | null
  [key: string]: unknown
}

interface Brand {
  id: string
  name: string
}

interface VariantRow {
  id?: string
  sku?: string
  variant_name: string
  price: string
  mrp: string
  mrp_ex_gst: string
  price_ex_gst: string
  discount_pct: string
  priceLockSide?: 'incl' | 'excl' | null
  mrpLockSide?: 'incl' | 'excl' | null
  stock_status: string
  mpn: string
  gtin: string
  asin: string
  isbn: string
  pricing_type: 'unit'
  unit: string
  numeric_value: string
  weight_grams: string
  package_type: string
  length_cm: string
  breadth_cm: string
  height_cm: string
  sub_variant_type: string
  sub_variant_type_on: boolean
  variant_type: string
  use_own_images: boolean
  product_suppliers?: SupplierRow[]
  /** The store makes this option itself. */
  made_by_us?: boolean
  subscription_price?: string
  subscription_prices?: Record<string, string>
  /** Extra delivery days / charge of this option; '' = none. */
  extra_delivery_days?: string
  extra_delivery_charge?: string
  is_active?: boolean
  _isDeleted?: boolean
}

// Convert a raw product_suppliers row (from getProduct / DB) into a form SupplierRow.
function toSupplierRow(s: any, storeCurrency: string): SupplierRow {
  return {
    supplier_id: s.supplier_id || '',
    unit_cost: paiseString(s.unit_cost, storeCurrency),
    gst_inclusive: !!s.gst_inclusive,
    list_price: s.list_price != null && s.list_price !== '' ? String(Number(s.list_price)) : '',
    discount_pct: s.discount_pct != null && s.discount_pct !== '' ? String(Number(s.discount_pct)) : '',
    is_preferred: !!s.is_preferred,
    moq: s.moq != null ? String(s.moq) : '',
    lead_time_days: s.lead_time_days != null ? String(s.lead_time_days) : '',
    notes: s.notes || '',
    currency: s.currency || storeCurrency,
  }
}

const AI_PHOTO_SUFFIX = 'Premium e-commerce product photo on a seamless white studio background with a soft natural shadow.'
const AI_SPEC_KEY = /material|size|dimension|colou?r|finish|weight/i

// Default prompt for product / variant AI images; empty parts are skipped, capped at 400 chars.
function buildProductImagePrompt(p: {
  name?: string
  brand?: string
  category?: string
  specs?: { key: string; value: string }[]
  variant?: { label?: string; value?: string }
  sub?: { label?: string; value?: string }
  weightGrams?: string
  dims?: [string, string, string]
  availableIn?: string[]
}): string {
  const t = (v?: string) => (v || '').trim()
  const head = [t(p.name) || 'The product', t(p.brand) && `by ${t(p.brand)}`].filter(Boolean).join(' ')
  const parts: string[] = [t(p.category) ? `${head}, ${t(p.category)}.` : `${head}.`]
  const pair = (x?: { label?: string; value?: string }) =>
    t(x?.value) ? `${t(x?.label) ? `${t(x?.label)}: ` : ''}${t(x?.value)}.` : ''
  parts.push(pair(p.variant), pair(p.sub))
  const specs = (p.specs || [])
    .filter(s => t(s.key) && t(s.value) && AI_SPEC_KEY.test(s.key))
    .slice(0, 3)
    .map(s => `${t(s.key)}: ${t(s.value)}`)
  if (t(p.weightGrams) && Number(p.weightGrams) > 0) specs.push(`Weight: ${t(p.weightGrams)} g`)
  if (p.dims && p.dims.every(d => Number(d) > 0)) specs.push(`Size: ${p.dims.map(t).join(' x ')} cm`)
  if (specs.length) parts.push(`${specs.join('; ')}.`)
  const avail = (p.availableIn || []).map(t).filter(Boolean)
  if (avail.length > 1) parts.push(`Available in: ${avail.slice(0, 6).join(', ')}.`)
  let body = parts.filter(Boolean).join(' ')
  const max = 400 - AI_PHOTO_SUFFIX.length - 1
  if (body.length > max) body = `${body.slice(0, max - 1).trimEnd()}…`
  return `${body} ${AI_PHOTO_SUFFIX}`
}

function absImageUrl(url?: string): string | undefined {
  if (!url) return undefined
  if (url.startsWith('http')) return url
  if (url.startsWith('/') && typeof window !== 'undefined') return `${window.location.origin}${url}`
  return undefined
}

interface VariantGroup {
  pricing_type: 'unit'
  unit: string
  variant_type: string
}

// Bootstrap ("Assign Existing Stock") per-grain types. A grain is one
// variant / sub-variant (or the bare product) that already holds stock.
type BsGrain = {
  variant_id: string | null
  sub_variant_id: string | null
  label: string
  qty: number
  qty_step?: number
}
type BsEntry = {
  expiry: string
  mfg: string
  lot: string
  location: string
  serials: string[]
  selected: boolean
  assignQty: number
}

interface ProductFormProps {
  categories: Category[]
  brands: Brand[]
  action: (
    formData: FormData
  ) => Promise<{ error?: string; details?: string[]; ok?: true; redirectTo?: string; conflicts?: MergeConflict[] } | void>
  product?: any
  productId?: string
  /** The draft being edited: its id keys the lock, the editor session and every draft endpoint. */
  draftId?: string | null
  backUrl?: string
  perishableBatchTotal?: number
  serializedStockTotal?: number
  isDraft?: boolean
  // On-hand stock grains computed server-side from the LIVE product. Preferred over
  // deriving from `product` because the draft merge replaces product_variants with a
  // snapshot that lacks inventory_quantity. Absent on the add/new form.
  liveStockGrains?: BsGrain[]
  // Bootstrap capture (per-grain lot/expiry/serials) persisted in the draft, so a
  // half-filled "assign existing stock" capture survives a draft save / reload.
  initialBsEntries?: Record<string, BsEntry> | null
  // Plan gates — passed from the server page so the form hides plan-locked sections.
  // Basic plan: no inventory module (hide perishable/serialized/inventory_sync flags).
  // Basic plan: no returns module (hide return/replacement policy fields).
  hasInventory?: boolean // default true (Growth+)
  hasReturns?: boolean // default true (Growth+)
  // Site Controls master switches (effective = master && the product's own flag).
  subscriptionsEnabled?: boolean // default true
  digitalProductsEnabled?: boolean // default true
  /** False while the store takes no online payment: shoppers can't order a digital product then. */
  onlinePaymentReady?: boolean
  /** Draft lock state from the server (initialDraftLock), so a non-holder renders read-only. */
  initialLock?: DraftLockState | null
  /** FAQs to edit: the draft's staged list, else the live rows. */
  initialFaqs?: FaqRow[]
  /** Media to edit (every scope): the draft's staged set, else live product_media. */
  initialMedia?: StagedMedia | null
  mediaLimits?: MediaLimits
}

const UNIT_UNITS = ['pcs', 'pair', 'set', 'box', 'pack', 'roll', 'sheet']

// Razorpay-backable billing intervals (no 'daily' — Razorpay needs period>=weekly).
const SUBSCRIPTION_INTERVALS = ['weekly', 'monthly', 'quarterly', 'yearly']
// Message key (productForm.packageTypes) of each package type.
const PACKAGE_TYPE_KEYS: Record<string, string> = {
  flat_poly_auto: 'flatPolyAuto',
  flat_poly_s: 'flatPolyS',
  flat_poly_m: 'flatPolyM',
  flat_poly_l: 'flatPolyL',
  flat_poly_xl: 'flatPolyXl',
  drill_bit_tube: 'drillBitTube',
  drill_bit_set_case: 'drillBitSetCase',
  corrugated_box: 'corrugatedBox',
  long_tube: 'longTube',
}

function getUnitOptions(_pricing_type: string) {
  return UNIT_UNITS
}

// SKU generation
const BRAND_PREFIX_MAP: Record<string, string> = {
  unbrako: 'UNB',
  taparia: 'TAP',
  tvs: 'TVS',
  totem: 'TTM',
  gmf: 'GMF',
  'jk fenner': 'JKF',
  nesco: 'NES',
  havells: 'HVL',
  koleshwari: 'KRE',
  kundan: 'KUN',
  welfast: 'WEL',
  belsona: 'BLS',
}

// Matches size/spec tokens: M8, M10x50, DIN985, ISO4032, A16-A50, Grade 8.8, 10.9, BSW3/8
const SKU_SIZE_RE =
  /\b(M\d+(?:x\d+)?(?:\.\d+)?|DIN\s*\d+[A-Z]?|ISO\s*\d+[A-Z]?|[A-Z]{1,2}\d{2,}(?:-\d+[A-Z]*)?|Grade\s*\d+(?:\.\d+)?[A-Z]?|(?:10|12)\.\d+S?|BSW\s*\d+(?:\/\d+)?|UNC|BSP)\b/gi

const BRAND_STOP = new Set([
  'UNBRAKO',
  'TAPARIA',
  'TVS',
  'TOTEM',
  'GMF',
  'FENNER',
  'NESCO',
  'HAVELLS',
  'KOLESHWARI',
  'KUNDAN',
  'WELFAST',
  'BELSONA',
  'FASTENERS',
  'LIMITED',
  'LTD',
  'PVT',
  'INDIA',
])
const SKU_STOP = new Set([
  'THE',
  'AND',
  'FOR',
  'WITH',
  'OF',
  'IN',
  'A',
  'AN',
  'BY',
  'SERIES',
  'TEST',
  'METRIC',
  'INCH',
  'GRADE',
  'TYPE',
  'STANDARD',
  'CLASS',
  'QUALITY',
  'ALLOY',
  'CLASSICAL',
  'HEXAGONAL',
])

function getBrandPrefix(brandName: string): string {
  const lower = brandName.toLowerCase().trim()
  for (const [key, val] of Object.entries(BRAND_PREFIX_MAP)) {
    if (lower.includes(key)) return val
  }
  return brandName
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4)
}

function generateSku(name: string, brandName: string): string {
  let s = name.toUpperCase()
  // Strip brand words from name
  for (const bw of brandName
    .toUpperCase()
    .split(/\s+/)
    .filter(w => w.length > 1))
    s = s.replace(new RegExp(`(^|\\s)${bw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`, 'g'), ' ')

  // Extract size/spec tokens
  const sizes = [...new Set([...s.matchAll(SKU_SIZE_RE)].map(m => m[0].replace(/\s+/g, '').toUpperCase()))].slice(0, 2)

  // Strip sizes, then extract product-type words
  let rem = s
  for (const sz of sizes) rem = rem.replace(sz, ' ')
  const typeTokens = rem
    .replace(SKU_SIZE_RE, ' ')
    .split(/[\s/,.()\[\]\-–—]+/)
    .map(t => t.replace(/[^A-Z0-9]/g, ''))
    .filter(t => t.length >= 2 && !SKU_STOP.has(t) && !BRAND_STOP.has(t))
    .slice(0, 3)

  // Without a brand there is no prefix, so the SKU does not begin with a dash.
  const parts = [getBrandPrefix(brandName), ...(typeTokens.length ? [typeTokens.join('-')] : []), ...sizes].filter(Boolean)
  if (parts.length <= 1) return parts[0] || ''
  return parts.join('-').replace(/--+/g, '-').replace(/-+$/, '').toUpperCase()
}

function defaultUnit(_pricing_type: string): string {
  return 'pcs'
}

function emptyVariant(pricing_type: 'unit', unit: string): VariantRow {
  return {
    id: `temp-${Math.random().toString(36).slice(2, 11)}`,
    variant_name: '',
    price: '',
    mrp: '',
    mrp_ex_gst: '',
    price_ex_gst: '',
    discount_pct: '',
    stock_status: 'In Stock',
    mpn: '',
    gtin: '',
    asin: '',
    isbn: '',
    pricing_type,
    unit,
    numeric_value: '',
    weight_grams: '',
    package_type: '',
    length_cm: '',
    breadth_cm: '',
    height_cm: '',
    sub_variant_type: '',
    sub_variant_type_on: false,
    variant_type: '',
    use_own_images: false,
    product_suppliers: [],
    made_by_us: false,
    subscription_price: '',
    subscription_prices: {},
    is_active: true,
  }
}

function lockedInputCls(baseCls: string, isLocked: boolean): string {
  return isLocked ? `${baseCls} bg-surface-secondary text-foreground-muted cursor-not-allowed` : baseCls
}

const STORED_DIMS_TYPES = ['drill_bit_tube', 'drill_bit_set_case', 'corrugated_box', 'long_tube']

function exToIncl(exVal: string, rate: number): string {
  if (!exVal) return ''
  const n = parseFloat(exVal)
  if (isNaN(n) || n < 0) return ''
  if (rate <= 0) return exVal
  return (Math.round(n * (1 + rate / 100) * 100) / 100).toFixed(2)
}

function inclToEx(inclVal: string, rate: number): string {
  if (!inclVal) return ''
  const n = parseFloat(inclVal)
  if (isNaN(n) || n < 0) return ''
  if (rate <= 0) return inclVal
  return String(Math.round((n / (1 + rate / 100)) * 100) / 100)
}

/** A row's prices at a new GST rate: those before GST stay as typed, those with GST follow. */
function atGstRate<T extends { mrp?: any; price?: any; mrp_ex_gst?: any; price_ex_gst?: any }>(row: T, rate: number): T {
  const incl = (ex: unknown, now: unknown) => exToIncl(ex == null ? '' : String(ex), rate) || now
  return { ...row, mrp: incl(row.mrp_ex_gst, row.mrp), price: incl(row.price_ex_gst, row.price) }
}

type DetailsTab = 'overview' | 'specs' | 'commercial' | 'compliance' | 'shipping' | 'digital' | 'faqs' | 'internal'

const DETAILS_TABS: DetailsTab[] = [
  'overview',
  'specs',
  'commercial',
  'compliance',
  'shipping',
  'digital',
  'faqs',
  'internal',
]

type PfTab = 'basics' | 'pricing' | 'media' | 'details' | 'channels' | 'seo' | 'variants' | 'subvariants' | 'units' | 'services' | 'warranty'

const PF_TABS: PfTab[] = ['basics', 'pricing', 'media', 'details', 'channels', 'seo', 'variants', 'subvariants', 'units', 'services', 'warranty']

/** Tab holding the field a validation message is about (client and server messages share prefixes). */
function errorTab(msg: string, hasVariants: boolean): PfTab | null {
  const m = msg.trim()
  if (/^images?\b/i.test(m)) return 'media'
  if (/^(subscription|assign existing stock)\b|cycle/i.test(m)) return 'details'
  if (/^shipping\b|weight|package|dimension/i.test(m)) return hasVariants ? 'variants' : 'pricing'
  if (/sub-?variant/i.test(m)) return 'subvariants'
  if (/variant/i.test(m)) return 'variants'
  if (/^(pricing|gst)\b/i.test(m)) return 'pricing'
  if (/^(product name|category)\b|\bsku\b/i.test(m)) return 'basics'
  if (/\b(seo|slug|meta)\b/i.test(m)) return 'seo'
  return null
}

function sumSubVariantStock(svs: any[] | undefined): number {
  if (!svs || svs.length === 0) return 0
  return svs.filter(sv => sv.stock_status !== 'Out of Stock').length
}

function UnlockBtn({ onClick, title = 'Unlock to edit this side' }: { onClick: () => void; title?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      className="absolute end-1 top-1/2 -translate-y-1/2 p-0.5 text-foreground-muted hover:text-accent-600 transition-colors"
      tabIndex={-1}
    >
      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
        />
      </svg>
    </button>
  )
}

export default function ProductForm({
  categories,
  brands,
  action,
  product,
  productId,
  draftId = null,
  backUrl,
  perishableBatchTotal = 0,
  serializedStockTotal = 0,
  isDraft = false,
  liveStockGrains,
  initialBsEntries = null,
  hasInventory = true,
  hasReturns = true,
  subscriptionsEnabled = true,
  digitalProductsEnabled = true,
  onlinePaymentReady = true,
  initialLock,
  initialFaqs = [],
  initialMedia = null,
  mediaLimits = DEFAULT_MEDIA_LIMITS,
}: ProductFormProps) {
  const searchParams = useSearchParams()
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const locale = useLocale()
  const fmt = useStoreFormatters()
  const unitWords = useUnitWords()
  // Outside India a product has one price and one list price: no GST rate, HSN or ex-GST fields (price_as_entered()).
  const isIndia = useStoreIsIndia()
  const storeCurrency = useStoreConfig().region?.currency || DEFAULT_CURRENCY
  const tk = useTranslations('admin.kit')
  const packageTypeLabel = useCallback(
    (v: string) =>
      // i18n-keys: admin.commerce.productForm.packageTypes.*
      PACKAGE_TYPE_KEYS[v] ? t(`productForm.packageTypes.${PACKAGE_TYPE_KEYS[v]}`) : v,
    [t]
  )
  // Stock values are stored in English; only what is shown is translated.
  const stockText = (v: string) =>
    v === 'In Stock'
      ? t('productForm.stock.inStock')
      : v === 'Low Stock'
        ? t('productForm.stock.lowStock')
        : v === 'Out of Stock'
          ? t('productForm.stock.outOfStock')
          : v
  const stockOptions = ['In Stock', 'Low Stock', 'Out of Stock'].map(value => ({ value, label: stockText(value) }))
  // i18n-keys: admin.commerce.productForm.intervals.*
  const intervalOptions = SUBSCRIPTION_INTERVALS.map(value => ({ value, label: t(`productForm.intervals.${value}`) }))
  // Translated messages carry their tab: errorTab's patterns only read the English ones (lib and server).
  const tabHints = useRef(new Map<string, { tab: PfTab; digital: boolean }>())
  function hinted(msg: string, tab: PfTab, digital = false): string {
    tabHints.current.set(msg, { tab, digital })
    return msg
  }
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [errorDetails, setErrorDetails] = useState<string[]>([])
  const [mergeConflicts, setMergeConflicts] = useState<MergeConflict[] | null>(null)
  const topErrorRef = useRef<HTMLDivElement | null>(null)
  const router = useRouter()
  const { showToast } = useToast()
  // Unsaved-changes guard: set on edit, cleared by a successful save / autosave.
  const dirtyRef = useRef(false)
  const savedRef = useRef(false)
  const [autosaveError, setAutosaveError] = useState<string | null>(null)
  const autosaveToastShownRef = useRef(false)

  // Every save-blocking failure: banner (scrolled into view, with the field list) + toast.
  function reportError(msg: string, details: string[] = []) {
    setError(msg)
    setErrorDetails(details.length > 1 ? details : [])
    showToast(msg, 'error')
    setTimeout(() => topErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0)
  }

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current || savedRef.current) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])
  const [productName, setProductName] = useState<string>(product?.name || '')
  const [description, setDescription] = useState<string>(product?.description || '')
  const [brandId, setBrandId] = useState<string>(product?.brand_id || '')
  const [categoryId, setCategoryId] = useState<string>(product?.category_id || '')
  const [sku, setSku] = useState<string>(product?.sku || '')
  const [skuManuallyEdited, setSkuManuallyEdited] = useState<boolean>(!!product?.sku)
  const [imageFiles, setImageFiles] = useState<File[]>([])
  const [existingImagesToKeep, setExistingImagesToKeep] = useState<any[]>([])
  const [galleryImageIds, setGalleryImageIds] = useState<{ id: string; isPrimary: boolean }[]>([])
  const [imageOrder, setImageOrder] = useState<string[]>([])
  const [tempProductId] = useState<string>(productId || crypto.randomUUID())
  const useDraftImages = isDraft && !!productId
  // Edit drafts manage every kind of media (all scopes) in the Media tab; the create form keeps ImageUpload.
  const useMediaTab = useDraftImages && !!initialMedia
  const [mediaScope, setMediaScope] = useState<MediaScope>({})
  const [mediaCounts, setMediaCounts] = useState<Record<string, number>>(() => {
    const c: Record<string, number> = {}
    for (const m of initialMedia?.items ?? []) {
      const k = scopeKey({ variantId: m.variant_id, subVariantId: m.sub_variant_id })
      c[k] = (c[k] ?? 0) + 1
    }
    return c
  })
  const [productImages, setProductImages] = useState<any[]>(() =>
    Array.isArray(product?.product_images) ? product!.product_images : []
  )
  const [productImageUploading, setProductImageUploading] = useState(false)
  const [productImagePendingAdds, setProductImagePendingAdds] = useState(0)
  const [productImageDeleting, setProductImageDeleting] = useState<Record<string, boolean>>({})
  const [productImageError, setProductImageError] = useState<string | null>(null)
  const [productGalleryOpen, setProductGalleryOpen] = useState(false)
  const [hasVariants, setHasVariants] = useState(product?.has_variants ?? false)
  const [variantPopupId, setVariantPopupId] = useState<string | null>(null)
  const pendingPopupVariantIdRef = useRef<string | null>(null)
  // What each variant and sub-variant sells in, reported by its units part.
  const [lineUnits, setLineUnits] = useState<Record<string, LineUnits>>({})
  const [unitsOpenId, setUnitsOpenId] = useState<string | null>(null)
  const [variantImagesMap, setVariantImagesMap] = useState<Record<string, any[]>>(() => {
    const init: Record<string, any[]> = {}
    if (product?.product_variants) {
      for (const v of product.product_variants) {
        if (v.id && Array.isArray(v.variant_images) && v.variant_images.length > 0) {
          init[v.id] = v.variant_images
        }
      }
    }
    return init
  })
  const [variantImageUploading, setVariantImageUploading] = useState<Record<string, boolean>>({})
  const [variantImageError, setVariantImageError] = useState<string | null>(null)
  const [variantImagePendingAdds, setVariantImagePendingAdds] = useState<Record<string, number>>({})
  const [variantImageDeleting, setVariantImageDeleting] = useState<Record<string, boolean>>({})
  const [variantGalleryOpen, setVariantGalleryOpen] = useState(false)
  const [subVariantsMap, setSubVariantsMap] = useState<Record<string, any[]>>(() => {
    const init: Record<string, any[]> = {}
    // Sub-variant-leaf supplier rows (sub_variant_id set) come flat on
    // product.product_suppliers — distribute to each sub-variant object here.
    const allSuppliers: any[] = Array.isArray(product?.product_suppliers) ? product.product_suppliers : []
    if (product?.product_variants) {
      for (const v of product.product_variants) {
        if (v.id && Array.isArray(v.sub_variants) && v.sub_variants.length > 0) {
          init[v.id] = v.sub_variants.map((sv: any) => ({
            ...sv,
            // Published rows match by sub_variant_id; draft rows (no id/sku on
            // sub-variants) match by variant_sku + sub_variant_name.
            product_suppliers: allSuppliers
              .filter(
                (s: any) =>
                  s.sub_variant_id === sv.id ||
                  (s.sub_variant_name &&
                    s.sub_variant_name === sv.sub_variant_name &&
                    (!s.variant_sku || s.variant_sku === v.sku))
              )
              .map((s: any) => toSupplierRow(s, storeCurrency)),
          }))
        }
      }
    }
    return init
  })
  const [subVariantDrafts, setSubVariantDrafts] = useState<Record<string, SubVariantDraft>>({})
  const [subVariantEditId, setSubVariantEditId] = useState<string | null>(null)
  const [subVariantEditDraft, setSubVariantEditDraft] = useState<SubVariantDraft | null>(null)
  const [expandedSvUnits, setExpandedSvUnits] = useState<Set<string>>(new Set())
  const [productPackageType, setProductPackageType] = useState<string>(product?.package_type || 'flat_poly_auto')
  // The packing station's package catalogue.
  const packageTypeOptions = usePackageTypeOptions(packageTypeLabel, [productPackageType])
  const [weightGrams, setWeightGrams] = useState<string>(
    product?.weight_grams != null ? String(product.weight_grams) : ''
  )
  // Outside India the rate stays 0 whatever the product, a category default or an old draft says, so the form's own
  // sums keep the price as typed.
  const initialRate = !isIndia ? 0 : product?.gst_percentage != null ? parseFloat(product.gst_percentage) : 18
  const [gstRate, setGstRate] = useState<number>(initialRate)
  // Set once the rate changed here: sub-variants are saved apart, so their prices then go along with the product.
  const newGstRateRef = useRef<number | null>(null)
  useEffect(() => {
    if (!isIndia) setGstRate(0)
  }, [isIndia])

  const [basePrice, setBasePrice] = useState(() => {
    // Outside India the ex side is the typed price; the other may still hold GST added before.
    if (!isIndia && product?.price_ex_gst != null) return paiseString(product.price_ex_gst, storeCurrency)
    if (product?.base_price != null) return paiseString(product.base_price, storeCurrency)
    if (product?.price_ex_gst != null) {
      const r = initialRate
      return String(Math.round(Number(product.price_ex_gst) * (1 + r / 100) * 100) / 100)
    }
    return ''
  })
  const [costPrice, setCostPrice] = useState(paiseString(product?.cost_price, storeCurrency))
  const [madeByUs, setMadeByUs] = useState<boolean>(!!product?.made_by_us)
  const [suppliers, setSuppliers] = useState<{ id: string; name: string }[]>([])
  const [productSuppliers, setProductSuppliers] = useState<SupplierRow[]>(
    Array.isArray(product?.product_suppliers)
      ? product.product_suppliers
          .filter((s: any) => !s.variant_id && !s.sub_variant_id && !s.variant_sku && !s.sub_variant_sku)
          .map((s: any) => toSupplierRow(s, storeCurrency))
      : []
  )
  useEffect(() => {
    if (!hasInventory) return
    fetch('/api/admin/suppliers/list', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : []))
      .then(setSuppliers)
      .catch(() => {})
  }, [hasInventory])
  const [extraDeliveryDays, setExtraDeliveryDays] = useState(
    product?.extra_delivery_days != null ? String(product.extra_delivery_days) : '0'
  )
  // Identification & Compliance
  const [barcode, setBarcode] = useState(product?.barcode || '')
  const [isbn, setIsbn] = useState(product?.isbn || '')
  const [asin, setAsin] = useState(product?.asin || '')
  const [brandPartNumber, setBrandPartNumber] = useState(product?.brand_part_number || '')
  const [countryOfOrigin, setCountryOfOrigin] = useState(product?.country_of_origin || '')
  const [shelfLifeDays, setShelfLifeDays] = useState(
    product?.shelf_life_days != null ? String(product.shelf_life_days) : ''
  )
  // Technical Specs
  const [grade, setGrade] = useState(product?.grade || '')
  const [specifications, setSpecifications] = useState<{ key: string; value: string }[]>(
    product?.specifications
      ? Object.entries(product.specifications as Record<string, string>).map(([key, value]) => ({ key, value }))
      : []
  )
  // Physical Attributes
  const [color, setColor] = useState(product?.color || '')
  const [colorHex, setColorHex] = useState(product?.color_hex || '#000000')
  // The picker needs a value; that default is only saved once the admin picks a colour.
  const colorHexTouched = useRef(false)
  const colorHexOut = () => (product?.color_hex || colorHexTouched.current ? colorHex : '')
  const [volumeMl, setVolumeMl] = useState(product?.volume_ml != null ? String(product.volume_ml) : '')
  const [netWeightGrams, setNetWeightGrams] = useState(
    product?.net_weight_grams != null ? String(product.net_weight_grams) : ''
  )
  const [fragile, setFragile] = useState(product?.fragile ?? false)
  const [hazardous, setHazardous] = useState(product?.hazardous ?? false)
  const [flammable, setFlammable] = useState(product?.flammable ?? false)
  const [perishable, setPerishable] = useState(product?.perishable ?? false)
  const [confirmUnperishable, setConfirmUnperishable] = useState(false)
  const [serialized, setSerialized] = useState(product?.serialized ?? false)
  const [confirmUnSerialized, setConfirmUnSerialized] = useState(false)
  // Bootstrap inline section state — per-grain (variant / sub-variant) assignment.
  const [bootstrapError, setBootstrapError] = useState<string | null>(null)
  // Grain key = `${variant_id||''}:${sub_variant_id||''}`. Each entry holds the
  // batch/serial capture for that one grain of existing stock.
  const [bsEntries, setBsEntries] = useState<Record<string, BsEntry>>(initialBsEntries ?? {})
  const [bsShelfLocations, setBsShelfLocations] = useState<{ id: string; display_code: string }[]>([])
  // Serial entry: refs to every bootstrap serial input, keyed "grainKey#slotIdx",
  // so an Enter (from the scanner or manual) can advance focus to the next field.
  const bsSerialRefs = useRef<Record<string, HTMLInputElement | null>>({})
  const isMobile = useIsMobile()
  // The grain whose serials the camera is filling.
  const [serialCamera, setSerialCamera] = useState<string | null>(null)
  // Certifications & Standards
  const [certifications, setCertifications] = useState(
    Array.isArray(product?.certifications) ? product.certifications.join(', ') : ''
  )
  const [complianceStandard, setComplianceStandard] = useState(product?.compliance_standard || '')
  const [safetyRating, setSafetyRating] = useState(product?.safety_rating || '')
  const [warrantyMonths, setWarrantyMonths] = useState(
    product?.warranty_months != null ? String(product.warranty_months) : ''
  )
  const [warrantyType, setWarrantyType] = useState(product?.warranty_type || '')
  // Condition & Lifecycle
  const [condition, setCondition] = useState(product?.condition || 'new')
  const [isCodAllowed, setIsCodAllowed] = useState(product?.is_cod_allowed ?? false)
  const [launchDate, setLaunchDate] = useState(
    product?.launch_date ? new Date(product.launch_date).toISOString().slice(0, 10) : ''
  )
  const [discontinueDate, setDiscontinueDate] = useState(
    product?.discontinue_date ? new Date(product.discontinue_date).toISOString().slice(0, 10) : ''
  )
  const [sortOrderVal, setSortOrderVal] = useState(product?.sort_order != null ? String(product.sort_order) : '0')
  // Shipping & Logistics
  const [handlingDays, setHandlingDays] = useState(product?.handling_days != null ? String(product.handling_days) : '2')
  const [shippingClass, setShippingClass] = useState(product?.shipping_class || 'standard')
  const [isOversized, setIsOversized] = useState(product?.is_oversized ?? false)
  // Digital / Content
  const [isDigital, setIsDigital] = useState(product?.is_digital ?? false)
  const [licenseType, setLicenseType] = useState(product?.license_type || '')
  const [fileFormat, setFileFormat] = useState(product?.file_format || '')
  const [platformCompatibility, setPlatformCompatibility] = useState(
    Array.isArray(product?.platform_compatibility) ? product.platform_compatibility.join(', ') : ''
  )
  // Subscriptions
  const [isSubscription, setIsSubscription] = useState(product?.is_subscription ?? false)
  const [subscriptionIntervals, setSubscriptionIntervals] = useState<string[]>(
    Array.isArray(product?.subscription_intervals) && product.subscription_intervals.length
      ? product.subscription_intervals
      : product?.subscription_interval
        ? [product.subscription_interval]
        : []
  )
  const confirm = useConfirm()
  async function handleDigitalToggle(next: boolean) {
    if (next && productId && !product?.is_digital) {
      const ok = await confirm({
        title: t('productForm.confirm.digitalTitle'),
        message: t('productForm.confirm.digitalMessage'),
        confirmLabel: t('productForm.confirm.digitalConfirm'),
        cancelLabel: tc('actions.cancel'),
        variant: 'danger',
      })
      if (!ok) return
    }
    if (next) {
      setPerishable(false)
      setSerialized(false)
      setInventorySync(false)
    }
    setIsDigital(next)
  }
  const [subscriptionPrice, setSubscriptionPrice] = useState(paiseString(product?.subscription_price, storeCurrency))
  const [subscriptionPrices, setSubscriptionPrices] = useState<Record<string, string>>(() =>
    priceInputs(product?.subscription_prices)
  )
  const [totalCycles, setTotalCycles] = useState(
    product?.subscription_total_cycles != null ? String(product.subscription_total_cycles) : ''
  )
  const [minCycles, setMinCycles] = useState(
    product?.subscription_min_cycles != null ? String(product.subscription_min_cycles) : ''
  )
  const cyclesError = cycleLimitsError(normalizeCycleCount(totalCycles), normalizeCycleCount(minCycles))
  // A digital product is single-SKU with no variants (and no shipping).
  useEffect(() => {
    if (isDigital && hasVariants) setHasVariants(false)
  }, [isDigital, hasVariants])
  // Bundling
  const [isBundle, setIsBundle] = useState(product?.is_bundle ?? false)
  // SEO
  // Form tabs: panels stay mounted (hidden when inactive) so every field still posts and autosaves.
  const [tab, setTab] = useState<PfTab>(() => {
    const q = searchParams.get('tab') as PfTab | null
    if (q && PF_TABS.includes(q)) return q
    return searchParams.get('popup') ? 'variants' : 'basics'
  })
  const [detailsTab, setDetailsTab] = useState<DetailsTab>('overview')
  const [svVariantId, setSvVariantId] = useState<string | null>(null)
  // Variant details (images, sub-variants, units) load once the Variants or Sub-variants tab is opened.
  const [variantsOpened, setVariantsOpened] = useState(false)
  const variantDetailLoadedRef = useRef<Set<string>>(new Set())
  const [metaTitle, setMetaTitle] = useState(product?.meta_title || '')
  const [metaDescription, setMetaDescription] = useState(product?.meta_description || '')
  const [isSearchable, setIsSearchable] = useState(product?.is_searchable ?? true)
  // Inventory sync: when ON, stock_status is auto-derived from inventory_quantity
  // (product/variant/sub-variant), with low_stock_threshold defining the Low Stock band.
  const [inventorySync, setInventorySync] = useState(product?.inventory_sync ?? false)
  const [lowStockThreshold, setLowStockThreshold] = useState(
    product?.low_stock_threshold != null ? String(product.low_stock_threshold) : ''
  )
  // Tax & Finance
  const [taxClass, setTaxClass] = useState(product?.tax_class || 'standard')
  const [inclusiveTax, setInclusiveTax] = useState(product?.inclusive_tax ?? false)
  // Category defaults (category-fields.ts): a new product starts with them; HSN is checked against the prefixes.
  const hsnRef = useRef<HTMLInputElement>(null)
  const [hsnValue, setHsnValue] = useState<string>(product?.hsn_code || '')
  const categoryDefaults = useMemo(() => resolveCategoryDefaults(categories, categoryId), [categories, categoryId])
  const [prefilledFrom, setPrefilledFrom] = useState<string[]>([])
  useEffect(() => {
    if (product || !categoryId) return
    const d = categoryDefaults
    const filled: string[] = []
    if (isIndia && d.default_hsn_code && hsnRef.current && !hsnRef.current.value.trim()) {
      hsnRef.current.value = d.default_hsn_code
      setHsnValue(d.default_hsn_code)
      filled.push(`HSN ${d.default_hsn_code}`)
    }
    if (isIndia && d.default_gst_rate != null) {
      changeGstRate(Number(d.default_gst_rate))
      filled.push(`GST ${Number(d.default_gst_rate)}%`)
    }
    if (d.default_tax_class) setTaxClass(d.default_tax_class)
    if (d.default_handling_days != null) {
      setHandlingDays(String(d.default_handling_days))
      filled.push(t('productForm.basics.handlingDaysFilled', { count: Number(d.default_handling_days) }))
    }
    if (d.default_shipping_class) setShippingClass(d.default_shipping_class)
    if (d.default_package_type) setProductPackageType(d.default_package_type)
    if (isIndia && d.cod_allowed != null) setIsCodAllowed(!!d.cod_allowed)
    setPrefilledFrom(filled)
  }, [categoryId]) // eslint-disable-line react-hooks/exhaustive-deps
  // Age / Audience
  const [ageMin, setAgeMin] = useState(product?.age_min != null ? String(product.age_min) : '')
  const [ageMax, setAgeMax] = useState(product?.age_max != null ? String(product.age_max) : '')
  const [targetGender, setTargetGender] = useState(product?.target_gender || '')
  // Channel standard: attributes with no column of their own, and the axis kinds ('' = read from the label).
  const [standardAttrs, setStandardAttrs] = useState<Record<string, string>>(() =>
    product?.standard_attributes && typeof product.standard_attributes === 'object' ? product.standard_attributes : {}
  )
  const [variantAxis, setVariantAxis] = useState<string>(isAxisKind(product?.variant_axis) ? product.variant_axis : '')
  const [subVariantAxis, setSubVariantAxis] = useState<string>(isAxisKind(product?.sub_variant_axis) ? product.sub_variant_axis : '')
  const [channelCheckKey, setChannelCheckKey] = useState(0)
  const [targetAudience, setTargetAudience] = useState(
    Array.isArray(product?.target_audience) ? product.target_audience.join(', ') : ''
  )

  const [mrp, setMrp] = useState(paiseString(!isIndia && product?.mrp_ex_gst != null ? product.mrp_ex_gst : product?.mrp, storeCurrency))
  const [mrpExGst, setMrpExGst] = useState(() => {
    if (product?.mrp_ex_gst != null) return paiseString(product.mrp_ex_gst, storeCurrency)
    if (product?.mrp != null) {
      const r = initialRate
      return r > 0 ? String(Math.round((Number(product.mrp) / (1 + r / 100)) * 100) / 100) : paiseString(product.mrp, storeCurrency)
    }
    return ''
  })
  const [topMrpLockSide, setTopMrpLockSide] = useState<'incl' | 'excl' | null>(
    product?.mrp != null ? 'excl' : product?.mrp_ex_gst != null ? 'incl' : null
  )
  const [salePrice, setSalePrice] = useState(() => {
    if (product?.price_ex_gst != null) return paiseString(product.price_ex_gst, storeCurrency)
    if (product?.base_price != null) {
      const r = initialRate
      return String(Math.round((Number(product.base_price) / (1 + r / 100)) * 100) / 100)
    }
    return ''
  })
  const [topPriceLockSide, setTopPriceLockSide] = useState<'incl' | 'excl' | null>(
    product?.base_price != null ? 'excl' : product?.price_ex_gst != null ? 'incl' : null
  )
  const [discountPct, setDiscountPct] = useState(product?.discount_pct != null ? String(product.discount_pct) : '')

  const draftKey = productId ? `draft_product_${productId}` : 'draft_product_new'
  const [isActive, setIsActive] = useState<boolean>(product?.is_active ?? true)
  const [isFeatured, setIsFeatured] = useState<boolean>(product?.is_featured ?? false)
  const [hasDraft, setHasDraft] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const initialSnapshotRef = useRef<string | null>(null)
  const pendingLocalRef = useRef(false)
  const userEditedRef = useRef(false)
  const [serverSaveStatus, setServerSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error' | 'locked'>('idle')
  // The lock and editor session belong to the draft being edited (a create-draft: the product).
  const lockKey = draftId ?? productId ?? null
  const withDraft = (url: string) => (draftId ? `${url}${url.includes('?') ? '&' : '?'}draft=${draftId}` : url)
  const lock = useDraftLock({ resourceType: 'product', resourceId: lockKey, initial: initialLock })
  const edit = useEditSession({ resourceType: 'product', resourceId: lockKey, lock })
  const readOnlyRef = useRef(lock.readOnly)
  readOnlyRef.current = lock.readOnly

  const [variants, setVariants] = useState<VariantRow[]>(() => {
    if (product?.product_variants && product.product_variants.length > 0) {
      const rate = initialRate
      const deriveExGst = (priceVal: any) =>
        priceVal != null ? String(Math.round((Number(priceVal) / (1 + rate / 100)) * 100) / 100) : ''
      const deriveIncl = (exVal: any) =>
        exVal != null ? String(Math.round(Number(exVal) * (1 + rate / 100) * 100) / 100) : ''
      // All leaf supplier rows come flat on product.product_suppliers, tagged by
      // variant_id / sub_variant_id. Distribute the VARIANT-leaf rows (variant_id
      // set, sub_variant_id null) to each variant here.
      const allSuppliers: any[] = Array.isArray(product?.product_suppliers) ? product.product_suppliers : []
      return product.product_variants.map((v: any) => {
        // Stored prices load as they are. Deriving them here (MRP less the product discount) rewrote
        // every variant on save whenever the stored price was not exactly that product.
        const ownDisc = v.discount_pct != null ? v.discount_pct : product.discount_pct
        const discPct = ownDisc != null ? parseFloat(ownDisc) || 0 : 0
        const mrpEx =
          v.mrp_ex_gst != null
            ? Math.round(parseFloat(v.mrp_ex_gst) * 100) / 100
            : v.mrp != null
              ? Math.round((parseFloat(v.mrp) / (1 + rate / 100)) * 100) / 100
              : null
        let priceEx: string
        let price: string
        if (v.price == null && v.price_ex_gst == null && mrpEx != null && !isNaN(mrpEx) && mrpEx > 0) {
          // Never priced: start from MRP less the discount.
          const derived = Math.round(mrpEx * (1 - discPct / 100) * 100) / 100
          priceEx = String(derived)
          price = String(Math.round(derived * (1 + rate / 100) * 100) / 100)
        } else {
          priceEx = v.price_ex_gst != null ? paiseString(v.price_ex_gst, storeCurrency) : deriveExGst(v.price)
          price = v.price != null ? paiseString(v.price, storeCurrency) : deriveIncl(v.price_ex_gst)
        }
        const mrpInclStr = v.mrp != null ? paiseString(v.mrp, storeCurrency) : mrpEx != null ? deriveIncl(mrpEx) : ''
        const mrpExStr = mrpEx != null ? String(mrpEx) : ''
        return {
          id: v.id,
          sku: v.sku || '',
          variant_name: v.variant_name,
          price: isIndia ? price : priceEx || price,
          mrp: isIndia ? mrpInclStr : mrpExStr || mrpInclStr,
          mrp_ex_gst: mrpExStr,
          price_ex_gst: priceEx,
          discount_pct: ownDisc != null ? String(ownDisc) : '0',
          priceLockSide: null,
          mrpLockSide: null,
          stock_status: v.stock_status || 'In Stock',
          mpn: v.mpn || '',
          gtin: v.gtin || '',
          asin: v.asin || '',
          isbn: v.isbn || '',
          pricing_type: v.pricing_type || 'unit',
          unit: v.unit || '',
          numeric_value: v.numeric_value != null ? String(v.numeric_value) : '',
          weight_grams: v.weight_grams != null ? String(v.weight_grams) : '',
          package_type: v.package_type || '',
          length_cm: v.length_cm != null ? String(v.length_cm) : '',
          breadth_cm: v.breadth_cm != null ? String(v.breadth_cm) : '',
          height_cm: v.height_cm != null ? String(v.height_cm) : '',
          sub_variant_type: v.sub_variant_type || '',
          // The draft's flag wins: a toggled-off variant keeps its sub-variants in the draft.
          sub_variant_type_on:
            typeof v.sub_variant_type_on === 'boolean'
              ? v.sub_variant_type_on
              : Array.isArray(v.sub_variants) && v.sub_variants.length > 0,
          is_active: v.is_active !== false,
          variant_type: v.variant_type || '',
          use_own_images:
            v.use_own_images != null ? !!v.use_own_images : !!(v.variant_images && v.variant_images.length > 0),
          subscription_price: paiseString(v.subscription_price, storeCurrency),
          subscription_prices: priceInputs(v.subscription_prices),
          extra_delivery_days: v.extra_delivery_days != null ? String(v.extra_delivery_days) : '',
          extra_delivery_charge: paiseString(v.extra_delivery_charge, storeCurrency),
          made_by_us: !!v.made_by_us,
          product_suppliers: allSuppliers
            .filter(
              (s: any) =>
                (s.variant_id === v.id || (s.variant_sku && s.variant_sku === v.sku)) &&
                !s.sub_variant_id &&
                !s.sub_variant_sku
            )
            .map((s: any) => toSupplierRow(s, storeCurrency)),
        }
      })
    }
    return []
  })

  const [groups, setGroups] = useState<VariantGroup[]>(() => {
    const seen = new Set<string>()
    const result: VariantGroup[] = []
    const src = product?.product_variants?.length > 0 ? product.product_variants : []
    for (const v of src) {
      const pt = v.pricing_type || 'unit'
      if (!seen.has(pt)) {
        seen.add(pt)
        result.push({
          pricing_type: pt as any,
          unit: v.unit || defaultUnit(pt),
          variant_type: v.variant_type || product?.variant_type || '',
        })
      }
    }
    return result
  })

  const loadedVariantPrices = useRef<Map<string, VariantRow> | null>(null)
  if (!loadedVariantPrices.current) {
    loadedVariantPrices.current = new Map(variants.filter(v => v.id).map(v => [v.id as string, v]))
  }
  // Group labels as loaded: an untouched group leaves its saved variants' own variant_type alone.
  const initialGroupTypes = useRef<Record<string, string> | null>(null)
  if (initialGroupTypes.current === null) {
    initialGroupTypes.current = Object.fromEntries(groups.map(g => [g.pricing_type, g.variant_type || '']))
  }

  const mainCategories = categories.filter(c => !c.parent_category_id)
  const getSubcategories = (parentId: string) => categories.filter(c => c.parent_category_id === parentId)
  const leafCategories = categories.filter(c => !categories.some(other => other.parent_category_id === c.id))


  // Auto-open variant popup from ?popup= query param (set after draft-stay save)
  useEffect(() => {
    const popupId = searchParams.get('popup')
    if (popupId && variants.length > 0) {
      const match = variants.find(v => v.id === popupId)
      if (match) setVariantPopupId(popupId)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Auto-regenerate SKU when name/brand/category change (only if not manually edited)
  useEffect(() => {
    if (skuManuallyEdited) return
    const brandName = brands.find(b => b.id === brandId)?.name || ''
    const categoryName = categories.find(c => c.id === categoryId)?.name || ''
    if (!productName && !brandName && !categoryName) return
    const generated = generateSku(productName, brandName)
    if (generated) setSku(generated)
  }, [productName, brandId, categoryId, skuManuallyEdited, brands, categories])

  useEffect(() => {
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current)
    autosaveTimer.current = setTimeout(() => {
      const form = formRef.current
      if (!form) return
      const formData = new FormData(form)
      const uncontrolled: Record<string, string> = {}
      for (const [k, v] of formData.entries()) {
        if (typeof v === 'string') uncontrolled[k] = v
      }
      const snapshot = {
        uncontrolled,
        hasVariants,
        variants,
        groups,
        basePrice,
        mrp,
        mrpExGst,
        salePrice,
        costPrice,
        madeByUs,
        productSuppliers,
        discountPct,
        topPriceLockSide,
        topMrpLockSide,
        gstRate,
        isActive,
        // "Assign existing stock" bootstrap fields (per-grain lot/expiry/serials)
        // so a half-filled capture survives a draft save / reload.
        perishable,
        serialized,
        bsEntries,
        weightGrams,
      }
      const json = JSON.stringify(snapshot)
      if (initialSnapshotRef.current == null) {
        // First run is the loaded state. A different stored snapshot is a newer local autosave:
        // keep it for Restore instead of overwriting it.
        initialSnapshotRef.current = json
        const stored = localStorage.getItem(draftKey)
        if (stored && stored !== json) {
          pendingLocalRef.current = true
          setHasDraft(true)
          return
        }
        localStorage.removeItem(draftKey)
        setHasDraft(false)
        return
      }
      if (json === initialSnapshotRef.current) return
      // Load-time settling must not replace an unrestored snapshot; the admin's first edit does.
      if (pendingLocalRef.current && !userEditedRef.current) return
      pendingLocalRef.current = false
      dirtyRef.current = true
      savedRef.current = false
      localStorage.setItem(draftKey, json)
      setHasDraft(false)
    }, 1000)
    return () => {
      if (autosaveTimer.current) clearTimeout(autosaveTimer.current)
    }
  }, [
    hasVariants,
    variants,
    groups,
    basePrice,
    mrp,
    mrpExGst,
    salePrice,
    costPrice,
    madeByUs,
    discountPct,
    topPriceLockSide,
    topMrpLockSide,
    gstRate,
    isActive,
    draftKey,
    perishable,
    serialized,
    bsEntries,
    weightGrams,
  ])

  // Server autosave — fires 5s after last change, only in draft mode
  const serverSaveInFlight = useRef(false)
  const serverSavePending = useRef(false)
  // Set once the session is being cancelled or the form has been submitted: no more autosaves.
  const autosaveBlockedRef = useRef(false)
  // Latest serverSaveNow: a queued re-run must read the newest state, not the closure that queued it.
  const serverSaveNowRef = useRef<() => Promise<void>>(async () => {})
  const addonsState = useProductAddons(productId, draftId, () => {
    userEditedRef.current = true
    dirtyRef.current = true
    if (isDraft) void serverSaveNowRef.current()
  })
  const variantsRef = useRef(variants)
  variantsRef.current = variants // always sync — no useEffect delay

  function failAutosave(msg: string) {
    setServerSaveStatus('error')
    setAutosaveError(msg)
    // One toast per failure streak; the inline status keeps showing it.
    if (!autosaveToastShownRef.current) {
      showToast(t('productForm.errors.autosaveFailed', { message: msg }), 'error')
      autosaveToastShownRef.current = true
    }
  }

  async function serverSaveNow() {
    if (!isDraft || !productId || autosaveBlockedRef.current || readOnlyRef.current) return
    const form = formRef.current
    if (!form) return
    if (serverSaveInFlight.current) {
      serverSavePending.current = true
      return
    }
    serverSaveInFlight.current = true
    setServerSaveStatus('saving')
    let saved = false
    const formData = new FormData(form)
    const fields: Record<string, unknown> = {}
    for (const [k, v] of formData.entries()) {
      if (typeof v === 'string') fields[k] = v
    }
    fields.has_variants = hasVariants
    fields.base_price = basePrice
    fields.mrp = mrp
    fields.mrp_ex_gst = mrpExGst
    fields.price_ex_gst = salePrice
    fields.stock_status = hasVariants ? 'In Stock' : (fields.stock_status as string) || 'In Stock'
    // The slug follows the name only when the name changes.
    fields.slug =
      product?.slug && productName === product?.name
        ? product.slug
        : productName
          ? productName
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-|-$/g, '')
          : null
    fields.cost_price = costPrice
    fields.made_by_us = madeByUs
    {
      // Leaf-level multi-supplier: flatten every leaf, tagged by variant_sku /
      // sub_variant_sku (or neither = product leaf).
      const { suppliers: flatSuppliers, preferredProductSupplierId } = buildFlatSuppliers()
      fields.product_suppliers = flatSuppliers
      fields.supplier_id = preferredProductSupplierId || null
    }
    fields.discount_pct = discountPct
    fields.is_active = isActive
    fields.is_featured = isFeatured
    fields.fragile = fragile
    fields.hazardous = hazardous
    fields.flammable = flammable
    fields.perishable = perishable
    fields.serialized = serialized
    fields.is_cod_allowed = isCodAllowed
    fields.is_searchable = isSearchable
    fields.inventory_sync = inventorySync
    fields.low_stock_threshold = lowStockThreshold !== '' ? lowStockThreshold : null
    fields.is_oversized = isOversized
    fields.is_digital = isDigital
    fields.is_subscription = isSubscription
    fields.is_bundle = isBundle
    fields.inclusive_tax = inclusiveTax
    fields.name = productName
    fields.description = description
    fields.brand_id = brandId || null
    fields.category_id = categoryId || null
    fields.sku = sku || null
    fields.gst_percentage = gstRate
    // Variant products ship per variant: the product-level default is not an edit.
    if (!hasVariants) fields.package_type = productPackageType
    fields.certifications = certifications
    fields.compliance_standard = complianceStandard
    fields.safety_rating = safetyRating
    fields.warranty_months = warrantyMonths
    fields.warranty_type = warrantyType
    fields.condition = condition
    fields.launch_date = launchDate || null
    fields.discontinue_date = discontinueDate || null
    fields.sort_order = sortOrderVal
    fields.handling_days = handlingDays
    fields.shipping_class = shippingClass
    fields.license_type = licenseType || null
    fields.file_format = fileFormat || null
    fields.platform_compatibility = platformCompatibility
    fields.subscription_intervals = subscriptionIntervals
    fields.subscription_interval = subscriptionIntervals[0] ?? null
    fields.subscription_price = hasVariants ? null : subscriptionPrice || null
    fields.subscription_prices = hasVariants ? {} : subscriptionPrices
    fields.subscription_total_cycles = normalizeCycleCount(totalCycles)
    fields.subscription_min_cycles = normalizeCycleCount(minCycles)
    fields.meta_title = metaTitle || null
    fields.meta_description = metaDescription || null
    fields.tax_class = taxClass
    fields.age_min = ageMin || null
    fields.age_max = ageMax || null
    fields.target_gender = targetGender || null
    fields.standard_attributes = standardAttrs
    fields.variant_axis = variantAxis || null
    fields.sub_variant_axis = subVariantAxis || null
    fields.target_audience = targetAudience
    fields.barcode = barcode || null
    fields.isbn = isbn || null
    fields.asin = asin || null
    fields.brand_part_number = brandPartNumber || null
    fields.country_of_origin = countryOfOrigin || null
    fields.shelf_life_days = shelfLifeDays || null
    fields.color = color || null
    fields.color_hex = colorHexOut() || null
    fields.volume_ml = volumeMl || null
    fields.net_weight_grams = netWeightGrams || null
    fields.grade = grade || null
    // Technical specs (key/value rows) — stored as a JSON object so it survives
    // AUTOSAVE too (previously only the explicit Save/Publish serialized it, so an
    // autosave-then-reload lost spec edits). Publish reads fields->'specifications'.
    fields.specifications = specifications.reduce(
      (acc: Record<string, string>, { key, value }) => (key.trim() ? { ...acc, [key.trim()]: value } : acc),
      {}
    )
    // Persist the bootstrap "assign existing stock" capture (per-grain lot/expiry/
    // serials) into the draft so it survives reload — localStorage alone is lost on
    // discard or a different browser. Namespaced under _bsEntries so it never
    // collides with a real product column on merge/publish.
    fields._bsEntries = bsEntries
    try {
      const r = await fetch(withDraft(`/api/admin/products/${productId}/draft`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...lockHeaders('product', lockKey) },
        body: JSON.stringify({
          fields,
          imageOrder,
          existingImagesToKeep,
          galleryImageIds,
          subVariantSubscriptionPrices: subVariantSubscriptionPrices(),
          variants: variantsRef.current
            .filter((v: any) => !v._isDeleted)
            .map((v: any) => {
              const clean: any = {}
              for (const [k, val] of Object.entries(v)) {
                clean[k] = typeof val === 'string' && val === 'NaN' ? '' : val
              }
              return clean
            }),
        }),
      })
      if (r.status === 423) {
        // Someone else holds the draft: stop autosaving and go read-only.
        autosaveBlockedRef.current = true
        serverSavePending.current = false
        setServerSaveStatus('locked')
        lock.markLocked(fields)
      } else if (r.ok) {
        saved = true
        setChannelCheckKey(k => k + 1)
        setServerSaveStatus('saved')
        setAutosaveError(null)
        autosaveToastShownRef.current = false
        if (!serverSavePending.current) dirtyRef.current = false
      } else {
        const j = await r.json().catch(() => ({}))
        const ref = r.status >= 500 ? r.headers.get('x-trace-id') : null
        const failure = j?.error || `HTTP ${r.status}`
        failAutosave(ref ? t('productForm.errors.withRef', { message: failure, ref }) : failure)
      }
    } catch (e: any) {
      failAutosave(e?.message || t('productForm.errors.networkError'))
    }
    serverSaveInFlight.current = false
    if (serverSavePending.current) {
      serverSavePending.current = false
      void serverSaveNowRef.current()
    } else {
      // A failure stays visible until the next successful autosave.
      if (saved) setTimeout(() => setServerSaveStatus(cur => (cur === 'saved' ? 'idle' : cur)), 2000)
    }
  }

  serverSaveNowRef.current = serverSaveNow

  // Cancel rolls the draft back to the session snapshot; an autosave landing after that would undo it.
  async function cancelEditSession(): Promise<boolean> {
    autosaveBlockedRef.current = true
    for (let i = 0; i < 100 && serverSaveInFlight.current; i++) await new Promise(r => setTimeout(r, 100))
    const ok = await edit.cancel()
    if (!ok) {
      autosaveBlockedRef.current = false
      return false
    }
    localStorage.removeItem(draftKey)
    savedRef.current = true
    dirtyRef.current = false
    return true
  }

  useEffect(() => {
    if (!isDraft || !productId) return
    void serverSaveNow()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isDraft,
    productId,
    // product identity & pricing
    productName,
    description,
    brandId,
    categoryId,
    sku,
    basePrice,
    mrp,
    mrpExGst,
    salePrice,
    costPrice,
    madeByUs,
    discountPct,
    gstRate,
    hasVariants,
    isActive,
    isFeatured,
    // physical
    productPackageType,
    fragile,
    hazardous,
    flammable,
    perishable,
    serialized,
    certifications,
    complianceStandard,
    safetyRating,
    warrantyMonths,
    warrantyType,
    color,
    colorHex,
    volumeMl,
    netWeightGrams,
    grade,
    // condition & lifecycle
    condition,
    isCodAllowed,
    launchDate,
    discontinueDate,
    sortOrderVal,
    // shipping
    handlingDays,
    shippingClass,
    isOversized,
    extraDeliveryDays,
    weightGrams,
    // digital
    isDigital,
    licenseType,
    fileFormat,
    platformCompatibility,
    // subscription & bundle
    isSubscription,
    subscriptionIntervals,
    subscriptionPrice,
    subscriptionPrices,
    totalCycles,
    minCycles,
    isBundle,
    // seo & tax
    metaTitle,
    metaDescription,
    isSearchable,
    taxClass,
    inclusiveTax,
    // audience
    ageMin,
    ageMax,
    targetGender,
    targetAudience,
    // identification
    barcode,
    isbn,
    asin,
    brandPartNumber,
    countryOfOrigin,
    shelfLifeDays,
    // images
    imageOrder,
    existingImagesToKeep,
    galleryImageIds,
    // variants
    variants,
    groups,
    // sub-variant leaf edits (incl. per-sub-variant supplier rows) live here
    subVariantsMap,
    // bootstrap "assign existing stock" capture — autosave when it changes
    // (perishable/serialized already listed above under "physical")
    bsEntries,
  ])

  const wasPerishableOff = !product?.perishable
  const wasSerializedOff = !product?.serialized
  // Break the product's existing stock into per-grain rows. A grain is one
  // sub-variant (when the variant has sub-variants), one variant (when it has
  // none), or the bare product (when it has no variants at all).
  const bsGrains: BsGrain[] = useMemo(() => {
    // Prefer server-computed live grains (edit page). They carry accurate on-hand
    // quantities that the draft-merged `product` no longer has after the first
    // autosave (the draft variant snapshot drops inventory_quantity).
    if (Array.isArray(liveStockGrains)) return liveStockGrains
    const grains: BsGrain[] = []
    if (product?.has_variants && Array.isArray(product?.product_variants)) {
      for (const v of product.product_variants) {
        if (v?._isDeleted) continue
        const subs = Array.isArray(v?.sub_variants) ? v.sub_variants : []
        if (subs.length > 0) {
          for (const sv of subs) {
            const qty = parseFloat(sv?.inventory_quantity) || 0
            if (qty > 0) {
              grains.push({
                variant_id: v.id,
                sub_variant_id: sv.id,
                label: `${v.variant_name} / ${sv.sub_variant_name}`,
                qty,
              })
            }
          }
        } else {
          const qty = parseFloat(v?.inventory_quantity) || 0
          if (qty > 0) {
            grains.push({ variant_id: v.id, sub_variant_id: null, label: v.variant_name, qty })
          }
        }
      }
    } else {
      const qty = parseFloat(product?.inventory_quantity ?? '0') || 0
      if (qty > 0) grains.push({ variant_id: null, sub_variant_id: null, label: t('productForm.bootstrap.bareProduct'), qty })
    }
    return grains
  }, [product, liveStockGrains, t])
  const _bsStockTotal = bsGrains.reduce((s, g) => s + g.qty, 0)
  // Show the "assign existing stock" capture when the product has on-hand stock and a
  // tracking flag is on but no batches/serials exist yet.
  //  • Published edit: only when the flag was just toggled ON (wasXOff), so we don't
  //    nag on every edit of an already-tracked product.
  //  • Draft mode: the merged draft fields already report the flag as ON (so wasXOff
  //    would be false and wrongly hide it). Here we key purely off "flag on + nothing
  //    assigned yet", so reopening a draft always re-surfaces the pending capture.
  const _perishablePending = perishable && perishableBatchTotal === 0 && (isDraft || wasPerishableOff)
  const _serializedPending = serialized && serializedStockTotal === 0 && (isDraft || wasSerializedOff)
  const showBootstrap = _bsStockTotal > 0 && (_perishablePending || _serializedPending)
  // Lazily build the default entry for a grain (auto lot, open-shelf location).
  const _bsMakeEntry = useCallback(
    (defaultQty = 0): BsEntry => {
      const open = bsShelfLocations.find((l: any) => l.is_open_shelf)
      return {
        expiry: '',
        mfg: '',
        lot: generateLotNumber(product?.sku),
        location: open?.id || '',
        serials: [],
        selected: true,
        assignQty: defaultQty,
      }
    },
    [product, bsShelfLocations]
  )

  useEffect(() => {
    if (!showBootstrap) return
    // fetch shelf locations once (per-grain entries default their location to it)
    if (bsShelfLocations.length === 0) {
      fetch('/api/admin/shelving/locations', { credentials: 'include' })
        .then(r => (r.ok ? r.json() : null))
        .then(j => {
          if (j) {
            const locs: { id: string; display_code: string; is_open_shelf?: boolean }[] = j.locations || []
            setBsShelfLocations(locs)
          }
        })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showBootstrap])

  // Seed real per-grain entries into state once shelf locations are loaded, so
  // the auto lot/location/selection/assignQty defaults are persisted (and saved
  // in drafts) even if the user never edits a field. Only fills MISSING keys —
  // never clobbers an entry the user (or a restored draft) already populated.
  useEffect(() => {
    if (!showBootstrap) return
    if (bsShelfLocations.length === 0) return
    setBsEntries(prev => {
      let changed = false
      const next = { ...prev }
      for (const g of bsGrains) {
        const key = `${g.variant_id || ''}:${g.sub_variant_id || ''}`
        if (!next[key]) {
          next[key] = _bsMakeEntry(g.qty)
          changed = true
        }
      }
      return changed ? next : prev
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showBootstrap, bsGrains, bsShelfLocations])

  // --- Serial entry: PO-receive-style auto-advance + barcode scan --------------
  // Ref key format is `${grainKey}#${slotIdx}` (grainKey is "variant:sub", so we
  // separate the slot index with '#' to avoid colliding with the ':' in the key).
  const bsGrainKey = useCallback((g: BsGrain) => `${g.variant_id || ''}:${g.sub_variant_id || ''}`, [])

  // Move focus to the next EMPTY serial input after the given ref key, wrapping
  // across all grains — identical behaviour to PO receive's focusNextSerial.
  // One serial per WHOLE qty_step of BASE quantity — the same rule the sale and
  // receive paths use. A 100-unit grain sold in steps of 10 needs 10 serials, not
  // 100; 88 units needs 8, and the leftover 8 are written off on confirm.
  const bsSerialCount = useCallback((g: BsGrain, assignQty: number) => {
    const step = g.qty_step && g.qty_step > 0 ? g.qty_step : 1
    return Math.max(0, Math.floor(assignQty / step + 1e-9))
  }, [])

  // Base units that cannot be labelled because the quantity is not a whole
  // multiple of qty_step. These are written off on confirm, so show them first.
  const bsWriteOff = useCallback(
    (g: BsGrain, assignQty: number) => {
      const step = g.qty_step && g.qty_step > 0 ? g.qty_step : 1
      return Math.max(0, assignQty - bsSerialCount(g, assignQty) * step)
    },
    [bsSerialCount]
  )

  const bsFocusNextSerial = useCallback((afterKey: string) => {
    const keys = Object.keys(bsSerialRefs.current)
      .filter(k => bsSerialRefs.current[k])
      .sort((a, b) => {
        const [ag, asRaw] = a.split('#')
        const [bg, bsRaw] = b.split('#')
        if (ag !== bg) return ag < bg ? -1 : 1
        return Number(asRaw) - Number(bsRaw)
      })
    const start = keys.indexOf(afterKey)
    if (start === -1) return
    for (let step = 1; step <= keys.length; step++) {
      const el = bsSerialRefs.current[keys[(start + step) % keys.length]]
      if (el && !el.value) {
        el.focus()
        return
      }
    }
  }, [])

  // Serial entry uses plain editable fields: a barcode scanner types the code +
  // Enter directly into the focused input (identical to manual typing), and the
  // input's own onKeyDown Enter advances to the next empty field via
  // bsFocusNextSerial. No global keystroke-capture hook is needed.

  function changeGstRate(rate: number) {
    // Outside India the price is charged as typed, whatever the tax.
    if (!isIndia || rate === gstRate) return
    setGstRate(rate)
    newGstRateRef.current = rate
    const own = atGstRate({ mrp, price: basePrice, mrp_ex_gst: mrpExGst, price_ex_gst: salePrice }, rate)
    setMrp(own.mrp)
    setBasePrice(own.price)
    setVariants(vs => vs.map(v => atGstRate(v, rate)))
    setSubVariantsMap(m => Object.fromEntries(Object.entries(m).map(([id, rows]) => [id, rows.map(sv => atGstRate(sv, rate))])))
    setSubVariantDrafts(m => Object.fromEntries(Object.entries(m).map(([id, d]) => [id, atGstRate(d, rate)])))
    setSubVariantEditDraft(d => d && atGstRate(d, rate))
  }

  function restoreDraft() {
    const saved = localStorage.getItem(draftKey)
    if (!saved) return
    pendingLocalRef.current = false
    userEditedRef.current = true
    setHasDraft(false)
    try {
      const snap = JSON.parse(saved)
      const form = formRef.current
      if (form && snap.uncontrolled) {
        for (const [k, v] of Object.entries(snap.uncontrolled as Record<string, string>)) {
          const el = form.elements.namedItem(k) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null
          if (el && 'value' in el) el.value = v
        }
      }
      // Outside India the ex side is the typed price; a draft saved before may hold GST on the other.
      const entered = (incl: any, ex: any) => paiseString(!isIndia && ex != null && ex !== '' ? ex : incl, storeCurrency)
      // The rate first: the prices of the snapshot itself win over the ones it works out.
      if (snap.gstRate !== undefined) changeGstRate(snap.gstRate)
      if (snap.hasVariants !== undefined) setHasVariants(snap.hasVariants)
      if (snap.variants)
        setVariants(
          snap.variants.map((v: VariantRow) => ({
            ...v,
            price: entered(v.price, v.price_ex_gst),
            mrp: entered(v.mrp, v.mrp_ex_gst),
            price_ex_gst: paiseString(v.price_ex_gst, storeCurrency),
            mrp_ex_gst: paiseString(v.mrp_ex_gst, storeCurrency),
          }))
        )
      if (snap.groups) setGroups(snap.groups)
      if (snap.basePrice !== undefined) setBasePrice(entered(snap.basePrice, snap.salePrice))
      if (snap.mrp !== undefined) setMrp(entered(snap.mrp, snap.mrpExGst))
      if (snap.mrpExGst !== undefined) setMrpExGst(paiseString(snap.mrpExGst, storeCurrency))
      if (snap.salePrice !== undefined) setSalePrice(paiseString(snap.salePrice, storeCurrency))
      if (snap.costPrice !== undefined) setCostPrice(paiseString(snap.costPrice, storeCurrency))
      if (snap.madeByUs !== undefined) setMadeByUs(snap.madeByUs)
      if (snap.discountPct !== undefined) setDiscountPct(snap.discountPct)
      if (snap.topPriceLockSide !== undefined) setTopPriceLockSide(snap.topPriceLockSide)
      if (snap.topMrpLockSide !== undefined) setTopMrpLockSide(snap.topMrpLockSide)
      if (snap.isActive !== undefined) setIsActive(snap.isActive)
      // Restore "Assign existing stock" bootstrap fields.
      if (snap.perishable !== undefined) setPerishable(snap.perishable)
      if (snap.serialized !== undefined) setSerialized(snap.serialized)
      if (snap.bsEntries && typeof snap.bsEntries === 'object') setBsEntries(snap.bsEntries)
      if (snap.weightGrams !== undefined) setWeightGrams(snap.weightGrams)
    } catch {}
  }

  // The banner shows only before the snapshot is applied, so the form already holds the loaded product.
  function discardDraft() {
    localStorage.removeItem(draftKey)
    pendingLocalRef.current = false
    setHasDraft(false)
    startTransition(() => router.refresh())
  }

  // Discard the server draft itself (the live product is unchanged), like the other draft editors.
  async function discardServerDraft() {
    if (!productId) return
    const ok = await confirm({
      title: t('productForm.confirm.discardTitle'),
      message: t('productForm.confirm.discardMessage'),
      confirmLabel: t('productForm.confirm.discardConfirm'),
      variant: 'danger',
    })
    if (!ok) return
    autosaveBlockedRef.current = true
    for (let i = 0; i < 100 && serverSaveInFlight.current; i++) await new Promise(r => setTimeout(r, 100))
    const r = await fetch(withDraft(`/api/admin/products/${productId}/draft`), { method: 'DELETE' })
    if (!r.ok) {
      if (r.status === 423) lock.markLocked()
      autosaveBlockedRef.current = false
      const j = await r.json().catch(() => ({}))
      showToast(j?.error || t('productForm.errors.discardDraft'), 'error')
      return
    }
    localStorage.removeItem(draftKey)
    savedRef.current = true
    dirtyRef.current = false
    showToast(t('productForm.toasts.draftDiscarded'), 'success')
    router.push(ap(`/admin/products/${productId}`))
  }

  function addGroup(pricing_type: 'unit') {
    if (groups.find(g => g.pricing_type === pricing_type)) return
    const unit = defaultUnit(pricing_type)
    setGroups([...groups, { pricing_type, unit, variant_type: '' }])
    setVariants([...variants, emptyVariant(pricing_type, unit)])
  }

  function removeGroup(pricing_type: string) {
    setGroups(groups.filter(g => g.pricing_type !== pricing_type))
    setVariants(
      variants
        .map(v => {
          if (v.pricing_type !== pricing_type) return v
          return v.id ? { ...v, _isDeleted: true } : null
        })
        .filter(Boolean) as VariantRow[]
    )
  }

  function updateGroupVariantType(pricing_type: string, variant_type: string) {
    setGroups(groups.map(g => (g.pricing_type === pricing_type ? { ...g, variant_type } : g)))
  }

  function buildVariantName(numeric_value: string, unit: string, pricing_type: string): string {
    if (pricing_type === 'unit') return ''
    if (!numeric_value) return ''
    return `${numeric_value}${unit}`
  }

  function addVariantToGroup(pricing_type: 'unit', unit: string) {
    setVariants([...variants, emptyVariant(pricing_type, unit)])
  }

  function removeVariant(index: number) {
    const v = variants[index]
    if (v.id) {
      const updated = [...variants]
      updated[index] = { ...v, _isDeleted: true }
      setVariants(updated)
    } else {
      setVariants(variants.filter((_, i) => i !== index))
    }
  }

  // The selling price is worked out from the MRP and the discount, so an earlier one comes back with both as they were.
  function takePricesAgain(item: { variantId: string | null }, kind: PriceKind, then: PricesThen) {
    const text = (v: number | null | undefined) => (v == null ? '' : String(Math.round(v * 100) / 100))
    if (kind === 'cost') {
      setCostPrice(text(then.cost?.value))
      return
    }
    const row = item.variantId ? variants.find(v => v.id === item.variantId) : null
    const list = text(then.mrp?.exTax ?? then.mrp?.value) || (row ? row.mrp_ex_gst : mrpExGst)
    const sold = then.selling ? (then.selling.exTax ?? then.selling.value) : null
    const listN = parseFloat(list)
    const pct = then.discount?.value ?? (sold != null && listN > 0 ? Math.max(0, (1 - sold / listN) * 100) : 0)
    const sale = listN > 0 ? text(listN * (1 - pct / 100)) : ''
    const prices = { mrp_ex_gst: list, mrp: exToIncl(list, gstRate), discount_pct: text(pct), price_ex_gst: sale, price: exToIncl(sale, gstRate) }
    if (item.variantId) {
      setVariants(vs => vs.map(v => (v.id === item.variantId ? { ...v, ...prices } : v)))
      return
    }
    setMrpExGst(prices.mrp_ex_gst)
    setMrp(prices.mrp)
    setDiscountPct(prices.discount_pct)
    setSalePrice(prices.price_ex_gst)
    setBasePrice(prices.price)
  }

  function updateVariant(index: number, field: keyof VariantRow, value: string | boolean) {
    const updated = [...variants]
    const row = { ...updated[index], [field]: value }
    if ((field === 'numeric_value' || field === 'unit') && row.pricing_type !== 'unit') {
      row.variant_name = buildVariantName(
        field === 'numeric_value' ? (value as string) : row.numeric_value,
        field === 'unit' ? (value as string) : row.unit,
        row.pricing_type
      )
    }
    updated[index] = row
    setVariants(updated)
  }

  // Auto-SKU for a variant leaf — same convention as the product SKU (product SKU +
  // variant name, upper-cased, non-alnum stripped). Empty until the product has a SKU
  // and the variant has a name. Reused for seeding + the (auto)/(manual) label.
  const variantAutoSku = useCallback(
    (v: { variant_name?: string }) => {
      const base = product?.sku
      return base && v.variant_name ? `${base}-${v.variant_name.toUpperCase().replace(/[^A-Z0-9]/g, '')}` : ''
    },
    [product]
  )

  // When a variant popup opens, seed the variant's SKU with the auto value if it's
  // empty — so the prefilled value is actually persisted (into buildFlatSuppliers /
  // draft save) instead of only being displayed. Only fills when empty, so a manual
  // SKU (or a restored draft) is never clobbered.
  useEffect(() => {
    if (!variantPopupId) return
    const idx = variants.findIndex(v => v.id === variantPopupId)
    if (idx === -1) return
    const v = variants[idx]
    if (!v.sku) {
      const auto = variantAutoSku(v)
      if (auto) updateVariant(idx, 'sku', auto)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variantPopupId])

  function updateVariantSuppliers(index: number, rows: SupplierRow[]) {
    const updated = [...variants]
    updated[index] = { ...updated[index], product_suppliers: rows }
    setVariants(updated)
  }

  // What a sub-variant is bought for and from, saved with the form: its supplier rows, or that the store makes it.
  function patchSubVariant(variantId: string, subVariantId: string, patch: { product_suppliers?: SupplierRow[]; made_by_us?: boolean }) {
    setSubVariantsMap(m => ({
      ...m,
      [variantId]: (m[variantId] || []).map((sv: any) => (sv.id === subVariantId ? { ...sv, ...patch } : sv)),
    }))
  }

  // Flatten every leaf's supplier rows into ONE product_suppliers array.
  // Each row is tagged with variant_sku (variant leaf) or sub_variant_sku
  // (sub-variant leaf), or neither (product leaf, simple products only).
  // product-draft.ts resolves these SKUs to ids at publish. The legacy
  // products.supplier_id is the PRODUCT-leaf preferred (simple products only).
  const sellableItems = deriveSellableItems({
    hasVariants,
    product: {
      name: productName,
      sku,
      price: basePrice,
      subscription_price: subscriptionPrice,
      subscription_prices: subscriptionPrices,
    },
    variants,
    subVariantsByVariant: subVariantsMap,
  })
  const offeredIntervals = intervalOptions.filter(o => subscriptionIntervals.includes(o.value))
  const subscriptionPricesError = isSubscription
    ? sellableItems.some(item => offeredIntervals.some(o => subscriptionPriceError(item.subscriptionPrices[o.value])))
      ? t('productForm.errors.subscriptionPrices')
      : null
    : null

  function setSellableIntervalPrice(item: SellableItem, interval: string, value: string) {
    const put = (m: Record<string, string> | undefined) => ({ ...(m ?? {}), [interval]: value })
    if (item.kind === 'product') setSubscriptionPrices(m => put(m))
    else if (item.kind === 'variant')
      setVariants(vs =>
        vs.map(v => (v.id === item.variantId ? { ...v, subscription_prices: put(v.subscription_prices) } : v))
      )
    else
      setSubVariantsMap(m => ({
        ...m,
        [item.variantId!]: (m[item.variantId!] || []).map(sv =>
          sv.id === item.subVariantId ? { ...sv, subscription_prices: put(priceInputs(sv.subscription_prices)) } : sv
        ),
      }))
  }

  function subVariantSubscriptionPrices() {
    if (!hasVariants) return []
    return variants
      .filter(v => !v._isDeleted && v.sub_variant_type_on && v.id)
      .flatMap(v =>
        (subVariantsMap[v.id!] || [])
          .filter((sv: any) => sv.id)
          .map((sv: any) => ({
            variant_id: v.id,
            id: sv.id,
            subscription_price: sv.subscription_price ?? '',
            subscription_prices: priceInputs(sv.subscription_prices),
            made_by_us: !!sv.made_by_us,
            ...(newGstRateRef.current != null && { mrp: sv.mrp, price: sv.price }),
          }))
      )
  }

  function buildFlatSuppliers(): { suppliers: any[]; preferredProductSupplierId: string } {
    const clean = (s: SupplierRow) => ({
      supplier_id: s.supplier_id,
      unit_cost: s.unit_cost,
      gst_inclusive: !!s.gst_inclusive,
      list_price: s.list_price || null,
      discount_pct: s.list_price ? s.discount_pct || '0' : null,
      is_preferred: !!s.is_preferred,
      moq: s.moq || null,
      lead_time_days: s.lead_time_days || null,
      notes: s.notes || null,
      currency: s.currency || storeCurrency,
    })
    const valid = (s: SupplierRow) => s.supplier_id && s.unit_cost !== ''
    const out: any[] = []
    let preferredProductSupplierId = ''

    // Every leaf's rows are kept, whatever the toggles say, so turning variants or sub-variants
    // off and on again loses nothing; publish applies only the leaves of the published structure.
    const productRows = productSuppliers.filter(valid)
    if (!hasVariants) {
      // Product leaf — untagged.
      for (const s of productRows) out.push(clean(s))
      preferredProductSupplierId = productRows.find(s => s.is_preferred)?.supplier_id || ''
    }
    for (const v of variants) {
      // An option of a new product may have no SKU yet: its rows go by its name.
      const tag = v.sku ? { variant_sku: v.sku } : product ? null : { variant_name: v.variant_name }
      if (v._isDeleted || !tag) continue
      // Sub-variant leaves. Draft sub-variants have no SKU/stable id (they're
      // DELETE+INSERT on publish), so tag by variant_sku + sub_variant_name —
      // the only keys that survive. Requires the parent variant to have a SKU.
      for (const sv of subVariantsMap[v.id || ''] || []) {
        const svName = sv.sub_variant_name
        if (!svName) continue
        for (const s of (sv.product_suppliers || []).filter(valid)) {
          out.push({ ...clean(s), ...tag, sub_variant_name: svName })
        }
      }
      for (const s of (v.product_suppliers || []).filter(valid)) out.push({ ...clean(s), ...tag })
    }
    if (hasVariants) for (const s of productRows) out.push(clean(s))
    return { suppliers: out, preferredProductSupplierId }
  }

  // Variant images endpoint: in draft mode, route to the draft-staged endpoint (which
  // stores rows in product_drafts.variant_images and only applies to live on publish);
  // otherwise the live per-variant endpoint. Draft endpoint takes variant_id as a query
  // param (it has no [variantId] path segment).
  function variantImagesUrl(vid: string): string {
    return isDraft
      ? withDraft(`/api/admin/products/${productId}/draft/variant-images?variant_id=${vid}`)
      : `/api/admin/products/${productId}/variants/${vid}/images`
  }

  async function loadVariantDetail(variantId: string) {
    setVariantImageError(null)
    const isTemp = variantId.startsWith('temp-')
    // A new option has no images yet, but in a draft it keeps sub-variants of its own.
    if (productId && (!isTemp || isDraft)) {
      if (!isTemp && !variantImagesMap[variantId]) {
        const res = await fetch(variantImagesUrl(variantId))
        if (res.ok) {
          const data = await res.json()
          setVariantImagesMap(m => ({ ...m, [variantId]: data.images || [] }))
        } else {
          const err = await res.json().catch(() => ({}))
          setVariantImageError(err.error || t('productForm.errors.loadImages', { status: res.status }))
        }
      }
      const svEndpoint =
        isDraft && productId
          ? withDraft(`/api/admin/products/${productId}/draft/sub-variants?variant_id=${variantId}`)
          : `/api/admin/products/${productId}/variants/${variantId}/sub-variants`
      const res = await fetch(svEndpoint, { credentials: 'include' })
      if (res.ok) {
        const data = await res.json()
        const loaded = data.sub_variants || []
        // Preserve per-sub-variant supplier rows across the refetch: prefer any
        // in-memory edits already on the map, else the seed from product.product_suppliers.
        const allSuppliers: any[] = Array.isArray(product?.product_suppliers) ? product.product_suppliers : []
        const parentSku = variants.find(v => v.id === variantId)?.sku
        setSubVariantsMap(m => {
          const prev = m[variantId] || []
          const merged = loaded.map((sv: any) => {
            const existing = prev.find((p: any) => p.id === sv.id)
            const rows: SupplierRow[] = existing?.product_suppliers
              ? existing.product_suppliers
              : allSuppliers
                  .filter(
                    (s: any) =>
                      s.sub_variant_id === sv.id ||
                      (s.sub_variant_name &&
                        s.sub_variant_name === sv.sub_variant_name &&
                        (!s.variant_sku || s.variant_sku === parentSku))
                  )
                  .map((s: any) => toSupplierRow(s, storeCurrency))
            const subscription_price =
              existing?.subscription_price !== undefined ? existing.subscription_price : sv.subscription_price
            const subscription_prices =
              existing?.subscription_prices !== undefined ? existing.subscription_prices : sv.subscription_prices
            const row = { ...sv, subscription_price, subscription_prices, made_by_us: existing?.made_by_us ?? sv.made_by_us, product_suppliers: rows }
            return newGstRateRef.current == null ? row : atGstRate(row, newGstRateRef.current)
          })
          return { ...m, [variantId]: merged }
        })
      } else {
        setSubVariantsMap(m => ({ ...m, [variantId]: [] }))
      }
    }
  }

  async function uploadVariantImageFile(variantId: string, file: File) {
    if (!productId) return
    if (variantId.startsWith('temp-')) {
      setVariantImageError(t('productForm.errors.saveFirstForImages'))
      return
    }
    setVariantImageError(null)
    setVariantImageUploading(m => ({ ...m, [variantId]: true }))
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await fetch(variantImagesUrl(variantId), {
        method: 'POST',
        body: fd,
      })
      if (res.ok) {
        const data = await res.json()
        setVariantImagesMap(m => ({ ...m, [variantId]: [...(m[variantId] || []), data.image] }))
      } else {
        const err = await res.json().catch(() => ({}))
        setVariantImageError(err.error || t('productForm.errors.uploadStatus', { status: res.status }))
      }
    } catch {
      setVariantImageError(t('productForm.errors.uploadNetwork'))
    } finally {
      setVariantImageUploading(m => ({ ...m, [variantId]: false }))
    }
  }

  async function deleteVariantImage(variantId: string, imageId: string) {
    if (!productId) return
    setVariantImageDeleting(m => ({ ...m, [imageId]: true }))
    try {
      await fetch(variantImagesUrl(variantId), {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageId }),
      })
      setVariantImagesMap(m => ({ ...m, [variantId]: (m[variantId] || []).filter((img: any) => img.id !== imageId) }))
    } finally {
      setVariantImageDeleting(m => {
        const n = { ...m }
        delete n[imageId]
        return n
      })
    }
  }

  async function setVariantImagePrimary(variantId: string, imageId: string) {
    if (!productId) return
    await fetch(variantImagesUrl(variantId), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageId, isPrimary: true }),
    })
    setVariantImagesMap(m => ({
      ...m,
      [variantId]: (m[variantId] || []).map((img: any) => ({ ...img, is_primary: img.id === imageId })),
    }))
  }

  async function reorderVariantImages(variantId: string, fromIndex: number, toIndex: number) {
    if (!productId || fromIndex === toIndex) return
    const current = variantImagesMap[variantId] || []
    if (fromIndex < 0 || fromIndex >= current.length || toIndex < 0 || toIndex >= current.length) return
    const next = [...current]
    const [moved] = next.splice(fromIndex, 1)
    next.splice(toIndex, 0, moved)
    setVariantImagesMap(m => ({ ...m, [variantId]: next }))
    await Promise.all(
      next.map((img: any, idx: number) =>
        fetch(variantImagesUrl(variantId), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageId: img.id, displayOrder: idx }),
        })
      )
    )
  }

  const openVariantGallery = useCallback(() => {
    setVariantGalleryOpen(true)
  }, [])

  async function addVariantImagesFromGallery(picked: { id: string }[], targetVid?: string) {
    const vid = targetVid || variantPopupId
    if (!productId || !vid) return
    const currentImages = variantImagesMap[vid] || []
    const slotsLeft = 5 - currentImages.length
    const toAdd = picked.map(p => p.id).slice(0, slotsLeft)
    setVariantGalleryOpen(false)
    setVariantImageError(null)
    setVariantImagePendingAdds(m => ({ ...m, [vid]: (m[vid] || 0) + toAdd.length }))
    for (const galleryImageId of toAdd) {
      try {
        const res = await fetch(variantImagesUrl(vid), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ gallery_image_id: galleryImageId }),
        })
        if (res.ok) {
          const data = await res.json()
          setVariantImagesMap(m => ({ ...m, [vid]: [...(m[vid] || []), data.image] }))
        } else {
          const err = await res.json().catch(() => ({}))
          setVariantImageError(err.error || t('productForm.errors.addImage', { status: res.status }))
          setVariantImagePendingAdds(m => ({
            ...m,
            [vid]: Math.max(0, (m[vid] || 0) - (toAdd.length - toAdd.indexOf(galleryImageId))),
          }))
          return
        }
      } finally {
        setVariantImagePendingAdds(m => ({ ...m, [vid]: Math.max(0, (m[vid] || 0) - 1) }))
      }
    }
  }

  const openProductGallery = useCallback(() => {
    setProductGalleryOpen(true)
  }, [])

  const draftImagesUrl = productId ? withDraft(`/api/admin/products/${productId}/draft/images`) : ''

  useEffect(() => {
    if (!useDraftImages) return
    let cancelled = false
    ;(async () => {
      const res = await fetch(draftImagesUrl)
      if (!res.ok) return
      const data = await res.json()
      if (!cancelled && Array.isArray(data.images)) setProductImages(data.images)
    })()
    return () => {
      cancelled = true
    }
  }, [useDraftImages, draftImagesUrl])

  async function uploadProductImageFile(file: File) {
    if (!useDraftImages) return
    if (productImages.length + productImagePendingAdds >= 5) {
      setProductImageError(t('productForm.errors.maxImages'))
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setProductImageError(t('productForm.errors.imageTooLarge', { name: file.name }))
      return
    }
    setProductImageError(null)
    setProductImageUploading(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await fetch(draftImagesUrl, { method: 'POST', body: fd })
      if (res.ok) {
        const data = await res.json()
        setProductImages(imgs => [...imgs, data.image])
      } else {
        const err = await res.json().catch(() => ({}))
        setProductImageError(err.error || t('productForm.errors.uploadStatus', { status: res.status }))
      }
    } catch {
      setProductImageError(t('productForm.errors.uploadNetwork'))
    } finally {
      setProductImageUploading(false)
    }
  }

  async function addProductImagesFromGallery(picked: { id: string }[]) {
    if (!useDraftImages) return
    const slotsLeft = 5 - productImages.length
    const toAdd = picked.map(p => p.id).slice(0, slotsLeft)
    setProductGalleryOpen(false)
    setProductImageError(null)
    setProductImagePendingAdds(n => n + toAdd.length)
    for (const galleryImageId of toAdd) {
      try {
        const res = await fetch(draftImagesUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ gallery_image_id: galleryImageId }),
        })
        if (res.ok) {
          const data = await res.json()
          setProductImages(imgs => [...imgs, data.image])
        } else {
          const err = await res.json().catch(() => ({}))
          setProductImageError(err.error || t('productForm.errors.addImage', { status: res.status }))
          return
        }
      } finally {
        setProductImagePendingAdds(n => Math.max(0, n - 1))
      }
    }
  }

  async function deleteProductImageRow(imageId: string) {
    if (!useDraftImages) return
    setProductImageDeleting(m => ({ ...m, [imageId]: true }))
    try {
      await fetch(draftImagesUrl, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageId }),
      })
      setProductImages(imgs => {
        const next = imgs.filter((img: any) => img.id !== imageId)
        if (next.length > 0 && !next.some((i: any) => i.is_primary)) next[0].is_primary = true
        return next
      })
    } finally {
      setProductImageDeleting(m => {
        const n = { ...m }
        delete n[imageId]
        return n
      })
    }
  }

  async function setProductImagePrimary(imageId: string) {
    if (!useDraftImages) return
    await fetch(draftImagesUrl, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageId, isPrimary: true }),
    })
    setProductImages(imgs => imgs.map((img: any) => ({ ...img, is_primary: img.id === imageId })))
  }

  async function reorderProductImages(fromIndex: number, toIndex: number) {
    if (!useDraftImages || fromIndex === toIndex) return
    if (fromIndex < 0 || fromIndex >= productImages.length || toIndex < 0 || toIndex >= productImages.length) return
    const next = [...productImages]
    const [moved] = next.splice(fromIndex, 1)
    next.splice(toIndex, 0, moved)
    setProductImages(next)
    await Promise.all(
      next.map((img: any, idx: number) =>
        fetch(draftImagesUrl, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageId: img.id, displayOrder: idx }),
        })
      )
    )
  }

  async function addSubVariant(variantId: string) {
    if (!productId) {
      setVariantImageError(t('productForm.errors.saveFirstForSubVariants'))
      return
    }
    if (variantId.startsWith('temp-') && !isDraft) {
      setVariantImageError(t('productForm.errors.saveFirstForVariantSubVariants'))
      return
    }
    const draft = subVariantDrafts[variantId]
    if (!draft?.name) return
    const svUrl = isDraft
      ? withDraft(`/api/admin/products/${productId}/draft/sub-variants?variant_id=${variantId}`)
      : `/api/admin/products/${productId}/variants/${variantId}/sub-variants`
    const res = await fetch(svUrl, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sub_variant_name: draft.name,
        price: draft.price ? parseFloat(draft.price) : null,
        mrp: draft.mrp ? parseFloat(draft.mrp) : null,
        price_ex_gst: draft.price_ex_gst ? parseFloat(draft.price_ex_gst) : null,
        mrp_ex_gst: draft.mrp_ex_gst ? parseFloat(draft.mrp_ex_gst) : null,
        discount_pct: parseFloat(discountPct) || 0,
        stock_status: draft.stock || 'In Stock',
        sku: draft.sku || undefined,
        weight_grams: draft.weight_grams ? parseInt(draft.weight_grams) : null,
        length_cm: draft.length_cm ? parseFloat(draft.length_cm) : null,
        breadth_cm: draft.breadth_cm ? parseFloat(draft.breadth_cm) : null,
        height_cm: draft.height_cm ? parseFloat(draft.height_cm) : null,
        package_type: draft.package_type || null,
        gtin: draft.gtin.trim() || null,
        mpn: draft.mpn.trim() || null,
        extra_delivery_days: draft.extra_delivery_days ? Number(draft.extra_delivery_days) : null,
        extra_delivery_charge: draft.extra_delivery_charge ? Number(draft.extra_delivery_charge) : null,
      }),
    })
    if (!res.ok) {
      const j = await res.json().catch(() => ({}))
      const ref = res.status >= 500 ? res.headers.get('x-trace-id') : null
      const failed = t('productForm.errors.addSubVariant', { message: String(j?.error || res.status) })
      const msg = ref ? t('productForm.errors.withRef', { message: failed, ref }) : failed
      setVariantImageError(msg)
      showToast(msg, 'error')
      return
    }
    const data = await res.json()
    setSubVariantsMap(m => ({ ...m, [variantId]: [...(m[variantId] || []), data.sub_variant] }))
    setSubVariantDrafts(m => ({ ...m, [variantId]: emptySubVariantDraft() }))
  }

  async function deleteSubVariant(variantId: string, subId: string) {
    if (!productId) return
    if (variantId.startsWith('temp-') && !isDraft) return
    const name = subVariantsMap[variantId]?.find(s => s.id === subId)?.sub_variant_name
    const message = name
      ? t('productForm.confirm.deleteSubVariantNamed', { name })
      : t('productForm.confirm.deleteSubVariantUnnamed')
    const title = t('productForm.confirm.deleteSubVariantTitle')
    if (!(await confirm({ title, message, confirmLabel: tc('actions.delete'), variant: 'danger' }))) return
    const svUrl = isDraft
      ? withDraft(`/api/admin/products/${productId}/draft/sub-variants?variant_id=${variantId}`)
      : `/api/admin/products/${productId}/variants/${variantId}/sub-variants`
    const res = await fetch(svUrl, {
      method: 'DELETE',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: subId }),
    })
    if (!res.ok) {
      const reason = (await res.json().catch(() => ({}))).error || res.status
      const msg = t('productForm.errors.deleteSubVariant', { message: String(reason) })
      setVariantImageError(msg)
      showToast(msg, 'error')
      return
    }
    setSubVariantsMap(m => ({ ...m, [variantId]: (m[variantId] || []).filter((sv: any) => sv.id !== subId) }))
  }

  function beginSubVariantEdit(sv: any) {
    const str = (x: any) => (x != null ? String(x) : '')
    setSubVariantEditId(sv.id)
    setSubVariantEditDraft({
      name: sv.sub_variant_name || '',
      price: paiseString(sv.price, storeCurrency),
      mrp: paiseString(sv.mrp, storeCurrency),
      price_ex_gst: paiseString(sv.price_ex_gst, storeCurrency),
      mrp_ex_gst: paiseString(sv.mrp_ex_gst, storeCurrency),
      discount_pct: str(sv.discount_pct),
      stock: sv.stock_status || 'In Stock',
      sku: sv.sku || '',
      weight_grams: str(sv.weight_grams),
      length_cm: str(sv.length_cm),
      breadth_cm: str(sv.breadth_cm),
      height_cm: str(sv.height_cm),
      package_type: sv.package_type || '',
      gtin: sv.gtin || '',
      mpn: sv.mpn || '',
      extra_delivery_days: str(sv.extra_delivery_days),
      extra_delivery_charge: paiseString(sv.extra_delivery_charge, storeCurrency),
    })
  }

  async function saveSubVariantEdit(variantId: string, svId: string) {
    const ed = subVariantEditDraft
    if (!ed || !productId) return
    const url = isDraft
      ? withDraft(`/api/admin/products/${productId}/draft/sub-variants?variant_id=${variantId}`)
      : `/api/admin/products/${productId}/variants/${variantId}/sub-variants`
    const num = (x: string) => (x ? parseFloat(x) : null)
    const payload = {
      id: svId,
      sub_variant_name: ed.name,
      price: num(ed.price),
      mrp: num(ed.mrp),
      price_ex_gst: num(ed.price_ex_gst),
      mrp_ex_gst: num(ed.mrp_ex_gst),
      discount_pct: parseFloat(discountPct) || 0,
      stock_status: ed.stock || 'In Stock',
      sku: ed.sku || null,
      weight_grams: ed.weight_grams ? parseInt(ed.weight_grams) : null,
      length_cm: num(ed.length_cm),
      breadth_cm: num(ed.breadth_cm),
      height_cm: num(ed.height_cm),
      package_type: ed.package_type || null,
      gtin: ed.gtin.trim() || null,
      mpn: ed.mpn.trim() || null,
      extra_delivery_days: ed.extra_delivery_days ? Number(ed.extra_delivery_days) : null,
      extra_delivery_charge: ed.extra_delivery_charge ? Number(ed.extra_delivery_charge) : null,
    }
    const res = await fetch(url, {
      method: isDraft ? 'PATCH' : 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!res.ok) {
      const reason = (await res.json().catch(() => ({}))).error || res.status
      const msg = t('productForm.errors.saveSubVariant', { message: String(reason) })
      setVariantImageError(msg)
      showToast(msg, 'error')
      return
    }
    const updated = await res.json().catch(() => ({}))
    setSubVariantsMap(m => ({
      ...m,
      [variantId]: (m[variantId] || []).map(s =>
        s.id === svId
          ? {
              ...s,
              ...(updated.sub_variant || { ...payload, sku: payload.sku || s.sku }),
              product_suppliers: s.product_suppliers || [],
              made_by_us: s.made_by_us,
            }
          : s
      ),
    }))
    setSubVariantEditId(null)
    setSubVariantEditDraft(null)
  }

  function inheritedShippingFor(v: VariantRow) {
    return {
      weight_grams: v.weight_grams || weightGrams || '',
      package_type: v.package_type || productPackageType || '',
      length_cm: v.length_cm || '',
      breadth_cm: v.breadth_cm || '',
      height_cm: v.height_cm || '',
      extra_delivery_days: v.extra_delivery_days || '',
      extra_delivery_charge: v.extra_delivery_charge || '',
    }
  }

  const activeVariants = variants.filter(v => !v._isDeleted)
  // Inactive variants stay in the draft (and keep their data) but are not validated for sale.
  const sellableVariants = activeVariants.filter(v => v.is_active !== false)

  const subVariantParents = hasVariants ? activeVariants.filter(v => v.sub_variant_type_on) : []
  const svParent = subVariantParents.find(v => v.id === svVariantId) || subVariantParents[0] || null
  const productAiContext = [
    productName && `Product: ${productName}`,
    brands.find(b => b.id === brandId)?.name && `Brand: ${brands.find(b => b.id === brandId)?.name}`,
    categories.find(c => c.id === categoryId)?.name && `Category: ${categories.find(c => c.id === categoryId)?.name}`,
  ]
    .filter(Boolean)
    .join('. ')
  // The Channels tab checks Indian marketplaces (Amazon India, Flipkart, Myntra, AJIO).
  const visibleTabs: PfTab[] = isIndia ? ['basics', 'pricing', 'media', 'details', 'channels', 'seo'] : ['basics', 'pricing', 'media', 'details', 'seo']
  if (hasVariants) visibleTabs.push('variants')
  if (subVariantParents.length > 0) visibleTabs.push('subvariants')
  if (productId) visibleTabs.push('units')
  if (productId && !isDigital) visibleTabs.push('services', 'warranty')
  const activeTab: PfTab = visibleTabs.includes(tab) ? tab : 'basics'
  const trTab = useTranslationsTab()
  const trActive = !!trTab?.active
  const shownTab = trActive ? null : activeTab
  const pickTab = (id: PfTab | 'translations') => {
    if (id === 'translations') return trTab?.setActive(true)
    trTab?.setActive(false)
    setTab(id)
  }
  const pickTabRef = useRef(pickTab)
  pickTabRef.current = pickTab
  // Channels tab edits are state, not form inputs: mark dirty and save the draft after the re-render.
  const channelEdited = () => {
    userEditedRef.current = true
    dirtyRef.current = true
    savedRef.current = false
    if (isDraft) setTimeout(() => void serverSaveNowRef.current(), 0)
  }
  const channelsTypedRef = useRef(false)
  const channelsTyped = () => {
    channelsTypedRef.current = true
    channelEdited()
  }
  const channelPlaceTab = (place: FormPlace): PfTab => (place === 'brand' || place === 'category' ? 'basics' : place)
  const variantTypeLabel = activeVariants.find(v => v.variant_type)?.variant_type || product?.variant_type || ''
  const subVariantTypeLabel = subVariantParents.find(v => v.sub_variant_type)?.sub_variant_type || ''
  // Manufacturer and packer inputs are uncontrolled fields of the Details tab: write them like a typed edit.
  const readNamedField = (name: string) => (formRef.current?.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | null)?.value ?? ''
  const writeNamedField = (name: string, value: string) => {
    const el = formRef.current?.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | null
    if (!el) return
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const categoryPath = (() => {
    const out: string[] = []
    for (let c = categories.find(x => x.id === categoryId); c && out.length < 8; c = categories.find(x => x.id === c!.parent_category_id)) out.unshift(c.name)
    return out
  })()
  const errorMessages = error ? (errorDetails.length > 0 ? errorDetails : [error]) : []
  const errorCounts: Partial<Record<PfTab, number>> = {}
  const tabOf = (m: string) => tabHints.current.get(m)?.tab ?? errorTab(m, hasVariants)
  for (const m of errorMessages) {
    const at = tabOf(m)
    if (at) errorCounts[at] = (errorCounts[at] || 0) + 1
  }
  // i18n-keys: admin.commerce.productForm.tabs.*
  const tabLabel = (id: PfTab) => t(`productForm.tabs.${id}`)
  const tabItems = visibleTabs.map(id => ({
    id,
    label: errorCounts[id] ? (
      <>
        {tabLabel(id)}
        <span className="ms-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold tabular-nums text-white">
          {errorCounts[id]}
        </span>
      </>
    ) : id === 'details' && showBootstrap ? (
      <>
        {tabLabel(id)}
        <span className="ms-1 h-1.5 w-1.5 rounded-full bg-amber-500" title={t('productForm.existingStockDot')} />
      </>
    ) : (
      tabLabel(id)
    ),
  }))
  const barItems = trTab ? [...tabItems, { id: trTab.id, label: trTab.label }] : tabItems

  // Interacting with a variant makes it the current one (seeds its auto SKU, targets the gallery picker).
  const focusVariant = (id: string | undefined) => {
    if (id && id !== variantPopupId) setVariantPopupId(id)
  }

  const variantIdsKey = activeVariants.map(v => v.id || '').join(',')
  useEffect(() => {
    if (activeTab !== 'variants' && activeTab !== 'subvariants') return
    setVariantsOpened(true)
    for (const v of activeVariants) {
      if (!v.id || (v.id.startsWith('temp-') && !isDraft) || variantDetailLoadedRef.current.has(v.id)) continue
      variantDetailLoadedRef.current.add(v.id)
      void loadVariantDetail(v.id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, variantIdsKey])

  // A failed save opens the first tab holding an invalid field (the banner and toast still show).
  useEffect(() => {
    const first = errorMessages.map(tabOf).find(Boolean)
    if (first) pickTab(first)
    const isDigitalError = (m: string) => tabHints.current.get(m)?.digital ?? /^subscription|cycle/i.test(m.trim())
    if (first === 'details') setDetailsTab(errorMessages.some(isDigitalError) ? 'digital' : 'specs')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error, errorDetails])

  // Native required checks on a hidden tab: open that tab, then show the browser's message there.
  useEffect(() => {
    const form = formRef.current
    if (!form) return
    let seen = false
    const onInvalid = (e: Event) => {
      if (seen) return
      seen = true
      setTimeout(() => {
        seen = false
      }, 0)
      const el = e.target as HTMLInputElement
      const panel = el.closest<HTMLElement>('[data-pf-tab]')
      const sub = el.closest<HTMLElement>('[data-pf-subtab]')
      if (!panel?.hidden && !sub?.hidden) return
      if (panel?.hidden) pickTabRef.current(panel.dataset.pfTab as PfTab)
      if (sub?.hidden) setDetailsTab(sub.dataset.pfSubtab as DetailsTab)
      setTimeout(() => el.reportValidity?.(), 30)
    }
    form.addEventListener('invalid', onInvalid, true)
    return () => form.removeEventListener('invalid', onInvalid, true)
  }, [])

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()

    // Which button was clicked — only enforce the full bootstrap capture on publish.
    // A draft save may leave the lot/serials partially filled.
    const submitterEl = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
    const isPublishIntent = submitterEl?.name === 'intent' && submitterEl.value === 'publish'

    // Clear any prior error up-front; validation below sets a fresh one if needed.
    setError(null)
    setErrorDetails([])
    setBootstrapError(null)

    if (isSubscription && (cyclesError || subscriptionPricesError)) {
      const reason = (cyclesError || subscriptionPricesError) as string
      reportError(hinted(t('productForm.errors.subscription', { message: reason }), 'details', true))
      return
    }

    if (showBootstrap && isPublishIntent) {
      // Surface bootstrap validation both in the panel AND the top-level error box
      // (near the buttons), then scroll it into view — otherwise a failed publish
      // looks like "nothing happened" because the button gives no feedback.
      const failBootstrap = (msg: string) => {
        setBootstrapError(msg)
        reportError(hinted(t('productForm.errors.assignStock', { message: msg }), 'details'))
      }
      const seenSerials = new Map<string, string>() // serial -> first grain label
      for (const g of bsGrains) {
        const key = `${g.variant_id || ''}:${g.sub_variant_id || ''}`
        const entry = bsEntries[key]
        // Skip grains the user opted out of tracking.
        if (entry && entry.selected === false) continue
        const assignQty = entry?.assignQty ?? g.qty
        if (!(assignQty > 0)) {
          failBootstrap(t('productForm.errors.quantity', { label: g.label }))
          return
        }
        if (!entry?.location) {
          failBootstrap(t('productForm.errors.shelfLocation', { label: g.label }))
          return
        }
        if (perishable && !entry?.expiry) {
          failBootstrap(t('productForm.errors.expiry', { label: g.label }))
          return
        }
        if (serialized) {
          const serials = (entry?.serials || []).filter(Boolean)
          const filled = serials.length
          const needed = bsSerialCount(g, assignQty)
          if (filled !== needed) {
            failBootstrap(t('productForm.errors.serials', { count: needed, label: g.label }))
            return
          }
          // No two serial numbers may be identical — across every grain.
          for (const sn of serials) {
            const norm = sn.trim()
            if (!norm) continue
            if (seenSerials.has(norm)) {
              const used = { serial: norm, first: seenSerials.get(norm) as string, second: g.label }
              failBootstrap(t('productForm.errors.duplicateSerial', used))
              return
            }
            seenSerials.set(norm, g.label)
          }
        }
      }
    }

    // Prices: always sane (non-negative, selling ≤ MRP); a price is required only to publish.
    {
      const errs: string[] = []
      const priceMsgHere = (m: ProductMsg) => storePriceMsg(m, { isIndia, currency: storeCurrency })
      const gstErr = gstMsg(String(gstRate))
      if (gstErr) errs.push(msgText(t, gstErr))
      if (!hasVariants) {
        errs.push(
          ...priceMsgs(
            productScope.pricing(),
            { price: basePrice, mrp, priceExGst: salePrice, mrpExGst, cost: costPrice, discountPct },
            { requirePrice: isPublishIntent, currency: storeCurrency }
          ).flatMap(priceMsgHere).map(m => msgText(t, m))
        )
      } else {
        errs.push(...priceMsgs(productScope.pricing(), { cost: costPrice, discountPct }, { currency: storeCurrency }).flatMap(priceMsgHere).map(m => msgText(t, m)))
        for (const v of sellableVariants) {
          if (!v.variant_name?.trim()) {
            if (isPublishIntent) errs.push(hinted(t('productForm.errors.variantNames'), 'variants'))
            continue
          }
          errs.push(
            ...priceMsgs(
              productScope.variant(v.variant_name),
              { price: v.price, mrp: v.mrp, priceExGst: v.price_ex_gst, mrpExGst: v.mrp_ex_gst },
              {
                requirePrice: isPublishIntent && !v.sub_variant_type_on,
                // Prices as loaded are not re-judged; the server checks against the live row.
                skipMrpCheck: samePrices(v, loadedVariantPrices.current?.get(v.id || '')),
                currency: storeCurrency,
              }
            ).flatMap(priceMsgHere).map(m => msgText(t, m))
          )
        }
        if (isPublishIntent && sellableVariants.length === 0)
          errs.push(hinted(t('productForm.errors.noVariants'), 'variants'))
      }
      if (errs.length > 0) {
        reportError(errs[0], [...new Set(errs)])
        return
      }
    }

    // Weight & packaging — publish only, same shared rules as the server actions and publish route.
    if (isPublishIntent && !isDigital) {
      const dim = (n: string) => (formRef.current?.elements.namedItem(n) as HTMLInputElement | null)?.value ?? ''
      const shipErr = publishShippingMsg({
        isDigital: false,
        hasVariants,
        product: {
          weight_grams: weightGrams,
          package_type: productPackageType,
          length_cm: dim('length_cm'),
          breadth_cm: dim('breadth_cm'),
          height_cm: dim('height_cm'),
        },
        variants: sellableVariants.map(v => ({
          ...v,
          label: v.variant_name || v.sku || '',
          subVariants: v.sub_variant_type_on
            ? (subVariantsMap[v.id || ''] || []).map((sv: any) => ({ ...sv, label: sv.sub_variant_name }))
            : null,
        })),
      })
      if (shipErr) {
        const shipping = t('productForm.errors.shippingPrefixed', { message: msgText(t, shipErr) })
        reportError(hinted(shipping, hasVariants ? 'variants' : 'pricing'))
        return
      }
    }

    setIsSubmitting(true)

    try {
      const formData = new FormData(e.currentTarget)

      // Capture the submitter button's intent — new FormData(form) does not
      // include the clicked submit button's name/value automatically.
      const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
      if (submitter?.name === 'intent' && submitter.value) {
        formData.set('intent', submitter.value)
      }

      if (pendingPopupVariantIdRef.current) {
        formData.set('popup_variant_id', pendingPopupVariantIdRef.current)
      }

      const uploadedImages: any[] = []
      for (const file of imageFiles) {
        const uploadForm = new FormData()
        uploadForm.append('file', file)
        uploadForm.append('productId', tempProductId)
        const res = await fetch('/api/upload', { method: 'POST', body: uploadForm })
        if (!res.ok) {
          const body = await res.json().catch(() => ({}))
          // Server failures carry a trace ref: quoting it finds the request in Coroot (Logs/Tracing).
          const ref = res.status >= 500 ? res.headers.get('x-trace-id') : null
          const reason = body?.error || t('productForm.errors.uploadFile', { name: file.name })
          const failed = t('productForm.errors.images', { message: reason })
          reportError(hinted(ref ? t('productForm.errors.withRef', { message: failed, ref }) : failed, 'media'))
          setIsSubmitting(false)
          return
        }
        uploadedImages.push(await res.json())
      }
      formData.append('uploaded_images', JSON.stringify(uploadedImages))
      if (!productId) formData.append('product_id', tempProductId)
      formData.append('gallery_image_ids', JSON.stringify(galleryImageIds))
      formData.append('image_order', JSON.stringify(imageOrder))
      formData.append('existing_images_to_keep', JSON.stringify(existingImagesToKeep))

      formData.set('has_variants', hasVariants ? 'true' : 'false')

      if (!hasVariants) {
        formData.set('base_price', basePrice || '')
        formData.set('mrp', mrp || '')
        formData.set('mrp_ex_gst', mrpExGst || '')
        formData.set('price_ex_gst', salePrice || '')
        formData.set('discount_pct', discountPct || '0')
      } else {
        formData.set('mrp', mrp || '')
        formData.set('mrp_ex_gst', mrpExGst || '')
        formData.set('price_ex_gst', salePrice || '')
        formData.set('discount_pct', discountPct || '0')
      }
      formData.set('cost_price', costPrice || '0')
      formData.set('made_by_us', String(madeByUs))
      // Multi-supplier at LEAF level: flatten every leaf's rows into one array,
      // each tagged with variant_sku / sub_variant_sku (or neither = product leaf).
      // supplier_id = the product-leaf preferred (legacy field, simple products only).
      {
        const { suppliers: flatSuppliers, preferredProductSupplierId } = buildFlatSuppliers()
        formData.set('product_suppliers_json', JSON.stringify(flatSuppliers))
        formData.set('supplier_id', preferredProductSupplierId)
      }
      formData.set('extra_delivery_days', extraDeliveryDays || '0')
      // Identification & Compliance
      formData.set('barcode', barcode)
      formData.set('isbn', isbn)
      formData.set('asin', asin)
      formData.set('brand_part_number', brandPartNumber)
      formData.set('country_of_origin', countryOfOrigin.slice(0, 2).toUpperCase())
      formData.set('shelf_life_days', shelfLifeDays)
      // Technical Specs
      formData.set('grade', grade)
      const specsObj = specifications.reduce(
        (acc, { key, value }) => (key.trim() ? { ...acc, [key.trim()]: value } : acc),
        {}
      )
      formData.set('specifications', JSON.stringify(specsObj))
      // Physical Attributes
      formData.set('color', color)
      formData.set('color_hex', colorHexOut())
      formData.set('volume_ml', volumeMl)
      formData.set('net_weight_grams', netWeightGrams)
      formData.set('fragile', String(fragile))
      formData.set('hazardous', String(hazardous))
      formData.set('flammable', String(flammable))
      formData.set('perishable', String(perishable))
      formData.set('serialized', String(serialized))
      // Certifications & Standards
      formData.set('certifications', certifications)
      formData.set('compliance_standard', complianceStandard)
      formData.set('safety_rating', safetyRating)
      formData.set('warranty_months', warrantyMonths)
      formData.set('warranty_type', warrantyType)
      // Condition & Lifecycle
      formData.set('condition', condition)
      formData.set('is_cod_allowed', String(isCodAllowed))
      formData.set('launch_date', launchDate)
      formData.set('discontinue_date', discontinueDate)
      formData.set('sort_order', sortOrderVal)
      // Shipping & Logistics
      formData.set('handling_days', handlingDays)
      formData.set('shipping_class', shippingClass)
      formData.set('is_oversized', String(isOversized))
      // Digital / Content
      formData.set('is_digital', String(isDigital))
      formData.set('license_type', licenseType)
      formData.set('file_format', fileFormat)
      formData.set('platform_compatibility', platformCompatibility)
      // Subscriptions
      formData.set('is_subscription', String(isSubscription))
      formData.set('subscription_intervals', subscriptionIntervals.join(','))
      formData.set('subscription_interval', subscriptionIntervals[0] ?? '')
      formData.set('subscription_price', hasVariants ? '' : subscriptionPrice)
      formData.set('subscription_prices', JSON.stringify(hasVariants ? {} : subscriptionPrices))
      formData.set('sub_variant_subscription_prices', JSON.stringify(subVariantSubscriptionPrices()))
      formData.set('subscription_total_cycles', totalCycles)
      formData.set('subscription_min_cycles', minCycles)
      // Bundling
      formData.set('is_bundle', String(isBundle))
      // SEO
      formData.set('meta_title', metaTitle)
      formData.set('meta_description', metaDescription)
      formData.set('is_searchable', String(isSearchable))
      // Tax & Finance
      formData.set('tax_class', taxClass)
      formData.set('inclusive_tax', String(inclusiveTax))
      // Age / Audience
      formData.set('age_min', ageMin)
      formData.set('age_max', ageMax)
      formData.set('target_gender', targetGender)
      formData.set('target_audience', targetAudience)
      // Channels: posted once something was typed there.
      if (channelsTypedRef.current) {
        formData.set('standard_attributes', JSON.stringify(standardAttrs))
        formData.set('variant_axis', variantAxis)
        formData.set('sub_variant_axis', subVariantAxis)
      }

      if (hasVariants) {
        const convertedVariants = variants.map(v => {
          const grp = groups.find(g => g.pricing_type === v.pricing_type)
          const svs = subVariantsMap[v.id || ''] || []
          const stockStatus =
            v.sub_variant_type_on && svs.length > 0
              ? sumSubVariantStock(svs) > 0
                ? 'In Stock'
                : 'Out of Stock'
              : v.stock_status
          const saved = !!v.id && !String(v.id).startsWith('temp-')
          const groupType = grp?.variant_type || ''
          const groupUntouched = groupType === (initialGroupTypes.current?.[v.pricing_type] ?? '')
          return {
            ...v,
            variant_type: saved && groupUntouched ? v.variant_type || '' : groupType || v.variant_type || '',
            stock_status: stockStatus,
            price: v.price,
            mrp: v.mrp,
            mrp_ex_gst: v.mrp_ex_gst,
            price_ex_gst: v.price_ex_gst || (v.price ? inclToEx(v.price, gstRate) : ''),
            discount_pct: v.discount_pct || discountPct || '0',
          }
        })
        formData.set('variants_json', JSON.stringify(convertedVariants))
      }

      // Carry the bootstrap "assign existing stock" capture to the server action so
      // an explicit Save-as-Draft/Publish does not wipe what autosave persisted.
      formData.set('bs_entries_json', JSON.stringify(bsEntries))

      // The action returns { ok, redirectTo } instead of redirecting, so stock assignment runs
      // reliably after a successful publish and before we navigate away.
      formData.set('_no_redirect', '1')
      if (draftId) formData.set('_draft_id', draftId)
      const result = await action(formData)
      // Someone published overlapping edits since this draft started: pick per field, then publish.
      if (result && typeof result === 'object' && result.conflicts?.length) {
        setMergeConflicts(result.conflicts)
        setIsSubmitting(false)
        return
      }
      if (result && typeof result === 'object' && 'error' in result && result.error) {
        reportError(result.error, result.details || [])
        setIsSubmitting(false)
        return
      }
      localStorage.removeItem(draftKey)
      pendingPopupVariantIdRef.current = null
      savedRef.current = true
      dirtyRef.current = false
      initialSnapshotRef.current = null
      // Leaving the editor: the save is the session's end, so a later Cancel cannot roll back past it.
      const stayOnPage = submitterEl?.value === 'draft-stay'
      if (!stayOnPage) {
        autosaveBlockedRef.current = true
        // Publish closes the session server-side along with the draft.
        if (edit.sessionId && !isPublishIntent) await edit.save()
      }
      // Only register serials/batches on publish — a draft save keeps them in the
      // draft snapshot and defers actual stock creation until publish.
      if (showBootstrap && productId && isPublishIntent) await assignBootstrapStock(productId)
      showToast(isPublishIntent ? t('productForm.toasts.published') : t('productForm.toasts.draftSaved'), 'success')
      const dest = result && typeof result === 'object' && 'redirectTo' in result ? result.redirectTo : undefined
      if (dest) {
        router.push(dest)
        // The same page under another query keeps this form: its buttons come back.
        if (new URL(dest, window.location.href).pathname === window.location.pathname) setIsSubmitting(false)
      } else setIsSubmitting(false)
    } catch (err: any) {
      if (err?.digest?.startsWith('NEXT_REDIRECT')) {
        savedRef.current = true
        throw err
      }
      console.error('[product-form] save failed', err)
      reportError(err?.message || t('productForm.errors.save'))
      setIsSubmitting(false)
    }
  }

  // The merge dialog published the draft: the same wrap-up as a direct publish.
  async function finishMergedPublish() {
    setMergeConflicts(null)
    localStorage.removeItem(draftKey)
    savedRef.current = true
    dirtyRef.current = false
    initialSnapshotRef.current = null
    autosaveBlockedRef.current = true
    if (showBootstrap && productId) await assignBootstrapStock(productId)
    showToast(t('productForm.toasts.published'), 'success')
    router.push(ap(`/admin/products/${productId}`))
  }

  // Publish succeeded; assign the captured existing stock. Failures are shown now (toast) and
  // stashed for the product page, which surfaces them after navigation.
  async function assignBootstrapStock(pid: string) {
    const stash = (msg: string) => {
      showToast(msg, 'error')
      try {
        sessionStorage.setItem('bootstrap_stock_error', msg)
      } catch {
        /* storage unavailable — the toast still shows */
      }
    }
    try {
      const assignments = bsGrains
        .filter(g => bsEntries[`${g.variant_id || ''}:${g.sub_variant_id || ''}`]?.selected !== false)
        .map(g => {
          const entry = bsEntries[`${g.variant_id || ''}:${g.sub_variant_id || ''}`]
          const assignQty = entry?.assignQty ?? g.qty
          return {
            variant_id: g.variant_id,
            sub_variant_id: g.sub_variant_id,
            quantity: assignQty,
            lot_number: entry?.lot || null,
            manufacture_date: entry?.mfg || null,
            expiry_date: entry?.expiry || null,
            location_id: entry?.location || null,
            ...(serialized
              ? { serial_numbers: (entry?.serials || []).filter(Boolean).slice(0, bsSerialCount(g, assignQty)) }
              : {}),
          }
        })
      const bsRes = await fetch(`/api/admin/products/${pid}/bootstrap-stock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignments }),
      })
      const j = await bsRes.json().catch(() => ({}))
      if (!bsRes.ok) {
        const ref = bsRes.status >= 500 ? bsRes.headers.get('x-trace-id') : null
        const failed = t('productForm.errors.stockNotAssigned', {
          message: j?.error || t('productForm.errors.serialLotConflict'),
        })
        stash(ref ? t('productForm.errors.withRef', { message: failed, ref }) : failed)
        return
      }
      const skipped: string[] = Array.isArray(j?.skipped) ? j.skipped : []
      if (skipped.length > 0) {
        stash(t('productForm.errors.stockSkipped', { count: skipped.length }))
      }
    } catch (e: any) {
      console.error('[product-form] bootstrap stock failed', e)
      const reason = e?.message || t('productForm.errors.networkError')
      stash(t('productForm.errors.stockNotAssignedError', { message: reason }))
    }
  }

  // Saved variants and sub-variants are media scopes (a temp row has no id to own media yet).
  const isUuid = (v: unknown) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v ?? ''))
  const mediaVariants: MediaVariant[] = hasVariants
    ? variants
        .filter((v: any) => !v._isDeleted && isUuid(v.id))
        .map((v: any) => ({
          id: v.id,
          name: v.variant_name || v.sku || t('productForm.media.variantFallback'),
          useOwn: !!v.use_own_images,
          subs: (subVariantsMap[v.id] || [])
            .filter((sv: any) => isUuid(sv.id) && sv.is_active !== false)
            .map((sv: any) => ({ id: sv.id, name: sv.sub_variant_name || sv.sku || t('productForm.media.subVariantFallback'), useOwn: !!sv.use_own_media })),
        }))
    : []
  const mediaCountFor = (k: string) => mediaCounts[k] ?? 0

  const inputCls =
    'field-normal w-full border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent'

  // A variant that isn't saved yet has no units of its own.
  const unitsOf = (id?: string | null): LineUnits | undefined =>
    !productId || !id ? undefined : id.startsWith('temp-') ? { from: 'product', units: [] } : lineUnits[id]
  // What a typed price is for: "piece", "metre", or the unit itself when it holds one.
  const pricedIn = (line?: LineUnits) => (line?.units.length ? unitWords.basis(line.units[0]) : '')
  // What an item of the subscription prices is sold in: as its units part says, else as the page was opened with.
  const soldIn = (item: SellableItem) => {
    if (isDigital) return undefined
    const rows: ProductUnitRow[] = product?.product_units ?? []
    const options = rows.filter(r => r.variant_id || r.sub_variant_id)
    const own = unitsOf(item.subVariantId ?? item.variantId)?.units ?? unitsInForce(options, item.variantId, item.subVariantId)
    return own[0] ?? (unitsOf(productId)?.units ?? unitsInForce(rows))[0]
  }
  const ownName = (line?: LineUnits) => (Number(line?.units[0]?.factor) === 1 ? line!.units[0].display_label : null)
  const goToUnits = (id: string) =>
    document.querySelector(`[data-units-of="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })

  const unitsLine = (variant: VariantRow, onEdit: () => void, open?: boolean) => (
    <VariantUnitsLine
      line={unitsOf(variant.id)}
      price={variant.sub_variant_type_on ? null : variant.price}
      onEdit={variant.id?.startsWith('temp-') ? undefined : onEdit}
      open={open}
    />
  )
  // Only in the list on screen (cards on phones, else the wide ones), so that it loads once.
  const variantUnitsPart = (variant: VariantRow, className?: string) =>
    variantsOpened && productId && variant.id && !variant.id.startsWith('temp-') ? (
      <div data-units-of={variant.id} className={className}>
        <UnitsManager
          productId={productId}
          variantId={variant.id}
          basePrice={variant.price || (variant.price_ex_gst ? exToIncl(variant.price_ex_gst, gstRate) : null)}
          onLoaded={line => setLineUnits(m => ({ ...m, [variant.id!]: line }))}
          isDraft={isDraft}
          draftId={draftId}
          roleNote={variant.sub_variant_type_on ? t('productForm.variantDetail.unitRoleNote') : undefined}
        />
      </div>
    ) : null

  // Former variant popup body, shown inline under each variant row in the Variants tab.
  const renderVariantDetail = (
    variantPopupId: string,
    popupVariant: VariantRow,
    popupIndex: number,
    popupUnitKey: string,
    popupUnits: LineUnits | undefined
  ) => (
    <>
    <div className="p-4 space-y-6 max-md:space-y-4">
      {/* Pricing & Identifiers */}
      <div>
        <div className="flex items-baseline justify-between mb-3">
          <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
            {t('productForm.variantDetail.pricingIdentifiers')}
          </p>
          <span className="text-[10px] text-foreground-muted">
            {popupUnitKey
              ? t('productForm.variantDetail.perBaseUnitNamed', { unit: popupUnitKey })
              : t('productForm.variantDetail.perBaseUnit')}
          </span>
        </div>
        {popupUnits && popupUnitKey && !popupVariant.sub_variant_type_on && (
          <div
            className={`flex items-center gap-2 flex-wrap mb-3 px-3 py-2 rounded-lg border text-[11px] ${
              popupUnits.from !== 'own'
                ? 'border-border-default bg-surface-secondary/60 text-foreground-secondary'
                : 'border-accent-300/50 bg-accent-500/5 text-foreground'
            }`}
          >
            <span className="text-[10px] font-bold uppercase tracking-wide text-foreground-muted">
              {t('productForm.variantDetail.pricesApplyTo')}
            </span>
            <span className="font-semibold text-foreground">1 {popupUnitKey}</span>
            {ownName(popupUnits) && (
              <span className="text-foreground-muted">({ownName(popupUnits)})</span>
            )}
            <span className="text-border-secondary">·</span>
            {popupUnits.from !== 'own' ? (
              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-surface border border-border-default text-foreground-muted">
                {t('productForm.variantDetail.inheritedFromProduct')}
              </span>
            ) : (
              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-accent-500/10 border border-accent-300/40 text-accent-500">
                {t('productForm.variantDetail.variantOverride')}
              </span>
            )}
            <span className="ms-auto text-[10px] text-foreground-muted italic">
              {popupUnits.from !== 'own'
                ? t('productForm.variantDetail.inheritedHint')
                : t('productForm.variantDetail.overrideHint')}
            </span>
          </div>
        )}
        {popupVariant.sub_variant_type_on ? (
          <div className="rounded-lg border border-dashed border-border-secondary bg-surface-secondary/40 p-3 space-y-3">
            <p className="text-xs text-foreground-secondary">
              {t('productForm.variantDetail.managedAtSubVariant')}
            </p>
            <div className="grid grid-cols-2 items-end gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                  {popupVariant.sku && popupVariant.sku !== variantAutoSku(popupVariant)
                    ? t('productForm.fields.skuManual')
                    : t('productForm.fields.skuAuto')}
                </label>
                <input
                  type="text"
                  value={popupVariant.sku || variantAutoSku(popupVariant)}
                  onChange={e => updateVariant(popupIndex, 'sku', e.target.value.toUpperCase())}
                  className="w-full field-compact border border-border-secondary bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                  placeholder={t('productForm.fields.auto')}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-foreground-secondary" /* i18n-ignore */>MPN</label>
                <input
                  type="text"
                  value={popupVariant.mpn}
                  onChange={e => updateVariant(popupIndex, 'mpn', e.target.value)}
                  className="w-full field-compact border border-border-secondary bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                  placeholder={t('productForm.fields.partNo')}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                  {t('productForm.fields.gtinBarcode')}
                </label>
                <input
                  type="text"
                  value={popupVariant.gtin}
                  onChange={e => updateVariant(popupIndex, 'gtin', e.target.value)}
                  className="w-full field-compact border border-border-secondary bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                  placeholder={t('productForm.fields.barcode')}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-foreground-secondary" /* i18n-ignore */>
                  Amazon ASIN
                </label>
                <input
                  type="text"
                  value={popupVariant.asin}
                  onChange={e => updateVariant(popupIndex, 'asin', e.target.value)}
                  className="w-full field-compact border border-border-secondary bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                  placeholder={t('productForm.fields.asinExample')}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-foreground-secondary" /* i18n-ignore */>ISBN</label>
                <input
                  type="text"
                  value={popupVariant.isbn}
                  onChange={e => updateVariant(popupIndex, 'isbn', e.target.value)}
                  className="w-full field-compact border border-border-secondary bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                  placeholder={t('productForm.fields.forBooks')}
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9 items-end gap-3">
            {/* MRP (Ex. GST) — primary input from price catalog; the list price outside India */}
            <div>
              <label className="block text-xs font-medium text-foreground-secondary mb-1 truncate">
                {isIndia ? t('productForm.fields.mrpExGstRequired') : tk('abroad.listPriceRequired')}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={popupVariant.mrp_ex_gst}
                onChange={e => {
                  const v = e.target.value
                  const updated = [...variants]
                  updated[popupIndex] = { ...updated[popupIndex], mrp_ex_gst: v }
                  const newMrpIncl = v ? exToIncl(v, gstRate) : ''
                  updated[popupIndex].mrp = newMrpIncl
                  const mrpExN = parseFloat(v)
                  const disc = parseFloat(discountPct || '0')
                  updated[popupIndex].discount_pct = discountPct || '0'
                  if (!isNaN(mrpExN) && mrpExN > 0 && !isNaN(disc)) {
                    const newPriceEx = String(Math.round(mrpExN * (1 - disc / 100) * 100) / 100)
                    const newPriceIncl = exToIncl(newPriceEx, gstRate)
                    updated[popupIndex].price_ex_gst = newPriceEx
                    updated[popupIndex].price = newPriceIncl
                  } else {
                    updated[popupIndex].price_ex_gst = ''
                    updated[popupIndex].price = ''
                  }
                  setVariants(updated)
                }}
                className="w-full field-compact border border-border-secondary bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                placeholder={t('productForm.fields.fromCatalog')}
              />
            </div>
            {/* Discount % — product-level read-only */}
            <div>
              <label className="block text-xs font-medium text-foreground-secondary mb-1 truncate">
                {t('productForm.fields.discountPct')}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                max="100"
                readOnly
                value={discountPct || '0'}
                className="w-full field-compact border border-border-secondary bg-surface-secondary text-foreground-muted cursor-not-allowed"
              />
            </div>
            {/* MRP (incl. GST) — locked; India only */}
            {isIndia && (
            <div>
              <label className="block text-xs font-medium text-foreground-secondary mb-1 truncate">
                {t('productForm.fields.mrpInclGst')}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={popupVariant.mrp}
                readOnly
                className="w-full field-compact border border-border-secondary bg-surface-secondary text-foreground-muted cursor-not-allowed"
                placeholder={t('productForm.fields.autoCalculated')}
              />
            </div>
            )}
            {/* Selling Price (incl. GST) — locked */}
            <div>
              <label className="block text-xs font-medium text-foreground-secondary mb-1 truncate">
                {isIndia ? t('productForm.fields.priceInclGst') : tk('abroad.price')}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={popupVariant.price}
                readOnly
                className="w-full field-compact border border-border-secondary bg-surface-secondary text-foreground-muted cursor-not-allowed"
                placeholder={t('productForm.fields.autoCalculated')}
              />
            </div>
            {/* Selling Price (Ex. GST) — locked; India only */}
            {isIndia && (
            <div>
              <label className="block text-xs font-medium text-foreground-secondary mb-1 truncate">
                {t('productForm.fields.priceExGst')}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={popupVariant.price_ex_gst}
                readOnly
                className="w-full field-compact border border-border-secondary bg-surface-secondary text-foreground-muted cursor-not-allowed"
                placeholder={t('productForm.fields.autoCalculated')}
              />
            </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                {popupVariant.sku && popupVariant.sku !== variantAutoSku(popupVariant)
                  ? t('productForm.fields.skuManual')
                  : t('productForm.fields.skuAuto')}
              </label>
              <input
                type="text"
                value={popupVariant.sku || variantAutoSku(popupVariant)}
                onChange={e => updateVariant(popupIndex, 'sku', e.target.value.toUpperCase())}
                className="w-full field-compact border border-border-secondary bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                placeholder={t('productForm.fields.auto')}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground-secondary" /* i18n-ignore */>MPN</label>
              <input
                type="text"
                value={popupVariant.mpn}
                onChange={e => updateVariant(popupIndex, 'mpn', e.target.value)}
                className="w-full field-compact border border-border-secondary bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                placeholder={t('productForm.fields.partNo')}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                {t('productForm.fields.gtinBarcode')}
              </label>
              <input
                type="text"
                value={popupVariant.gtin}
                onChange={e => updateVariant(popupIndex, 'gtin', e.target.value)}
                className="w-full field-compact border border-border-secondary bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                placeholder={t('productForm.fields.barcode')}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground-secondary" /* i18n-ignore */>
                Amazon ASIN
              </label>
              <input
                type="text"
                value={popupVariant.asin}
                onChange={e => updateVariant(popupIndex, 'asin', e.target.value)}
                className="w-full field-compact border border-border-secondary bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                placeholder={t('productForm.fields.asinExample')}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground-secondary" /* i18n-ignore */>ISBN</label>
              <input
                type="text"
                value={popupVariant.isbn}
                onChange={e => updateVariant(popupIndex, 'isbn', e.target.value)}
                className="w-full field-compact border border-border-secondary bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                placeholder={t('productForm.fields.forBooks')}
              />
            </div>
          </div>
        )}
        {/* Sub-variants toggle */}
        <div className="space-y-2 pt-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                // Only the flag flips: sub-variants, label and prices stay in the draft for a toggle back on.
                const updated = [...variants]
                const row = { ...updated[popupIndex] }
                row.sub_variant_type_on = !row.sub_variant_type_on
                if (row.sub_variant_type_on) row.use_own_images = true
                updated[popupIndex] = row
                setVariants(updated)
              }}
              className={`relative max-md:hit-44 inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${popupVariant.sub_variant_type_on ? 'bg-accent-500' : 'bg-border-secondary'}`}
              role="switch"
              aria-checked={popupVariant.sub_variant_type_on}
            >
              <span
                className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${popupVariant.sub_variant_type_on ? 'translate-x-4 rtl:-translate-x-4' : 'translate-x-0'}`}
              />
            </button>
            <span className="text-xs font-medium text-foreground-secondary">{t('productForm.fields.hasSubVariants')}</span>
          </div>
          {popupVariant.sub_variant_type_on && (
            <div className="flex items-center gap-2 ps-11">
              <span className="text-xs text-foreground-muted">{t('productForm.fields.label')}</span>
              <input
                type="text"
                value={popupVariant.sub_variant_type}
                onChange={e => updateVariant(popupIndex, 'sub_variant_type', e.target.value)}
                className="w-40 field-xs border border-border-secondary bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                placeholder={t('productForm.fields.subTypeExample')}
              />
            </div>
          )}
        </div>
      </div>

      <MadeByUsSwitch
        checked={!!popupVariant.made_by_us}
        onChange={made => setVariants(vs => vs.map((v, i) => (i === popupIndex ? { ...v, made_by_us: made } : v)))}
        from={madeByUs ? 'product' : null}
      />

      {/* Suppliers — VARIANT leaf (only when this variant has no sub-variants) */}
      {hasInventory && !popupVariant.sub_variant_type_on && !madeByUs && !popupVariant.made_by_us && (
        <div>
          <ProductSupplierList
            suppliers={suppliers}
            value={popupVariant.product_suppliers || []}
            onChange={rows => updateVariantSuppliers(popupIndex, rows)}
            gstRate={isIndia ? gstRate : null}
            sellingPrice={popupVariant.price_ex_gst}
          />
        </div>
      )}

      {/* Shipping */}
      {!popupVariant.sub_variant_type_on && (
        <div>
          <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide mb-3">
            {t('productForm.fields.shipping')}
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                {t('productForm.fields.shipWeight')}
                {/* Publishing asks for it (publishShippingMsg), as for the product's own weight. */}
                {!isDigital && ' *'}
              </label>
              <input
                type="number"
                step="1"
                min="0"
                value={popupVariant.weight_grams}
                onChange={e => updateVariant(popupIndex, 'weight_grams', e.target.value)}
                className="w-full field-normal border border-border-secondary bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                placeholder={t('productForm.fields.weightExample')}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                {t('productForm.fields.packageType')}
              </label>
              <AdminSelect
                md
                value={popupVariant.package_type || 'flat_poly_auto'}
                onChange={val => updateVariant(popupIndex, 'package_type', val)}
                options={packageTypeOptions}
              />
            </div>
          </div>
          {STORED_DIMS_TYPES.includes(popupVariant.package_type || 'flat_poly_auto') && (
            <div className="mt-3">
              <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                {t('productForm.fields.dimensionsPerPiece')}
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={popupVariant.length_cm}
                  onChange={e => updateVariant(popupIndex, 'length_cm', e.target.value)}
                  className="field-compact border border-border-secondary bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                  placeholder="L"
                />
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={popupVariant.breadth_cm}
                  onChange={e => updateVariant(popupIndex, 'breadth_cm', e.target.value)}
                  className="field-compact border border-border-secondary bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                  placeholder="B"
                />
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={popupVariant.height_cm}
                  onChange={e => updateVariant(popupIndex, 'height_cm', e.target.value)}
                  className="field-compact border border-border-secondary bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                  placeholder="H"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Extra delivery: sub-variants without their own use these */}
      <div>
        <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide mb-3">
          {t('productForm.fields.extraDelivery')}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground-secondary">
              {t('productForm.fields.extraDeliveryDays')}
            </label>
            <input
              type="number"
              step="1"
              min="0"
              max="365"
              value={popupVariant.extra_delivery_days ?? ''}
              onChange={e => updateVariant(popupIndex, 'extra_delivery_days', e.target.value)}
              className="w-full field-normal border border-border-secondary bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent"
              placeholder={t('productForm.fields.extraDeliveryNone')}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-foreground-secondary">
              {signLabel(t('productForm.fields.extraDeliveryCharge'), storeCurrency)}
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={popupVariant.extra_delivery_charge ?? ''}
              onChange={e => updateVariant(popupIndex, 'extra_delivery_charge', e.target.value)}
              className="w-full field-normal border border-border-secondary bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent"
              placeholder={t('productForm.fields.extraDeliveryNone')}
            />
          </div>
        </div>
        <p className="mt-1 text-xs text-foreground-muted">{t('productForm.fields.extraDeliveryHint')}</p>
      </div>

      {/* Images */}
      {useMediaTab ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-border-secondary p-3">
          <p className="text-xs text-foreground-secondary">
            {String(variantPopupId).startsWith('temp-')
              ? t('productForm.media.newVariantMedia')
              : popupVariant.use_own_images
                ? t('productForm.media.ownMediaCount', { count: mediaCountFor(`variant:${variantPopupId}`) })
                : t('productForm.media.usesProductMedia')}
          </p>
          {!String(variantPopupId).startsWith('temp-') && (
            <button
              type="button"
              onClick={() => {
                setMediaScope({ variantId: variantPopupId })
                pickTab('media')
              }}
              className="text-xs font-medium text-accent-600 hover:text-accent-700"
            >
              {t('productForm.media.manageInMedia')}
            </button>
          )}
        </div>
      ) : (
        <div>
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
              {t('productForm.media.images')}
            </p>
            <div className="flex items-center gap-2">
              <span className="text-xs text-foreground-secondary">{t('productForm.media.ownImages')}</span>
              <button
                type="button"
                onClick={() => updateVariant(popupIndex, 'use_own_images', !popupVariant.use_own_images)}
                className={`relative max-md:hit-44 inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${popupVariant.use_own_images ? 'bg-accent-500' : 'bg-border-secondary'}`}
                role="switch"
                aria-checked={popupVariant.use_own_images}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow-lg ring-0 transition-transform ${popupVariant.use_own_images ? 'translate-x-4 rtl:-translate-x-4' : 'translate-x-0'}`}
                />
              </button>
            </div>
          </div>
          {popupVariant.use_own_images ? (
            <>
              <ImageGalleryEditor
                images={variantImagesMap[variantPopupId] || []}
                maxImages={5}
                size="sm"
                uploading={!!variantImageUploading[variantPopupId]}
                pendingAdds={variantImagePendingAdds[variantPopupId] || 0}
                deleting={variantImageDeleting}
                error={variantImageError}
                onUpload={file => uploadVariantImageFile(variantPopupId, file)}
                onDelete={imageId => deleteVariantImage(variantPopupId, imageId)}
                onSetPrimary={imageId => setVariantImagePrimary(variantPopupId, imageId)}
                onReorder={(from, to) => reorderVariantImages(variantPopupId, from, to)}
                onOpenGallery={productId ? openVariantGallery : undefined}
                extraActions={
                  productId && !variantPopupId.startsWith('temp-') ? (
                    <AiMediaButton
                      key={variantPopupId}
                      feature="product_image"
                      label={t('productForm.media.aiImage')}
                      sizes={[AI_SIZE_PRESETS.square, AI_SIZE_PRESETS.portrait]}
                      subject={productName || undefined}
                      defaultPrompt={buildProductImagePrompt({
                        name: productName,
                        brand: brands.find(b => b.id === brandId)?.name,
                        category: categories.find(c => c.id === categoryId)?.name,
                        specs: specifications,
                        variant: { label: popupVariant.variant_type, value: popupVariant.variant_name },
                        weightGrams: popupVariant.weight_grams,
                        dims: [popupVariant.length_cm, popupVariant.breadth_cm, popupVariant.height_cm],
                      })}
                      referenceImageUrl={(() => {
                        const own = variantImagesMap[variantPopupId] || []
                        const prod = useDraftImages ? productImages : product?.product_images || []
                        const main = (own[0] as any) ?? (prod as any[]).find((i: any) => i.is_primary) ?? (prod as any[])[0]
                        return absImageUrl(main?.image_url)
                      })()}
                      usageRef={productId}
                      saveToGallery
                      max={5 - (variantImagesMap[variantPopupId]?.length || 0) - (variantImagePendingAdds[variantPopupId] || 0)}
                      onPickMany={imgs => void addVariantImagesFromGallery(imgs.flatMap(i => (i.galleryId ? [{ id: i.galleryId }] : [])), variantPopupId)}
                    />
                  ) : undefined
                }
              />
            </>
          ) : (
            <p className="text-xs text-foreground-muted italic">{t('productForm.media.usesProductImages')}</p>
          )}
        </div>
      )}


      {popupVariant.sub_variant_type_on && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border-secondary p-3">
          <p className="text-xs text-foreground-secondary">
            {popupVariant.sub_variant_type
              ? t('productForm.variantDetail.subVariantsEditedNamed', { type: popupVariant.sub_variant_type })
              : t('productForm.variantDetail.subVariantsEdited')}
          </p>
          <button
            type="button"
            onClick={() => {
              setSvVariantId(variantPopupId)
              pickTab('subvariants')
            }}
            className="control-sm border border-border-default text-foreground hover:bg-surface-secondary"
          >
            {t('productForm.variantDetail.editSubVariants')}
          </button>
        </div>
      )}
    </div>

    {variantPopupId && variantPopupId.startsWith('temp-') && (
      <div className="px-5 pb-4 border-t border-border-default pt-4 mt-0">
        <p className="text-xs text-foreground-muted italic">
          {t('productForm.variantDetail.saveFirstForUnits')}
        </p>
      </div>
    )}
    {!isMobile && variantUnitsPart(popupVariant, 'px-5 pb-4')}
    </>
  )

  // Sub-variant editor for one variant; shown in the Sub-variants tab.
  // Each sub-variant renders as a Card that mirrors the Variants-tab card chrome:
  // header row (name, SKU chip, stock badge, Edit/Remove) + body (main-row grid + grouped sections).
  const renderSubVariants = (
    variantPopupId: string,
    popupVariant: VariantRow,
    popupUnitKey: string,
    popupUnits: LineUnits | undefined
  ) => {
    const svs = subVariantsMap[variantPopupId] || []
    const baseUnitValues = {
      unit: ownName(popupUnits) || popupUnitKey,
      b: (chunks: React.ReactNode) => <span className="font-semibold text-foreground-secondary">{chunks}</span>,
    }
    return (
    <>
    {popupVariant.sub_variant_type_on && (
      <div className="space-y-4">
        {popupUnitKey && (
          <p className="text-[11px] text-foreground-muted">
            {popupUnits?.from === 'product'
              ? t.rich('productForm.subVariantList.perBaseUnitInherited', baseUnitValues)
              : t.rich('productForm.subVariantList.perBaseUnit', baseUnitValues)}
          </p>
        )}
        {variantPopupId.startsWith('temp-') && !isDraft && (
          <div className="rounded-lg border border-dashed border-amber-400/60 bg-amber-500/5 p-3 flex items-center justify-between gap-3">
            <p className="text-xs text-foreground-secondary">
              {t('productForm.errors.saveFirstForVariantSubVariants')}
            </p>
            <button
              type="submit"
              name="intent"
              value="draft-stay"
              formNoValidate
              disabled={isSubmitting}
              onClick={() => {
                pendingPopupVariantIdRef.current = variantPopupId
              }}
              className="shrink-0 px-3 h-control-sm bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {isSubmitting ? tc('status.saving') : t('productForm.subVariantList.saveDraft')}
            </button>
          </div>
        )}
        {svs.length > 0 && (
          <div className="space-y-4">
            {svs.map((sv: any, svIdx: number) => {
              const isEditingSv = subVariantEditId === sv.id
              const svUnitKey = pricedIn(unitsOf(sv.id)) || popupUnitKey
              const stockLabel = sv.stock_status || 'In Stock'
              const stockTone: 'red' | 'amber' | 'green' =
                stockLabel === 'Out of Stock'
                  ? 'red'
                  : stockLabel === 'Low Stock'
                    ? 'amber'
                    : 'green'
              const shippingParts = [
                sv.weight_grams != null && sv.weight_grams !== '' ? `${sv.weight_grams} g` : null,
                sv.package_type ? packageTypeLabel(sv.package_type) : null,
              ].filter(Boolean)
              return (
                <div
                  key={sv.id}
                  data-sub-variant-card={sv.id}
                  className="scroll-mt-24 rounded-xl border border-border-default bg-surface-elevated shadow-sm"
                >
                  <div className="flex flex-wrap items-center gap-2 rounded-t-xl border-b border-border-default bg-surface-secondary/40 px-4 py-2.5">
                    <span className="min-w-0 truncate text-sm font-semibold text-foreground" title={sv.sub_variant_name || undefined}>
                      {sv.sub_variant_name || t('productForm.subVariantList.untitled')}
                    </span>
                    {sv.sku && (
                      <span className="min-w-0 font-mono text-xs text-foreground-muted [overflow-wrap:anywhere]">{sv.sku}</span>
                    )}
                    <Badge tone={stockTone}>{stockText(stockLabel)}</Badge>
                    <span className="ms-auto text-xs tabular-nums text-foreground-muted">
                      {t('productForm.subVariantList.position', { position: svIdx + 1, total: svs.length })}
                    </span>
                    <div className="flex items-center gap-0.5">
                      <IconButton
                        size="sm"
                        icon={isEditingSv ? ChevronUp : Pencil}
                        label={isEditingSv ? tc('actions.close') : tc('actions.edit')}
                        onClick={() => {
                          if (isEditingSv) {
                            setSubVariantEditId(null)
                            setSubVariantEditDraft(null)
                          } else beginSubVariantEdit(sv)
                        }}
                      />
                      <IconButton
                        size="sm"
                        variant="danger"
                        icon={Trash2}
                        label={t('productForm.subVariantList.remove')}
                        onClick={() => deleteSubVariant(variantPopupId, sv.id)}
                      />
                    </div>
                    <VariantUnitsLine line={unitsOf(sv.id)} price={sv.price} onEdit={isEditingSv ? undefined : () => goToUnits(sv.id)} />
                  </div>
                  {isEditingSv && subVariantEditDraft ? (
                    <div className="p-4">
                      <SubVariantEditor
                        mode="edit"
                        value={subVariantEditDraft}
                        onChange={next => setSubVariantEditDraft(next)}
                        onSubmit={() => saveSubVariantEdit(variantPopupId, sv.id)}
                        onCancel={() => {
                          setSubVariantEditId(null)
                          setSubVariantEditDraft(null)
                        }}
                        parentSku={popupVariant.sku || ''}
                        discountPct={discountPct}
                        gstRate={gstRate}
                        unitKey={svUnitKey}
                        packageTypes={packageTypeOptions}
                        inherited={inheritedShippingFor(popupVariant)}
                      />
                    </div>
                  ) : (
                    <div className="p-4 space-y-6 max-md:space-y-4">
                      <div>
                        <div className="flex items-baseline justify-between mb-3">
                          <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
                            {t('productForm.variantDetail.pricingIdentifiers')}
                          </p>
                          <span className="text-[10px] text-foreground-muted">
                            {svUnitKey
                              ? t('productForm.subVariantList.perBaseUnitEditNamed', { unit: svUnitKey })
                              : t('productForm.subVariantList.perBaseUnitEdit')}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-8 gap-3">
                          <div>
                            <label className="mb-1 block text-xs font-medium text-foreground-secondary truncate">{t('productForm.fields.name')}</label>
                            <input
                              type="text"
                              readOnly
                              value={sv.sub_variant_name || ''}
                              className="w-full field-compact border border-border-secondary bg-surface-secondary text-foreground-muted cursor-not-allowed text-sm"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-foreground-secondary whitespace-nowrap" /* i18n-ignore */>SKU</label>
                            <input
                              type="text"
                              readOnly
                              value={sv.sku || ''}
                              className="w-full field-compact border border-border-secondary bg-surface-secondary text-foreground-muted cursor-not-allowed text-sm font-mono"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-foreground-secondary truncate">{isIndia ? t('productForm.fields.mrpExGst') : tk('abroad.listPrice')}</label>
                            <input
                              type="text"
                              readOnly
                              value={sv.mrp_ex_gst != null ? paiseString(sv.mrp_ex_gst, storeCurrency) : ''}
                              className="w-full field-compact border border-border-secondary bg-surface-secondary text-foreground-muted cursor-not-allowed text-sm"
                              placeholder="—"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-foreground-secondary truncate">{t('productForm.fields.discShort')}</label>
                            <input
                              type="text"
                              readOnly
                              value={discountPct || '0'}
                              className="w-full field-compact border border-border-secondary bg-surface-secondary text-foreground-muted cursor-not-allowed text-sm"
                            />
                          </div>
                          {isIndia && (
                          <div>
                            <label className="mb-1 block text-xs font-medium text-foreground-secondary truncate">{t('productForm.fields.mrpIncl')}</label>
                            <input
                              type="text"
                              readOnly
                              value={sv.mrp != null ? paiseString(sv.mrp, storeCurrency) : ''}
                              className="w-full field-compact border border-border-secondary bg-surface-secondary text-foreground-muted cursor-not-allowed text-sm"
                              placeholder="—"
                            />
                          </div>
                          )}
                          <div>
                            <label className="mb-1 block text-xs font-medium text-foreground-secondary truncate">{isIndia ? t('productForm.fields.priceIncl') : tk('abroad.price')}</label>
                            <input
                              type="text"
                              readOnly
                              value={sv.price != null ? paiseString(sv.price, storeCurrency) : ''}
                              className="w-full field-compact border border-border-secondary bg-surface-secondary text-foreground-muted cursor-not-allowed text-sm"
                              placeholder="—"
                            />
                          </div>
                          {isIndia && (
                          <div>
                            <label className="mb-1 block text-xs font-medium text-foreground-secondary truncate">{t('productForm.fields.priceEx')}</label>
                            <input
                              type="text"
                              readOnly
                              value={sv.price_ex_gst != null ? paiseString(sv.price_ex_gst, storeCurrency) : ''}
                              className="w-full field-compact border border-border-secondary bg-surface-secondary text-foreground-muted cursor-not-allowed text-sm"
                              placeholder="—"
                            />
                          </div>
                          )}
                          <div>
                            <label className="mb-1 block text-xs font-medium text-foreground-secondary truncate">{t('productForm.fields.stockStatus')}</label>
                            <input
                              type="text"
                              readOnly
                              value={stockText(stockLabel)}
                              className="w-full field-compact border border-border-secondary bg-surface-secondary text-foreground-muted cursor-not-allowed text-sm"
                            />
                          </div>
                        </div>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide mb-2">
                          {t('productForm.fields.shipping')}
                        </p>
                        <p className="text-xs text-foreground-secondary">
                          {shippingParts.length > 0 ? (
                            shippingParts.join(' · ')
                          ) : (
                            <span className="italic text-foreground-muted">{t('productForm.subVariantList.inheritedShipping')}</span>
                          )}
                        </p>
                      </div>
                      {productId && !variantPopupId.startsWith('temp-') && (
                        <MadeByUsSwitch
                          checked={!!sv.made_by_us}
                          onChange={made => patchSubVariant(variantPopupId, sv.id, { made_by_us: made })}
                          from={madeByUs ? 'product' : popupVariant.made_by_us ? 'variant' : null}
                        />
                      )}
                      {hasInventory && productId && !variantPopupId.startsWith('temp-') && !madeByUs && !popupVariant.made_by_us && !sv.made_by_us && (
                        <div>
                          <ProductSupplierList
                            suppliers={suppliers}
                            value={sv.product_suppliers || []}
                            onChange={rows => patchSubVariant(variantPopupId, sv.id, { product_suppliers: rows })}
                            note={t('productForm.subVariantList.supplierNote')}
                            gstRate={isIndia ? gstRate : null}
                            sellingPrice={sv.price_ex_gst ?? popupVariant.price_ex_gst}
                          />
                        </div>
                      )}
                      {productId && !variantPopupId.startsWith('temp-') && (
                        <div data-units-of={sv.id}>
                          <UnitsManager
                            productId={productId}
                            variantId={variantPopupId}
                            subVariantId={sv.id}
                            basePrice={sv.price}
                            onLoaded={line => setLineUnits(m => ({ ...m, [sv.id]: line }))}
                            isDraft={isDraft}
                            draftId={draftId}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
        <div
          data-add-subvariant-form={variantPopupId}
          className="scroll-mt-24 rounded-xl border border-dashed border-border-secondary p-4"
        >
          <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide mb-3">
            {t('productForm.subVariantList.addTitle')}
          </p>
          <SubVariantEditor
            mode="add"
            value={subVariantDrafts[variantPopupId] || emptySubVariantDraft()}
            onChange={next => setSubVariantDrafts(m => ({ ...m, [variantPopupId]: next }))}
            onSubmit={() => addSubVariant(variantPopupId)}
            parentSku={popupVariant.sku || ''}
            discountPct={discountPct}
            gstRate={gstRate}
            unitKey={popupUnitKey}
            packageTypes={packageTypeOptions}
            inherited={inheritedShippingFor(popupVariant)}
            disabled={variantPopupId.startsWith('temp-') && !isDraft}
          />
        </div>
      </div>
    )}
    </>
  )
  }

  return (
    <>
      {mergeConflicts && productId && draftId && (
        <MergeDialog
          open
          conflicts={mergeConflicts}
          publishPath={`/api/admin/products/${productId}/publish?draft=${draftId}`}
          onClose={() => setMergeConflicts(null)}
          onDone={() => void finishMergedPublish()}
        />
      )}
      <Dialog
        open={confirmUnperishable}
        onClose={() => setConfirmUnperishable(false)}
        size="md"
        title={t('productForm.dialogs.removePerishable')}
        footer={
          <>
            <button type="button" onClick={() => setConfirmUnperishable(false)} className="control-md border border-border-default text-foreground hover:bg-surface-secondary">
              {tc('actions.cancel')}
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmUnperishable(false)
                setPerishable(false)
              }}
              className="control-md bg-red-600 hover:bg-red-700 text-white font-semibold"
            >
              {t('productForm.dialogs.yesRemove')}
            </button>
          </>
        }
      >
        <div className="space-y-1">
          <p className="text-sm text-foreground-secondary">
              {t.rich('productForm.dialogs.perishableCount', {
                count: perishableBatchTotal,
                b: chunks => <span className="font-semibold">{chunks}</span>,
              })}
            </p>
          <p className="text-sm text-foreground-secondary">
              {t('productForm.dialogs.perishableEffect', { count: perishableBatchTotal })}
            </p>
        </div>
      </Dialog>
      <Dialog
        open={confirmUnSerialized}
        onClose={() => setConfirmUnSerialized(false)}
        size="md"
        title={t('productForm.dialogs.removeSerialized')}
        footer={
          <>
            <button type="button" onClick={() => setConfirmUnSerialized(false)} className="control-md border border-border-default text-foreground hover:bg-surface-secondary">
              {tc('actions.cancel')}
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmUnSerialized(false)
                setSerialized(false)
              }}
              className="control-md bg-red-600 hover:bg-red-700 text-white font-semibold"
            >
              {t('productForm.dialogs.yesRemove')}
            </button>
          </>
        }
      >
        <div className="space-y-1">
          <p className="text-sm text-foreground-secondary">
              {t.rich('productForm.dialogs.serializedCount', {
                count: serializedStockTotal,
                b: chunks => <span className="font-semibold">{chunks}</span>,
              })}
            </p>
          <p className="text-sm text-foreground-secondary">
              {t('productForm.dialogs.serializedEffect', { count: serializedStockTotal })}
            </p>
        </div>
      </Dialog>
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        onInput={() => {
          userEditedRef.current = true
          dirtyRef.current = true
          savedRef.current = false
        }}
        onChange={
          isDraft
            ? () => {
                // After the re-render, so the save reads the state this change produced.
                setTimeout(() => void serverSaveNowRef.current(), 0)
              }
            : undefined
        }
        className="space-y-5 max-md:space-y-4"
      >
        <DraftLockBanner lock={lock} scope="products:write" />
        <LockedFieldset readOnly={lock.readOnly} className="space-y-5 max-md:space-y-4">
          {backUrl && <input type="hidden" name="_back" value={backUrl} />}
          <div data-tour="productForm.tabs">
            <Tabs tabs={barItems} value={trActive ? 'translations' : activeTab} onChange={pickTab} />
          </div>
          {error && (
            <div
              hidden={trActive}
              ref={topErrorRef}
              className="p-4 bg-red-500/5 border border-red-500/40 rounded-xl text-red-600 dark:text-red-400"
            >
              <p className="font-medium [overflow-wrap:anywhere]">{error}</p>
              {errorDetails.length > 1 && (
                <ul className="mt-2 list-disc ps-5 text-sm space-y-0.5">
                  {errorDetails.map(d => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div data-pf-tab="basics" role="tabpanel" hidden={shownTab !== 'basics'}>
            <section className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                {/* Product Name */}
                <div data-tour="productForm.name" className="md:col-span-2">
                  <label htmlFor="name" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                    {t('productForm.basics.productName')}
                  </label>
                  <input
                    type="text"
                    id="name"
                    name="name"
                    required
                    value={productName}
                    onChange={e => setProductName(e.target.value)}
                    className="w-full field-normal border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                    placeholder={t('productForm.basics.productNamePlaceholder')}
                  />
                </div>

                {/* SKU */}
                <div data-tour="productForm.sku">
                  <label className="mb-1.5 block text-xs font-medium text-foreground-secondary" /* i18n-ignore */>SKU</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      name="sku"
                      value={sku}
                      onChange={e => {
                        setSku(e.target.value.toUpperCase())
                        setSkuManuallyEdited(true)
                      }}
                      className="flex-1 field-normal border border-border-default bg-surface text-foreground font-mono text-sm uppercase focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                      placeholder={t('productForm.basics.skuPlaceholder')}
                    />
                    <button
                      type="button"
                      title={t('productForm.basics.regenerateSku')}
                      aria-label={t('productForm.basics.regenerateSku')}
                      onClick={() => {
                        const brandName = brands.find(b => b.id === brandId)?.name || ''
                        const categoryName = categories.find(c => c.id === categoryId)?.name || ''
                        const generated = generateSku(productName, brandName)
                        if (generated) {
                          setSku(generated)
                          setSkuManuallyEdited(false)
                        }
                      }}
                      className="control-md control-icon border border-border-default bg-surface hover:bg-surface-elevated text-foreground-muted hover:text-accent-500"
                    >
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                        />
                      </svg>
                    </button>
                  </div>
                  <p className="text-xs text-foreground-muted mt-1">
                    {skuManuallyEdited
                      ? t('productForm.basics.skuManualHint')
                      : t('productForm.basics.skuAutoHint')}
                  </p>
                </div>

                {/* HSN/SAC Code: India only; elsewhere the stored code is sent back as it is. */}
                {!isIndia && <input type="hidden" name="hsn_code" defaultValue={product?.hsn_code ?? ''} />}
                {isIndia && (
                <div>
                  <label htmlFor="hsn_code" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                    {t('productForm.basics.hsnLabel')}
                  </label>
                  <input
                    type="text"
                    id="hsn_code"
                    name="hsn_code"
                    ref={hsnRef}
                    defaultValue={product?.hsn_code}
                    onChange={e => setHsnValue(e.target.value)}
                    className="w-full field-normal border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                    placeholder={
                      categoryDefaults.default_hsn_code
                        ? t('productForm.basics.hsnCategoryDefault', { code: categoryDefaults.default_hsn_code })
                        : t('productForm.basics.hsnExample')
                    }
                  />
                  {hsnMatchesPrefixes(hsnValue, categoryDefaults.hsn_prefixes) ? (
                    <p className="text-xs text-foreground-muted mt-1">
                      {!hsnValue.trim() && categoryDefaults.default_hsn_code
                        ? t('productForm.basics.hsnRequiredWithDefault', { code: categoryDefaults.default_hsn_code })
                        : t('productForm.basics.hsnRequired')}
                    </p>
                  ) : (
                    <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                      {t('productForm.basics.hsnExpects', { prefixes: categoryDefaults.hsn_prefixes.join(', ') })}
                    </p>
                  )}
                </div>
                )}

                {/* MPN — hidden when has variants */}
                {!hasVariants && (
                  <div>
                    <label htmlFor="mpn" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                      {t('productForm.basics.mpnLabel')}
                    </label>
                    <input
                      type="text"
                      id="mpn"
                      name="mpn"
                      defaultValue={product?.mpn}
                      className="w-full field-normal border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                      placeholder={t('productForm.basics.mpnExample')}
                    />
                    <p className="text-xs text-foreground-muted mt-1">{t('productForm.basics.shoppingFeed')}</p>
                  </div>
                )}

                {/* GTIN/Barcode — hidden when has variants */}
                {!hasVariants && (
                  <div>
                    <label htmlFor="gtin" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                      {t('productForm.fields.gtinBarcode')}
                    </label>
                    <input
                      type="text"
                      id="gtin"
                      name="gtin"
                      defaultValue={product?.gtin}
                      className="w-full field-normal border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                      placeholder={t('productForm.basics.gtinPlaceholder')}
                    />
                    <p className="text-xs text-foreground-muted mt-1">{t('productForm.basics.shoppingFeed')}</p>
                  </div>
                )}

                {/* Category */}
                <div>
                  <label htmlFor="category_id" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                    {t('productForm.basics.category')}
                  </label>
                  <AdminSelect
                    id="category_id"
                    name="category_id"
                    required
                    value={categoryId}
                    onChange={setCategoryId}
                    placeholder={t('productForm.basics.categoryPlaceholder')}
                    options={(() => {
                      const opts = leafCategories.map(cat => {
                        const parent = cat.parent_category_id ? categories.find(c => c.id === cat.parent_category_id) : null
                        return {
                          value: cat.id,
                          label: cat.name,
                          group: parent ? parent.name : t('productForm.basics.topLevel'),
                          indent: !!parent,
                          _hasParent: !!parent,
                        }
                      })
                      opts.sort((a, b) => {
                        if (a._hasParent !== b._hasParent) return a._hasParent ? -1 : 1
                        if (a.group !== b.group) return a.group.localeCompare(b.group)
                        return a.label.localeCompare(b.label)
                      })
                      return opts.map(({ _hasParent, ...rest }) => rest)
                    })()}
                    hint={
                      prefilledFrom.length
                        ? t('productForm.basics.filledFromCategory', { fields: prefilledFrom.join(', ') })
                        : undefined
                    }
                  />
                </div>

                {/* Brand */}
                <div>
                  <label htmlFor="brand_id" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                    {t('productForm.basics.brand')}
                  </label>
                  <AdminSelect
                    id="brand_id"
                    name="brand_id"
                    value={brandId}
                    onChange={setBrandId}
                    placeholder={t('productForm.basics.noBrand')}
                    options={[
                      { value: '', label: t('productForm.basics.noBrand') },
                      ...brands.map(brand => ({
                        value: brand.id,
                        label: brand.name,
                      })),
                    ]}
                  />
                </div>

                {/* Description */}
                <div className="md:col-span-2">
                  <label htmlFor="description" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                    {t('productForm.basics.description')}
                  </label>
                  <AIEnrichButton
                    fieldLabel="Description"
                    value={description}
                    onChange={setDescription}
                    scope="products:write"
                    context={`Product: ${productName}`}
                    multiline
                  >
                    <textarea
                      id="description"
                      name="description"
                      rows={4}
                      value={description}
                      onChange={e => setDescription(e.target.value)}
                      className="w-full field-normal pe-8 border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                      placeholder={t('productForm.basics.descriptionPlaceholder')}
                    />
                  </AIEnrichButton>
                  <GoogleDocsActions
                    key={product?.id ?? 'new'}
                    linkKey={product?.id ? `product:${product.id}:description` : null}
                    title={`${productName || 'Product'}: description`}
                    value={description}
                    onChange={setDescription}
                    importable
                  />
                </div>

                {/* Checkboxes */}
                <div className="md:col-span-2 flex flex-wrap gap-4 sm:gap-6">
                  <div>
                    <input type="hidden" name="is_active" value={isActive ? 'true' : ''} />
                    <Toggle id="is_active" checked={isActive} onChange={setIsActive} label={tc('status.active')} />
                  </div>
                  <div>
                    <input type="hidden" name="is_featured" value={isFeatured ? 'true' : ''} />
                    <Toggle id="is_featured" checked={isFeatured} onChange={setIsFeatured} label={t('productForm.basics.featured')} />
                  </div>
                  {!isDigital && (
                    <Toggle
                      id="has_variants_toggle"
                      checked={hasVariants}
                      onChange={setHasVariants}
                      label={t('productForm.basics.hasVariants')}
                    />
                  )}
                </div>
              </div>
            </section>
          </div>
          <div data-pf-tab="pricing" role="tabpanel" hidden={shownTab !== 'pricing'}>
            <section className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                {/* MRP — hidden when has variants */}
                {!hasVariants && (
                  <div className={`grid ${isIndia ? 'grid-cols-2' : 'grid-cols-1'} gap-3`}>
                    <div>
                      <label htmlFor="mrp_ex_gst" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                        {isIndia ? t('productForm.fields.mrpExGstRequired') : tk('abroad.listPriceRequired')}
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          id="mrp_ex_gst"
                          name="mrp_ex_gst"
                          step="0.01"
                          min="0"
                          value={mrpExGst}
                          onChange={e => {
                            const v = e.target.value
                            setMrpExGst(v)
                            const mrpInclNew = v ? exToIncl(v, gstRate) : ''
                            setMrp(mrpInclNew)
                            // No discount typed is no discount, as for an option's price.
                            const disc = parseFloat(discountPct || '0')
                            const mrpExN = parseFloat(v)
                            if (!isNaN(mrpExN) && mrpExN > 0 && !isNaN(disc)) {
                              const newSaleEx = parseFloat((mrpExN * (1 - disc / 100)).toFixed(2)).toString()
                              const newSaleIncl = exToIncl(newSaleEx, gstRate)
                              setSalePrice(newSaleEx)
                              setBasePrice(newSaleIncl)
                            } else {
                              setSalePrice('')
                              setBasePrice('')
                            }
                          }}
                          className="w-full field-md bg-surface text-foreground border border-border-secondary placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                          placeholder={t('productForm.pricing.fromPriceCatalog')}
                        />
                      </div>
                    </div>
                    {isIndia && (
                    <div>
                      <label htmlFor="mrp" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                        {t('productForm.fields.mrpInclGst')}
                      </label>
                      <input
                        type="number"
                        id="mrp"
                        name="mrp"
                        step="0.01"
                        min="0"
                        value={mrp}
                        readOnly
                        className="w-full field-md bg-surface-secondary text-foreground-muted cursor-not-allowed border border-border-secondary"
                        placeholder={t('productForm.fields.autoCalculated')}
                      />
                    </div>
                    )}
                  </div>
                )}

                {/* Selling Price — hidden when has variants */}
                {!hasVariants && (
                  <div>
                    <label htmlFor="base_price" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                      {isIndia ? t('productForm.fields.sellingPriceInclGst') : tk('abroad.price')}
                    </label>
                    <input
                      type="number"
                      id="base_price"
                      name="base_price"
                      required={!hasVariants}
                      step="0.01"
                      min="0"
                      value={basePrice}
                      readOnly
                      className="w-full field-md bg-surface-secondary text-foreground-muted cursor-not-allowed border border-border-secondary"
                      placeholder={t('productForm.fields.autoCalculated')}
                    />
                    <p className="text-xs text-foreground-muted mt-1">{isIndia ? t('productForm.pricing.formula') : tk('abroad.priceFormula')}</p>
                  </div>
                )}

                {/* Discount % — product-level, applies to all variants */}
                <div>
                  <label htmlFor="discount_pct" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                    {isIndia ? t('productForm.pricing.discountOffMrp') : tk('abroad.discountOffList')}
                  </label>
                  <input
                    type="number"
                    id="discount_pct"
                    name="discount_pct"
                    step="0.01"
                    min="0"
                    max="100"
                    value={discountPct}
                    onChange={e => {
                      const v = e.target.value
                      setDiscountPct(v)
                      const disc = parseFloat(v)
                      const mrpExN = parseFloat(mrpExGst)
                      if (!isNaN(disc) && !isNaN(mrpExN) && mrpExN > 0) {
                        const newSaleEx = parseFloat((mrpExN * (1 - disc / 100)).toFixed(2)).toString()
                        const newSaleIncl = exToIncl(newSaleEx, gstRate)
                        setSalePrice(newSaleEx)
                        setBasePrice(newSaleIncl)
                        setTopPriceLockSide('incl')
                        // cascade to all variant rows
                        if (hasVariants) {
                          setVariants(prev =>
                            prev.map(vr => {
                              const mrpExN2 = parseFloat(vr.mrp_ex_gst)
                              if (!isNaN(mrpExN2) && mrpExN2 > 0) {
                                const newPriceEx = parseFloat((mrpExN2 * (1 - disc / 100)).toFixed(2)).toString()
                                const newPriceIncl = exToIncl(newPriceEx, gstRate)
                                return { ...vr, discount_pct: v, price_ex_gst: newPriceEx, price: newPriceIncl }
                              }
                              return { ...vr, discount_pct: v }
                            })
                          )
                        }
                      } else if (v === '') {
                        setDiscountPct('')
                      }
                    }}
                    className="w-full field-normal border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                    placeholder="0.00"
                  />
                  <p className="text-xs text-foreground-muted mt-1">
                    {isIndia ? t('productForm.pricing.discountHint') : tk('abroad.discountHint')}
                  </p>
                </div>

                <MadeByUsSwitch checked={madeByUs} onChange={setMadeByUs} />

                {!madeByUs && <div>
                  <label htmlFor="cost_price" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                    {isIndia ? t('productForm.pricing.costPrice') : tk('abroad.costPrice', { currency: currencySymbol(storeCurrency, locale) })}
                  </label>
                  <input
                    type="number"
                    id="cost_price"
                    name="cost_price"
                    step="0.01"
                    min="0"
                    value={costPrice}
                    onChange={e => setCostPrice(e.target.value)}
                    className="w-full field-normal border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                    placeholder={t('productForm.pricing.costPricePlaceholder')}
                  />
                  <p className="text-xs text-foreground-muted mt-1">
                    {t('productForm.pricing.costPriceHint')}
                    {hasInventory && !hasVariants && <> {t('productForm.pricing.costPriceFollows')}</>}
                  </p>
                </div>}

                {hasInventory && !hasVariants && !madeByUs && (
                  <div>
                    <ProductSupplierList suppliers={suppliers} value={productSuppliers} onChange={setProductSuppliers} gstRate={isIndia ? gstRate : null} sellingPrice={salePrice} />
                  </div>
                )}

                {!isIndia && <input type="hidden" name="gst_percentage" value="0" />}
                {isIndia && (
                <div>
                  <label htmlFor="gst_percentage" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                    {t('productForm.pricing.gstRate')}
                  </label>
                  <AdminSelect
                    id="gst_percentage"
                    name="gst_percentage"
                    value={String(gstRate)}
                    onChange={v => changeGstRate(parseFloat(v))}
                    options={ALLOWED_GST_RATES.map(r => ({ value: String(r), label: `${r}% GST` }))}
                  />
                </div>
                )}

                <div>
                  <label htmlFor="extra_delivery_days" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                    {t('productForm.pricing.extraDeliveryDays')}
                  </label>
                  <input
                    type="number"
                    id="extra_delivery_days"
                    name="extra_delivery_days"
                    step="1"
                    min="0"
                    value={extraDeliveryDays}
                    onChange={e => setExtraDeliveryDays(e.target.value)}
                    className="w-full field-normal border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                    placeholder="0"
                  />
                  <p className="text-xs text-foreground-muted mt-1">{t('productForm.pricing.extraDeliveryDaysHint')}</p>
                </div>

                {/* Ex-GST Price — hidden when has variants, and outside India */}
                {isIndia && !hasVariants && (
                  <div>
                    <label htmlFor="price_ex_gst" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                      {t('productForm.fields.sellingPriceExGst')}
                    </label>
                    <input
                      type="number"
                      id="price_ex_gst"
                      name="price_ex_gst"
                      step="0.01"
                      min="0"
                      value={salePrice}
                      readOnly
                      className="w-full field-md bg-surface-secondary text-foreground-muted cursor-not-allowed border border-border-secondary"
                      placeholder={t('productForm.fields.autoCalculated')}
                    />
                  </div>
                )}

                {/* Inventory sync — hidden for Basic plan (no inventory module) */}
                {hasInventory && (
                  <div>
                    <Toggle
                      id="inventory_sync_toggle"
                      checked={inventorySync}
                      onChange={setInventorySync}
                      label={t('productForm.pricing.inventorySync')}
                    />
                    {/* Hidden inputs so the server-action formData carries these on explicit save */}
                    <input type="hidden" name="inventory_sync" value={inventorySync ? 'true' : 'false'} />
                    <input type="hidden" name="low_stock_threshold" value={lowStockThreshold} />
                    <p className="text-xs text-foreground-muted mt-1">
                      {t('productForm.pricing.inventorySyncHint')}
                    </p>
                    {inventorySync && (
                      <div className="mt-2">
                        <label
                          htmlFor="low_stock_threshold_input"
                          className="mb-1.5 block text-xs font-medium text-foreground-secondary"
                        >
                          {t('productForm.pricing.lowStockThreshold')}
                        </label>
                        <input
                          type="number"
                          id="low_stock_threshold_input"
                          min="0"
                          step="any"
                          value={lowStockThreshold}
                          onChange={e => setLowStockThreshold(e.target.value)}
                          className="w-full field-normal border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                          placeholder={t('productForm.pricing.lowStockThresholdPlaceholder')}
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Stock Status — hidden when has variants OR when inventory sync is on */}
                {!hasVariants && !inventorySync && (
                  <>
                    <div>
                      <label htmlFor="stock_status" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                        {t('productForm.fields.stockStatusRequired')}
                      </label>
                      <AdminSelect
                        id="stock_status"
                        name="stock_status"
                        required={!hasVariants && !inventorySync}
                        defaultValue={product?.stock_status || 'In Stock'}
                        options={stockOptions}
                      />
                      <p className="text-xs text-foreground-muted mt-1">
                        {t('productForm.pricing.stockStatusHint')}
                      </p>
                    </div>
                  </>
                )}

                {/* Shipping Weight — only when no variants; per-variant weight is in the variant table */}
                {!hasVariants && (
                  <div>
                    <label htmlFor="weight_grams" className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                      {t('productForm.fields.weightPerPiece')}
                    </label>
                    <input
                      type="number"
                      id="weight_grams"
                      name="weight_grams"
                      step="1"
                      min="1"
                      value={weightGrams}
                      onChange={e => setWeightGrams(e.target.value)}
                      className="w-full field-normal border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent"
                      placeholder={t('productForm.pricing.weightExample')}
                    />
                    {productPackageType === 'flat_poly_auto' && parseFloat(weightGrams) > 2000 && (
                      <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                        {t('productForm.fields.corrugatedHint')}
                      </p>
                    )}
                  </div>
                )}

                {/* Shipping Dimensions — hidden when variants enabled; shown inside variants section instead */}
                {!hasVariants && (
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">{t('productForm.fields.packageType')}</label>
                    <input type="hidden" name="package_type" value={productPackageType} />
                    <AdminSelect
                      value={productPackageType}
                      onChange={setProductPackageType}
                      options={packageTypeOptions}
                    />
                    {['drill_bit_tube', 'drill_bit_set_case', 'corrugated_box', 'long_tube'].includes(
                      productPackageType
                    ) && (
                      <div className="grid grid-cols-3 gap-2 mt-2">
                        <div>
                          <input
                            type="number"
                            id="length_cm"
                            name="length_cm"
                            step="0.1"
                            min="0"
                            defaultValue={product?.length_cm ?? ''}
                            className="w-full field-normal border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent text-sm"
                            placeholder="L"
                          />
                          <p className="text-xs text-foreground-muted mt-1 text-center">{t('productForm.pricing.length')}</p>
                        </div>
                        <div>
                          <input
                            type="number"
                            id="breadth_cm"
                            name="breadth_cm"
                            step="0.1"
                            min="0"
                            defaultValue={product?.breadth_cm ?? ''}
                            className="w-full field-normal border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent text-sm"
                            placeholder="B"
                          />
                          <p className="text-xs text-foreground-muted mt-1 text-center">{t('productForm.pricing.breadth')}</p>
                        </div>
                        <div>
                          <input
                            type="number"
                            id="height_cm"
                            name="height_cm"
                            step="0.1"
                            min="0"
                            defaultValue={product?.height_cm ?? ''}
                            className="w-full field-normal border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent text-sm"
                            placeholder="H"
                          />
                          <p className="text-xs text-foreground-muted mt-1 text-center">{t('productForm.pricing.height')}</p>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>
            <RibbonPanel product={product} onEdit={channelEdited} />
            {productId && (
              <PriceHistoryPanel
                productId={productId}
                active={shownTab === 'pricing'}
                onUse={lock.readOnly ? undefined : takePricesAgain}
                canUse={(i, kind) => (i.variantId ? !i.subVariantId && kind !== 'cost' && variants.some(v => v.id === i.variantId) : kind === 'cost' || !hasVariants)}
              />
            )}
          </div>
          <div data-pf-tab="media" role="tabpanel" hidden={shownTab !== 'media'}>
            {useMediaTab && productId ? (
              <section className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
                <MediaManager
                  ai={{
                    context: productAiContext,
                    imagePrompt: buildProductImagePrompt({
                      name: productName,
                      brand: brands.find(b => b.id === brandId)?.name,
                      category: categories.find(c => c.id === categoryId)?.name,
                      specs: specifications,
                    }),
                    videoPrompt: productName
                      ? `${productName} slowly rotating on a clean studio surface, soft light, smooth camera orbit, no text`
                      : undefined,
                  }}
                  productId={productId}
                  initial={initialMedia!}
                  variants={mediaVariants}
                  limits={mediaLimits}
                  readOnly={lock.readOnly}
                  scope={mediaScope}
                  onScope={setMediaScope}
                  onVariantOwn={(id, on) => setVariants(vs => vs.map(v => (v.id === id ? { ...v, use_own_images: on } : v)))}
                  onChange={() => {
                    userEditedRef.current = true
                    dirtyRef.current = true
                    savedRef.current = false
                    if (isDraft) void serverSaveNowRef.current()
                  }}
                  onCountsChange={setMediaCounts}
                />
              </section>
            ) : (
            <section className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                {/* Image Upload */}
                <div className="md:col-span-2">
                  {useDraftImages ? (
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-medium text-foreground-secondary">{t('productForm.media.productImages')}</h3>
                          <p className="text-xs text-foreground-muted mt-1">
                            {t('productForm.media.productImagesHint')}
                          </p>
                        </div>
                        {productImages.length + productImagePendingAdds < 5 && (
                          <AiMediaButton
                            feature="product_image"
                            label={t('productForm.media.aiImage')}
                            sizes={[AI_SIZE_PRESETS.square, AI_SIZE_PRESETS.portrait]}
                            subject={productName || undefined}
                            defaultPrompt={buildProductImagePrompt({
                              name: productName,
                              brand: brands.find(b => b.id === brandId)?.name,
                              category: categories.find(c => c.id === categoryId)?.name,
                              specs: specifications,
                              availableIn: hasVariants ? activeVariants.filter(v => v.is_active !== false).map(v => v.variant_name) : undefined,
                            })}
                            referenceImageUrl={(() => {
                              const primary = productImages.find((i: any) => i.is_primary) ?? productImages[0]
                              const url = primary?.image_url as string | undefined
                              return url?.startsWith('http') ? url : undefined
                            })()}
                            usageRef={productId || undefined}
                            saveToGallery
                            max={5 - productImages.length - productImagePendingAdds}
                            onPickMany={imgs => void addProductImagesFromGallery(imgs.flatMap(i => (i.galleryId ? [{ id: i.galleryId }] : [])))}
                          />
                        )}
                      </div>
                      <ImageGalleryEditor
                        images={productImages}
                        maxImages={5}
                        uploading={productImageUploading}
                        pendingAdds={productImagePendingAdds}
                        deleting={productImageDeleting}
                        error={productImageError}
                        onUpload={uploadProductImageFile}
                        onDelete={deleteProductImageRow}
                        onSetPrimary={setProductImagePrimary}
                        onReorder={reorderProductImages}
                        onOpenGallery={openProductGallery}
                      />
                      {productGalleryOpen && (
                        <GalleryPicker
                          mode="multi"
                          maxSelect={Math.max(0, 5 - productImages.length)}
                          onClose={() => setProductGalleryOpen(false)}
                          onConfirm={addProductImagesFromGallery}
                        />
                      )}
                    </div>
                  ) : (
                    <ImageUpload
                      productId={tempProductId}
                      maxImages={5}
                      ai={{
                        defaultPrompt: buildProductImagePrompt({
                          name: productName,
                          brand: brands.find(b => b.id === brandId)?.name,
                          category: categories.find(c => c.id === categoryId)?.name,
                          specs: specifications,
                        }),
                      }}
                      existingImages={product?.product_images || []}
                      onImagesChange={(files, existingToKeep, galleryImgs, orderedKeys) => {
                        setImageFiles(files)
                        setExistingImagesToKeep(existingToKeep)
                        setGalleryImageIds(galleryImgs)
                        setImageOrder(orderedKeys)
                      }}
                    />
                  )}
                </div>
              </div>
            </section>
            )}
          </div>
          <div data-pf-tab="details" role="tabpanel" hidden={shownTab !== 'details'}>
            <section className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
              <div className="flex flex-col gap-5 max-md:gap-4 md:flex-row">
              <nav aria-label={t('productForm.detailsNav')} className="admin-sticky-pane -mx-1 flex shrink-0 gap-1 overflow-x-auto px-1 pb-1 md:mx-0 md:w-48 md:flex-col md:overflow-visible md:px-0 md:pb-0 lg:self-start" style={stickyAboveFooter}>
                {DETAILS_TABS.map(d => (
                  <button
                    key={d}
                    type="button"
                    aria-current={detailsTab === d ? 'true' : undefined}
                    onClick={() => setDetailsTab(d)}
                    className={`flex shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-lg px-3 py-2 max-md:min-h-control text-start text-sm transition-colors ${
                      detailsTab === d
                        ? 'bg-accent-50 font-medium text-accent-700 dark:bg-accent-500/15 dark:text-accent-300'
                        : 'text-foreground-secondary hover:bg-surface-secondary hover:text-foreground'
                    }`}
                  >
                    {/* i18n-keys: admin.commerce.productForm.detailsTabs.* */}
                    {t(`productForm.detailsTabs.${d}`)}
                    {d === 'specs' && showBootstrap && (
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" title={t('productForm.existingStockDot')} />
                    )}
                  </button>
                ))}
              </nav>
              <div className="min-w-0 flex-1">
                <div data-pf-subtab="overview" hidden={detailsTab !== 'overview'} className="space-y-4">
                  <div className="border border-border-default rounded-xl overflow-hidden divide-y divide-border-default empty:hidden">
                      <ExtraFieldsGroup aiContext={productAiContext} group="overview" product={product} />
                      <ExtraFieldsGroup aiContext={productAiContext} group="usage" product={product} />
                  </div>
                </div>
                <div data-pf-subtab="specs" hidden={detailsTab !== 'specs'} className="space-y-4">
                  <div className="border border-border-default rounded-xl overflow-hidden divide-y divide-border-default empty:hidden">
                      {/* Physical Attributes */}
                      <div>
                        <div className="flex items-center px-4 h-10 bg-surface-secondary/30 text-sm font-medium text-foreground">
                          <span>{t('productForm.specs.physical')}</span>
                        </div>
                        <div className="p-4 space-y-4">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">{t('productForm.specs.grade')}</label>
                              <input
                                type="text"
                                value={grade}
                                onChange={e => setGrade(e.target.value)}
                                className={inputCls}
                                placeholder={t('productForm.specs.gradeExample')}
                              />
                            </div>
                          </div>
                          <div>
                            <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                              {t('productForm.specs.technical')}
                            </label>
                            <div className="space-y-2">
                              {specifications.map((spec, i) => (
                                <div key={i} className="flex gap-2">
                                  <input
                                    type="text"
                                    value={spec.key}
                                    onChange={e =>
                                      setSpecifications(s =>
                                        s.map((x, j) => (j === i ? { ...x, key: e.target.value } : x))
                                      )
                                    }
                                    className={inputCls}
                                    placeholder={t('productForm.specs.keyExample')}
                                  />
                                  <input
                                    type="text"
                                    value={spec.value}
                                    onChange={e =>
                                      setSpecifications(s =>
                                        s.map((x, j) => (j === i ? { ...x, value: e.target.value } : x))
                                      )
                                    }
                                    className={inputCls}
                                    placeholder={t('productForm.specs.valueExample')}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setSpecifications(s => s.filter((_, j) => j !== i))}
                                    aria-label={tc('actions.remove')}
                                    className="px-2 text-foreground-muted hover:text-red-500"
                                  >
                                    ✕
                                  </button>
                                </div>
                              ))}
                              <button
                                type="button"
                                onClick={() => setSpecifications(s => [...s, { key: '', value: '' }])}
                                className="text-xs text-accent-600 hover:text-accent-700 font-medium"
                              >
                                {t('productForm.specs.add')}
                              </button>
                            </div>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">{t('productForm.specs.color')}</label>
                              <input
                                type="text"
                                value={color}
                                onChange={e => setColor(e.target.value)}
                                className={inputCls}
                                placeholder={t('productForm.specs.colorExample')}
                              />
                            </div>
                            <div>
                              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                                {t('productForm.specs.colorHex')}
                              </label>
                              <div className="flex gap-2 items-center">
                                <input
                                  type="color"
                                  value={colorHex}
                                  onChange={e => {
                                    colorHexTouched.current = true
                                    setColorHex(e.target.value)
                                  }}
                                  className="h-control w-12 shrink-0 rounded border border-border-secondary cursor-pointer bg-surface"
                                />
                                <input
                                  type="text"
                                  value={colorHex}
                                  onChange={e => {
                                    colorHexTouched.current = true
                                    setColorHex(e.target.value)
                                  }}
                                  className={inputCls}
                                  placeholder="#000000"
                                  maxLength={7}
                                />
                              </div>
                            </div>
                            <div>
                              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                                {t('productForm.specs.volume')}
                              </label>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={volumeMl}
                                onChange={e => setVolumeMl(e.target.value)}
                                className={inputCls}
                                placeholder={t('productForm.specs.volumePlaceholder')}
                              />
                            </div>
                            <div>
                              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                                {t('productForm.specs.netWeight')}
                              </label>
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={netWeightGrams}
                                onChange={e => setNetWeightGrams(e.target.value)}
                                className={inputCls}
                                placeholder={t('productForm.specs.netWeightPlaceholder')}
                              />
                            </div>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
                            <Toggle id="fragile" checked={fragile} onChange={setFragile} label={t('productForm.specs.fragile')} />
                            <Toggle id="hazardous" checked={hazardous} onChange={setHazardous} label={t('productForm.specs.hazardous')} />
                            <Toggle id="flammable" checked={flammable} onChange={setFlammable} label={t('productForm.specs.flammable')} />
                            {hasInventory && (
                              <Toggle
                                id="perishable"
                                checked={perishable}
                                onChange={next => {
                                  if (!next && perishableBatchTotal > 0) {
                                    setConfirmUnperishable(true)
                                    return
                                  }
                                  setPerishable(next)
                                }}
                                label={t('productForm.specs.perishable')}
                              />
                            )}
                            {hasInventory && (
                              <Toggle
                                id="serialized"
                                checked={serialized}
                                onChange={next => {
                                  if (!next && serializedStockTotal > 0) {
                                    setConfirmUnSerialized(true)
                                    return
                                  }
                                  setSerialized(next)
                                }}
                                label={t('productForm.specs.serialized')}
                              />
                            )}
                          </div>

                          {showBootstrap &&
                            (() => {
                              const sku = (product?.sku || '')
                                .replace(/[^A-Z0-9]/gi, '')
                                .slice(0, 8)
                                .toUpperCase()
                              const autoSerial = () => generateSerialNumber(sku)
                              const keyOf = (g: BsGrain) => `${g.variant_id || ''}:${g.sub_variant_id || ''}`
                              // Read a grain's entry, materialising the lazy default when absent.
                              // Backfill the newer selected/assignQty fields for entries restored
                              // from a pre-change draft (they'd otherwise be undefined).
                              const entryOf = (g: BsGrain): BsEntry => {
                                const e = bsEntries[keyOf(g)]
                                if (!e) return _bsMakeEntry(g.qty)
                                return {
                                  ...e,
                                  selected: e.selected ?? true,
                                  assignQty: e.assignQty ?? g.qty,
                                }
                              }
                              const patchEntry = (g: BsGrain, patch: Partial<BsEntry>) => {
                                const key = keyOf(g)
                                setBsEntries(prev => {
                                  const base = prev[key] ?? _bsMakeEntry(g.qty)
                                  return { ...prev, [key]: { ...base, ...patch } }
                                })
                              }
                              const regenLot = (g: BsGrain) => {
                                patchEntry(g, { lot: generateLotNumber(sku) })
                              }
                              const updateSerial = (g: BsGrain, i: number, val: string) => {
                                const key = keyOf(g)
                                setBsEntries(prev => {
                                  const base = prev[key] ?? _bsMakeEntry(g.qty)
                                  const a = [...(base.serials || [])]
                                  a[i] = val
                                  return { ...prev, [key]: { ...base, serials: a } }
                                })
                              }
                              const generateAll = (g: BsGrain) => {
                                patchEntry(g, { serials: generateSerialRun(sku, bsSerialCount(g, entryOf(g).assignQty)) })
                              }
                              // A camera read takes the grain's next empty field.
                              const addCameraSerial = async (raw: string): Promise<string | null> => {
                                const code = raw.trim()
                                const g = bsGrains.find(x => keyOf(x) === serialCamera)
                                if (!g) return null
                                if (parseLabelUrl(code)) return t('productForm.bootstrap.productCode')
                                const taken = bsGrains.flatMap(x => entryOf(x).serials || [])
                                if (taken.some(s => s?.trim().toLowerCase() === code.toLowerCase())) return t('productForm.bootstrap.alreadyEntered', { code })
                                const entry = entryOf(g)
                                const slot = Array.from({ length: bsSerialCount(g, entry.assignQty) }, (_, n) => entry.serials?.[n]).findIndex(
                                  s => !s?.trim()
                                )
                                if (slot < 0) return t('productForm.bootstrap.allEntered')
                                updateSerial(g, slot, code)
                                return null
                              }
                              // Clamp an assignQty edit to [1, g.qty]; also trim serials to fit.
                              const setAssignQty = (g: BsGrain, raw: number) => {
                                const key = keyOf(g)
                                const clamped = Math.max(1, Math.min(g.qty, Math.floor(raw) || 1))
                                setBsEntries(prev => {
                                  const base = prev[key] ?? _bsMakeEntry(g.qty)
                                  const serials = (base.serials || []).slice(0, bsSerialCount(g, clamped))
                                  return { ...prev, [key]: { ...base, assignQty: clamped, serials } }
                                })
                              }
                              // Running total of units that will be tracked (selected grains).
                              const selectedTotal = bsGrains.reduce((s, g) => {
                                const e = entryOf(g)
                                return s + (e.selected === false ? 0 : e.assignQty)
                              }, 0)
                              return (
                                <div className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/5 p-4 space-y-4">
                                  <div>
                                    <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 uppercase tracking-wide">
                                      {t('productForm.bootstrap.title')}
                                    </p>
                                    <p className="text-xs text-foreground-secondary mt-0.5">
                                      {t('productForm.bootstrap.intro')}
                                    </p>
                                    <p className="text-xs text-foreground-muted mt-0.5">
                                      {t.rich('productForm.bootstrap.summary', {
                                        selected: selectedTotal,
                                        total: _bsStockTotal,
                                        plain: _bsStockTotal - selectedTotal,
                                        b: chunks => <span className="font-semibold">{chunks}</span>,
                                      })}
                                    </p>
                                  </div>

                                  {bsGrains.map(g => {
                                    const entry = entryOf(g)
                                    const serials = entry.serials || []
                                    const entered = serials.filter(Boolean).length
                                    const isSelected = entry.selected !== false
                                    const assignQty = entry.assignQty
                                    const serialCount = bsSerialCount(g, assignQty)
                                    return (
                                      <div
                                        key={keyOf(g)}
                                        className="rounded-lg border border-border-default bg-surface/60 p-3 space-y-3"
                                      >
                                        <div className="flex items-center justify-between gap-3">
                                          <label className="flex items-center gap-2 min-w-0">
                                            <input
                                              type="checkbox"
                                              checked={isSelected}
                                              onChange={e => patchEntry(g, { selected: e.target.checked })}
                                              className="h-4 w-4 rounded border-border-default text-secondary-600 focus:ring-secondary-500"
                                            />
                                            <span className="text-xs font-semibold text-foreground truncate" title={g.label}>
                                              {g.label}
                                            </span>
                                          </label>
                                          <div className="flex items-center gap-1.5 shrink-0">
                                            <input
                                              type="number"
                                              min={1}
                                              max={g.qty}
                                              disabled={!isSelected}
                                              value={assignQty}
                                              onChange={e => setAssignQty(g, Number(e.target.value))}
                                              className="field-compact w-16 border border-border-default bg-surface text-foreground text-xs text-end disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-secondary-500 focus:border-transparent"
                                            />
                                            <span className="text-xs text-foreground-muted">/ {g.qty}</span>
                                          </div>
                                        </div>

                                        {isSelected && _serializedPending && bsWriteOff(g, assignQty) > 0 && (
                                          <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2">
                                            <p className="text-xs text-foreground">
                                              {t.rich('productForm.bootstrap.writeOff', {
                                                step: g.qty_step ?? '',
                                                labelled: serialCount * (g.qty_step || 1),
                                                total: assignQty,
                                                count: bsWriteOff(g, assignQty),
                                                left: serialCount * (g.qty_step || 1),
                                                b: chunks => <strong>{chunks}</strong>,
                                              })}
                                            </p>
                                          </div>
                                        )}

                                        {isSelected && _perishablePending && (
                                          <div className="rounded-lg border border-orange-500/40 bg-orange-500/5 p-3">
                                            <p className="text-xs font-semibold text-orange-700 dark:text-orange-400 uppercase tracking-wide mb-3">
                                              {t('productForm.bootstrap.batchDetails')}
                                            </p>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                                              <div>
                                                <label className="block text-xs font-medium text-foreground-secondary mb-1.5">
                                                  {t('productForm.bootstrap.expiryDate')} <span className="text-red-500">*</span>
                                                </label>
                                                <DatePicker
                                                  value={entry.expiry}
                                                  onChange={v => patchEntry(g, { expiry: v })}
                                                />
                                              </div>
                                              <div>
                                                <label className="block text-xs font-medium text-foreground-secondary mb-1.5">
                                                  {t('productForm.bootstrap.manufactureDate')}
                                                </label>
                                                <DatePicker value={entry.mfg} onChange={v => patchEntry(g, { mfg: v })} />
                                              </div>
                                              <div>
                                                <label className="block text-xs font-medium text-foreground-secondary mb-1.5">
                                                  {t('productForm.bootstrap.lotNumber')}
                                                </label>
                                                <div className="flex gap-1">
                                                  <input
                                                    type="text"
                                                    className="field-compact border border-border-default bg-surface text-foreground flex-1 min-w-0 focus:outline-none focus:ring-2 focus:ring-secondary-500 focus:border-transparent"
                                                    value={entry.lot}
                                                    onChange={e => patchEntry(g, { lot: e.target.value })}
                                                  />
                                                  <button
                                                    type="button"
                                                    title={t('productForm.bootstrap.regenerate')}
                                                    onClick={() => regenLot(g)}
                                                    className="px-2 h-control-sm rounded border border-border-default bg-surface hover:bg-surface-elevated text-foreground-muted hover:text-foreground transition-colors text-xs"
                                                  >
                                                    ↺
                                                  </button>
                                                </div>
                                              </div>
                                              <div>
                                                <label className="block text-xs font-medium text-foreground-secondary mb-1.5">
                                                  {t('productForm.bootstrap.shelfLocation')}
                                                </label>
                                                <AdminSelect
                                                  id={`bs-location-${keyOf(g)}`}
                                                  value={entry.location}
                                                  onChange={v => patchEntry(g, { location: v })}
                                                  sm
                                                  options={[
                                                    { value: '', label: t('productForm.bootstrap.noLocation') },
                                                    ...bsShelfLocations.map(sl => ({
                                                      value: sl.id,
                                                      label: sl.display_code,
                                                    })),
                                                  ]}
                                                />
                                              </div>
                                            </div>
                                          </div>
                                        )}

                                        {isSelected && _serializedPending && (
                                          <div className="rounded-lg border border-blue-500/40 bg-blue-500/5 p-3">
                                            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                                              <div>
                                                <p className="text-xs font-semibold text-blue-700 dark:text-blue-400 uppercase tracking-wide">
                                                  {t('productForm.bootstrap.serialNumbers')}
                                                </p>
                                                <span className="text-xs text-foreground-muted">
                                                  {g.qty_step && g.qty_step !== 1
                                                    ? t('productForm.bootstrap.requiredPerStep', {
                                                        count: serialCount,
                                                        step: g.qty_step,
                                                      })
                                                    : t('productForm.bootstrap.required', { count: serialCount })}
                                                </span>
                                              </div>
                                              <div className="flex flex-wrap items-center gap-2">
                                                {entered === serialCount ? (
                                                  <span className="text-xs text-green-600 dark:text-green-400">
                                                    {t('productForm.bootstrap.enteredDone', { entered, count: serialCount })}
                                                  </span>
                                                ) : (
                                                  <span className="text-xs text-amber-600 dark:text-amber-400">
                                                    {t('productForm.bootstrap.entered', { entered, count: serialCount })}
                                                  </span>
                                                )}
                                                <button
                                                  type="button"
                                                  className="text-xs px-2 h-control-sm max-md:h-control whitespace-nowrap rounded border border-border-default bg-surface-elevated hover:bg-surface-hover text-foreground-secondary"
                                                  onClick={() => generateAll(g)}
                                                >
                                                  {t('productForm.bootstrap.generateAll')}
                                                </button>
                                                {isMobile && (
                                                  <button
                                                    type="button"
                                                    aria-label={t('productForm.bootstrap.scanWithCamera')}
                                                    title={t('productForm.bootstrap.scanWithCamera')}
                                                    className="inline-flex h-11 max-md:h-control w-11 max-md:w-control shrink-0 items-center justify-center rounded-lg border border-accent-500 text-accent-500"
                                                    onClick={() => setSerialCamera(keyOf(g))}
                                                  >
                                                    <ScanBarcode className="h-5 w-5" aria-hidden />
                                                  </button>
                                                )}
                                              </div>
                                            </div>
                                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-64 overflow-y-auto pe-1">
                                              {Array.from({ length: serialCount }, (_, n) => (
                                                <div key={n} className="flex gap-1">
                                                  <input
                                                    ref={el => {
                                                      bsSerialRefs.current[`${keyOf(g)}#${n}`] = el
                                                    }}
                                                    type="text"
                                                    placeholder={autoSerial()}
                                                    className="field-compact rounded border border-border-secondary bg-surface text-foreground font-mono text-xs flex-1 min-w-0 focus:outline-none focus:border-secondary-500"
                                                    value={serials[n] ?? ''}
                                                    onChange={e => updateSerial(g, n, e.target.value)}
                                                    onKeyDown={e => {
                                                      // A barcode scanner types the code then sends Enter — commit and
                                                      // jump to the next empty serial field (same for manual Enter).
                                                      if (e.key === 'Enter') {
                                                        e.preventDefault()
                                                        bsFocusNextSerial(`${keyOf(g)}#${n}`)
                                                      }
                                                    }}
                                                  />
                                                  <button
                                                    type="button"
                                                    title={t('productForm.bootstrap.autoGenerate')}
                                                    className="shrink-0 text-xs px-1.5 rounded border border-border-default bg-surface-elevated hover:bg-surface-hover text-foreground-secondary"
                                                    onClick={() => updateSerial(g, n, autoSerial())}
                                                  >
                                                    {t('productForm.fields.auto')}
                                                  </button>
                                                </div>
                                              ))}
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    )
                                  })}

                                  {bootstrapError && (
                                    <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/40 text-red-600 dark:text-red-400 text-xs">
                                      {bootstrapError}
                                    </div>
                                  )}
                                  <CameraScanDialog
                                    open={serialCamera !== null}
                                    onClose={() => setSerialCamera(null)}
                                    onCode={addCameraSerial}
                                    title={t('productForm.bootstrap.scanTitle')}
                                  />

                                </div>
                              )
                            })()}
                        </div>
                      </div>
                  </div>
                </div>
                <div data-pf-subtab="commercial" hidden={detailsTab !== 'commercial'} className="space-y-4">
                  <div className="border border-border-default rounded-xl overflow-hidden divide-y divide-border-default empty:hidden">
                      <ExtraFieldsGroup aiContext={productAiContext}
                        group="commercial"
                        product={product}
                        omit={hasReturns ? [] : ['return_window_days', 'replacement_policy']}
                      />
                  </div>
                  {/* Tax & Finance */}
                  <div className="md:col-span-2 border border-border-default rounded-xl overflow-hidden">
                    <div className="flex items-center px-4 h-11 bg-surface-secondary/50 text-sm font-semibold text-foreground">
                      <span>{t('productForm.commercial.taxFinance')}</span>
                    </div>
                    <div className="p-4 space-y-4 border-t border-border-default">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">{t('productForm.commercial.taxClass')}</label>
                          <AdminSelect
                            value={taxClass}
                            onChange={v => setTaxClass(v)}
                            className="w-full"
                            options={[
                              { value: 'standard', label: t('productForm.commercial.taxStandard') },
                              { value: 'reduced', label: t('productForm.commercial.taxReduced') },
                              { value: 'zero', label: t('productForm.commercial.taxZero') },
                              { value: 'exempt', label: t('productForm.commercial.taxExempt') },
                            ]}
                          />
                        </div>
                      </div>
                      {isIndia && (
                      <Toggle
                        id="inclusive_tax"
                        checked={inclusiveTax}
                        onChange={setInclusiveTax}
                        label={t('productForm.commercial.inclusiveTax')}
                      />
                      )}
                    </div>
                  </div>
                </div>
                <div data-pf-subtab="compliance" hidden={detailsTab !== 'compliance'} className="space-y-4">
                  <div className="border border-border-default rounded-xl overflow-hidden divide-y divide-border-default empty:hidden">
                      <ExtraFieldsGroup aiContext={productAiContext}
                        group="legal"
                        product={product}
                        note={t('productForm.compliance.declarationsNote')}
                      />
                      {/* Certifications & Standards */}
                      <div>
                        <div className="flex items-center px-4 h-10 bg-surface-secondary/30 text-sm font-medium text-foreground">
                          <span>{t('productForm.compliance.certificationsTitle')}</span>
                        </div>
                        <div className="p-4 space-y-4">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="sm:col-span-2">
                              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                                {t('productForm.compliance.certifications')}
                              </label>
                              <input
                                type="text"
                                value={certifications}
                                onChange={e => setCertifications(e.target.value)}
                                className={inputCls}
                                placeholder={t('productForm.compliance.certificationsPlaceholder')}
                              />
                            </div>
                            <div>
                              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                                {t('productForm.compliance.standard')}
                              </label>
                              <input
                                type="text"
                                value={complianceStandard}
                                onChange={e => setComplianceStandard(e.target.value)}
                                className={inputCls}
                                placeholder={t('productForm.compliance.standardExample')}
                              />
                            </div>
                            <div>
                              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                                {t('productForm.compliance.safetyRating')}
                              </label>
                              <input
                                type="text"
                                value={safetyRating}
                                onChange={e => setSafetyRating(e.target.value)}
                                className={inputCls}
                                placeholder={t('productForm.compliance.safetyExample')}
                              />
                            </div>
                            <div>
                              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                                {t('productForm.compliance.warrantyMonths')}
                              </label>
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={warrantyMonths}
                                onChange={e => setWarrantyMonths(e.target.value)}
                                className={inputCls}
                                placeholder={t('productForm.compliance.monthsExample')}
                              />
                            </div>
                            <div>
                              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                                {t('productForm.compliance.warrantyType')}
                              </label>
                              <AdminSelect
                                value={warrantyType}
                                onChange={setWarrantyType}
                                options={[
                                  { value: '', label: t('productForm.compliance.warrantyNone') },
                                  { value: 'manufacturer', label: t('productForm.compliance.warrantyManufacturer') },
                                  { value: 'seller', label: t('productForm.compliance.warrantySeller') },
                                ]}
                                placeholder={t('productForm.compliance.selectType')}
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                  </div>
                  {/* Identification & Compliance */}
                  <div className="md:col-span-2 border border-border-default rounded-xl overflow-hidden">
                    <div className="flex items-center px-4 h-11 bg-surface-secondary/50 text-sm font-semibold text-foreground">
                      <span>{t('productForm.compliance.identification')}</span>
                    </div>
                    <div className="p-4 space-y-4 border-t border-border-default">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {!hasVariants && (
                          <div>
                            <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                              {t('productForm.compliance.barcodeEan')}
                            </label>
                            <input
                              type="text"
                              value={barcode}
                              onChange={e => setBarcode(e.target.value)}
                              className={inputCls}
                              placeholder={t('productForm.compliance.barcodeExample')}
                            />
                          </div>
                        )}
                        {!hasVariants && (
                          <div>
                            <label className="mb-1.5 block text-xs font-medium text-foreground-secondary" /* i18n-ignore */>ISBN</label>
                            <input
                              type="text"
                              value={isbn}
                              onChange={e => setIsbn(e.target.value)}
                              className={inputCls}
                              placeholder={t('productForm.fields.forBooks')}
                            />
                          </div>
                        )}
                        {!hasVariants && (
                          <div>
                            <label className="mb-1.5 block text-xs font-medium text-foreground-secondary" /* i18n-ignore */>ASIN</label>
                            <input
                              type="text"
                              value={asin}
                              onChange={e => setAsin(e.target.value)}
                              className={inputCls}
                              placeholder={t('productForm.compliance.amazonReference')}
                            />
                          </div>
                        )}
                        {!hasVariants && (
                          <div>
                            <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                              {t('productForm.compliance.brandPartNumber')}
                            </label>
                            <input
                              type="text"
                              value={brandPartNumber}
                              onChange={e => setBrandPartNumber(e.target.value)}
                              className={inputCls}
                              placeholder={t('productForm.compliance.partNoPlaceholder')}
                            />
                          </div>
                        )}
                        <div>
                          <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                            {t('productForm.compliance.countryOfOrigin')}
                          </label>
                          <input
                            type="text"
                            maxLength={2}
                            value={countryOfOrigin}
                            onChange={e => setCountryOfOrigin(e.target.value.toUpperCase())}
                            className={inputCls}
                            placeholder="IN" /* i18n-ignore */
                          />
                          <p className="text-xs text-foreground-muted mt-1">{t('productForm.compliance.countryHint')}</p>
                        </div>
                        <div>
                          <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                            {t('productForm.compliance.shelfLife')}
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={shelfLifeDays}
                            onChange={e => setShelfLifeDays(e.target.value)}
                            className={inputCls}
                            placeholder={t('productForm.compliance.shelfLifeExample')}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                  {/* Age & Audience */}
                  <div className="md:col-span-2 border border-border-default rounded-xl overflow-hidden">
                    <div className="flex items-center px-4 h-11 bg-surface-secondary/50 text-sm font-semibold text-foreground">
                      <span>{t('productForm.audience.title')}</span>
                    </div>
                    <div className="p-4 space-y-4 border-t border-border-default">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">{t('productForm.audience.ageRange')}</label>
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min="0"
                              value={ageMin}
                              onChange={e => setAgeMin(e.target.value)}
                              placeholder={t('productForm.audience.min')}
                              className={inputCls}
                            />
                            <span className="text-foreground-muted text-sm">–</span>
                            <input
                              type="number"
                              min="0"
                              value={ageMax}
                              onChange={e => setAgeMax(e.target.value)}
                              placeholder={t('productForm.audience.max')}
                              className={inputCls}
                            />
                          </div>
                        </div>
                        <div>
                          <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">{t('productForm.audience.targetGender')}</label>
                          <AdminSelect
                            value={targetGender}
                            onChange={v => setTargetGender(v)}
                            className="w-full"
                            options={[
                              { value: '', label: t('productForm.audience.any') },
                              { value: 'male', label: t('productForm.audience.male') },
                              { value: 'female', label: t('productForm.audience.female') },
                              { value: 'unisex', label: t('productForm.audience.unisex') },
                            ]}
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                            {t.rich('productForm.audience.targetAudience', {
                              muted: chunks => <span className="text-foreground-muted">{chunks}</span>,
                            })}
                          </label>
                          <input
                            type="text"
                            value={targetAudience}
                            onChange={e => setTargetAudience(e.target.value)}
                            placeholder={t('productForm.audience.audienceExample')}
                            className={inputCls}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                <div data-pf-subtab="shipping" hidden={detailsTab !== 'shipping'} className="space-y-4">
                  <div className="border border-border-default rounded-xl overflow-hidden divide-y divide-border-default empty:hidden">
                      {!isDigital && <ExtraFieldsGroup aiContext={productAiContext} group="shipping" product={product} />}
                      {/* Condition & Lifecycle */}
                      <div>
                        <div className="flex items-center px-4 h-10 bg-surface-secondary/30 text-sm font-medium text-foreground">
                          <span>{t('productForm.lifecycle.title')}</span>
                        </div>
                        <div className="p-4 space-y-4">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                                {t('productForm.lifecycle.condition')}
                              </label>
                              <AdminSelect
                                value={condition}
                                onChange={setCondition}
                                options={[
                                  { value: 'new', label: t('productForm.lifecycle.new') },
                                  { value: 'refurbished', label: t('productForm.lifecycle.refurbished') },
                                  { value: 'used', label: t('productForm.lifecycle.used') },
                                  { value: 'open_box', label: t('productForm.lifecycle.openBox') },
                                ]}
                              />
                            </div>
                            <div>
                              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                                {t('productForm.lifecycle.sortOrder')}
                              </label>
                              <input
                                type="number"
                                step="1"
                                value={sortOrderVal}
                                onChange={e => setSortOrderVal(e.target.value)}
                                className={inputCls}
                                placeholder="0"
                              />
                              <p className="text-xs text-foreground-muted mt-1">{t('productForm.lifecycle.sortOrderHint')}</p>
                            </div>
                            <div>
                              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                                {t('productForm.lifecycle.launchDate')}
                              </label>
                              <DatePicker value={launchDate} onChange={setLaunchDate} />
                            </div>
                            <div>
                              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                                {t('productForm.lifecycle.discontinueDate')}
                              </label>
                              <DatePicker value={discontinueDate} onChange={setDiscontinueDate} />
                            </div>
                          </div>
                          {/* Cash on delivery is India's. */}
                          {isIndia && (
                            <Toggle
                              id="is_cod_allowed"
                              checked={isCodAllowed}
                              onChange={setIsCodAllowed}
                              label={t('productForm.lifecycle.codAllowed')}
                            />
                          )}
                        </div>
                      </div>
                      {/* Shipping & Logistics */}
                      <div>
                        <div className="flex items-center px-4 h-10 bg-surface-secondary/30 text-sm font-medium text-foreground">
                          <span>{t('productForm.logistics.title')}</span>
                        </div>
                        <div className="p-4 space-y-4">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                                {t('productForm.logistics.handlingDays')}
                              </label>
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={handlingDays}
                                onChange={e => setHandlingDays(e.target.value)}
                                className={inputCls}
                                placeholder="1"
                              />
                              <p className="text-xs text-foreground-muted mt-1">{t('productForm.logistics.handlingDaysHint')}</p>
                            </div>
                            <div>
                              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                                {t('productForm.logistics.shippingClass')}
                              </label>
                              <AdminSelect
                                value={shippingClass}
                                onChange={setShippingClass}
                                options={[
                                  { value: 'standard', label: t('productForm.logistics.standard') },
                                  { value: 'express', label: t('productForm.logistics.express') },
                                  { value: 'freight', label: t('productForm.logistics.freight') },
                                  { value: 'cold_chain', label: t('productForm.logistics.coldChain') },
                                ]}
                              />
                            </div>
                          </div>
                          <Toggle
                            id="is_oversized"
                            checked={isOversized}
                            onChange={setIsOversized}
                            label={t('productForm.logistics.oversized')}
                          />
                        </div>
                      </div>
                  </div>
                </div>
                <div data-pf-subtab="digital" hidden={detailsTab !== 'digital'} className="space-y-4">
                  <div className="border border-border-default rounded-xl overflow-hidden divide-y divide-border-default empty:hidden">
                      {isDigital && <ExtraFieldsGroup aiContext={productAiContext} group="digital" product={product} />}
                      {subscriptionsEnabled && isSubscription && (
                        <ExtraFieldsGroup aiContext={productAiContext}
                          group="subscription"
                          product={product}
                          omit={hasVariants ? ['subscription_price_ex_gst'] : []}
                        />
                      )}
                  </div>
                  {/* Digital & Subscription */}
                  <div className="md:col-span-2 border border-border-default rounded-xl overflow-hidden">
                    <div className="flex items-center px-4 h-11 bg-surface-secondary/50 text-sm font-semibold text-foreground">
                      <span>{t('productForm.digital.title')}</span>
                    </div>
                    <div className="p-4 space-y-4 border-t border-border-default">
                      <div className="flex flex-wrap gap-6 max-md:gap-4">
                        {digitalProductsEnabled && (
                          <Toggle
                            id="is_digital"
                            checked={isDigital}
                            onChange={handleDigitalToggle}
                            label={t('productForm.digital.digitalProduct')}
                          />
                        )}
                        <Toggle id="is_bundle" checked={isBundle} onChange={setIsBundle} label={t('productForm.digital.bundle')} />
                        {subscriptionsEnabled && (
                          <Toggle
                            id="is_subscription"
                            checked={isSubscription}
                            onChange={setIsSubscription}
                            label={t('productForm.digital.subscription')}
                          />
                        )}
                      </div>
                      {isDigital && !onlinePaymentReady && (
                        <Banner ok={false}>
                          {t.rich('productForm.digital.noOnlinePayment', {
                            link: chunks => (
                              <Link href={ap('/admin/settings/site-controls?tab=payments')} className="font-medium underline">
                                {chunks}
                              </Link>
                            ),
                          })}
                        </Banner>
                      )}
                      {isDigital && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-border-default">
                          <div>
                            <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">{t('productForm.digital.licenseType')}</label>
                            <input
                              type="text"
                              value={licenseType}
                              onChange={e => setLicenseType(e.target.value)}
                              placeholder={t('productForm.digital.licenseExample')}
                              className={inputCls}
                            />
                          </div>
                          <div>
                            <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">{t('productForm.digital.fileFormat')}</label>
                            <input
                              type="text"
                              value={fileFormat}
                              onChange={e => setFileFormat(e.target.value)}
                              placeholder={t('productForm.digital.fileFormatExample')}
                              className={inputCls}
                            />
                          </div>
                          <div>
                            <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                              {t.rich('productForm.digital.platforms', {
                                muted: chunks => <span className="text-foreground-muted">{chunks}</span>,
                              })}
                            </label>
                            <input
                              type="text"
                              value={platformCompatibility}
                              onChange={e => setPlatformCompatibility(e.target.value)}
                              placeholder={t('productForm.digital.platformsExample')}
                              className={inputCls}
                            />
                          </div>
                          {productId ? (
                            <DigitalFilesPanel productId={productId} draftId={isDraft ? draftId : null} />
                          ) : (
                            <p className="sm:col-span-2 text-xs text-foreground-muted">
                              {t('productForm.digital.saveFirst')}
                            </p>
                          )}
                        </div>
                      )}
                      {subscriptionsEnabled && isSubscription && (
                        <div className="pt-2 border-t border-border-default space-y-2">
                          <p className="text-xs font-medium text-foreground-secondary">{t('productForm.subscription.intervalsOffered')}</p>
                          <AdminSelect
                            ariaLabel={t('productForm.subscription.intervalsOffered')}
                            placeholder={
                              subscriptionIntervals.length === SUBSCRIPTION_INTERVALS.length
                                ? t('productForm.subscription.allAdded')
                                : t('productForm.subscription.addInterval')
                            }
                            value=""
                            options={intervalOptions.filter(o => !subscriptionIntervals.includes(o.value))}
                            disabled={subscriptionIntervals.length === SUBSCRIPTION_INTERVALS.length}
                            onChange={v => v && setSubscriptionIntervals(prev => (prev.includes(v) ? prev : [...prev, v]))}
                          />
                          {subscriptionIntervals.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {offeredIntervals.map(opt => (
                                <span
                                  key={opt.value}
                                  className="inline-flex items-center gap-1 rounded-full bg-accent-500/10 text-accent-500 px-2.5 py-1 text-xs font-medium"
                                >
                                  {opt.label}
                                  <button
                                    type="button"
                                    aria-label={t('productForm.subscription.removeInterval', { interval: opt.label })}
                                    onClick={() => setSubscriptionIntervals(prev => prev.filter(v => v !== opt.value))}
                                    className="hover:text-red-600"
                                  >
                                    ×
                                  </button>
                                </span>
                              ))}
                            </div>
                          )}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                            <div>
                              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                                {t('productForm.subscription.cycles')}
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={MAX_BILLING_CYCLES}
                                step={1}
                                value={totalCycles}
                                onChange={e => setTotalCycles(e.target.value)}
                                placeholder={t('productForm.subscription.untilCancelled')}
                                className={inputCls}
                              />
                              <p className="text-xs text-foreground-muted mt-1">
                                {t('productForm.subscription.cyclesHint')}
                              </p>
                            </div>
                            <div>
                              <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                                {t('productForm.subscription.minCycles')}
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={MAX_BILLING_CYCLES}
                                step={1}
                                value={minCycles}
                                onChange={e => setMinCycles(e.target.value)}
                                placeholder={t('productForm.subscription.noMinimum')}
                                className={inputCls}
                              />
                              <p className="text-xs text-foreground-muted mt-1">
                                {t('productForm.subscription.minCyclesHint')}
                              </p>
                            </div>
                            {cyclesError && <p className="sm:col-span-2 text-xs text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">{cyclesError}</p>}
                          </div>
                          <div className="pt-2">
                            <p className="text-xs font-medium text-foreground-muted mb-1">{t('productForm.subscription.prices')}</p>
                            {offeredIntervals.length === 0 ? (
                              <p className="text-xs text-foreground-muted">{t('productForm.subscription.addIntervalHint')}</p>
                            ) : (
                              <div className="overflow-x-auto rounded-md border border-border-default">
                                <table className="w-full text-xs" data-testid="subscription-prices">
                                  <thead className="bg-surface-secondary text-foreground-muted">
                                    <tr>
                                      <th className="text-start font-medium px-3 py-2">{t('productForm.subscription.item')}</th>
                                      <th className="text-end font-medium px-3 py-2">{t('productForm.subscription.oneTime')}</th>
                                      {offeredIntervals.map(o => (
                                        <th key={o.value} className="text-start font-medium px-3 py-2 whitespace-nowrap">
                                          {t('productForm.subscription.perCycle', { interval: o.label })}
                                        </th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {sellableItems.map(item => (
                                      <tr key={item.key} className="border-t border-border-default align-top">
                                        <td className="px-3 py-2">
                                          <div className="text-foreground">{item.name}</div>
                                          {item.sku && <div className="text-foreground-muted">{item.sku}</div>}
                                        </td>
                                        <td className="px-3 py-2 text-end tabular-nums text-foreground-secondary whitespace-nowrap">
                                          {item.oneTimePrice != null ? signedAmount(item.oneTimePrice, storeCurrency, 2) : '—'}
                                          <div>{unitWords.packPrice(soldIn(item), item.oneTimePrice)}</div>
                                        </td>
                                        {offeredIntervals.map(o => {
                                          const raw = item.subscriptionPrices[o.value] ?? ''
                                          const effective = raw.trim() !== '' ? raw : item.subscriptionPrice
                                          const err = subscriptionPriceError(raw)
                                          const hint = err ? null : subscriptionPriceHint(item.oneTimePrice, effective)
                                          // Typed for one piece, billed for what the shop sells it in.
                                          const priced = effective || item.oneTimePrice
                                          const packPrice = err ? null : unitWords.packPrice(soldIn(item), priced)
                                          const perCycle = packPrice ? sellingUnitPrice(Number(priced), soldIn(item)?.factor) : effective
                                          const tooMuch = packPrice && subscriptionPriceError(perCycle)
                                          const perMonth =
                                            err || !isSubscriptionInterval(o.value)
                                              ? null
                                              : monthlyEquivalentLabel(o.value, effective && perCycle)
                                          const fallback =
                                            item.subscriptionPrice ||
                                            (item.oneTimePrice != null ? item.oneTimePrice.toFixed(2) : '')
                                          return (
                                            <td key={o.value} className="px-3 py-2">
                                              <input
                                                type="number"
                                                min="0"
                                                max={MAX_CYCLE_AMOUNT_INR}
                                                step="0.01"
                                                inputMode="decimal"
                                                aria-label={t('productForm.subscription.priceFor', { interval: o.label, name: item.name })}
                                                aria-invalid={!!err}
                                                value={raw}
                                                placeholder={fallback}
                                                onChange={e => setSellableIntervalPrice(item, o.value, e.target.value)}
                                                className={`${inputCls} !w-28 ${err ? 'border-red-500' : ''}`}
                                              />
                                              {err && <div className="text-red-600 dark:text-red-400 mt-0.5 [overflow-wrap:anywhere]">{err}</div>}
                                              {packPrice && <div className="mt-0.5 whitespace-nowrap font-medium text-foreground">{packPrice}</div>}
                                              {tooMuch && <div className="text-red-600 dark:text-red-400 mt-0.5 [overflow-wrap:anywhere]">{tooMuch}</div>}
                                              {(hint || perMonth) && (
                                                <div className="mt-0.5 space-x-1 rtl:space-x-reverse whitespace-nowrap">
                                                  {perMonth && <span className="text-foreground-muted">{perMonth}</span>}
                                                  {hint && (
                                                    <span
                                                      className={
                                                        hint.endsWith('less')
                                                          ? 'text-green-700 dark:text-green-400'
                                                          : 'text-amber-700 dark:text-amber-400'
                                                      }
                                                    >
                                                      {hint}
                                                    </span>
                                                  )}
                                                </div>
                                              )}
                                            </td>
                                          )
                                        })}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                            {subscriptionPricesError && (
                              <p className="text-xs text-red-600 dark:text-red-400 mt-1 [overflow-wrap:anywhere]">{subscriptionPricesError}</p>
                            )}
                            <p className="text-xs text-foreground-muted mt-1">
                              {isIndia
                                ? t('productForm.subscription.pricesHint', { max: fmt.number(MAX_CYCLE_AMOUNT_INR) })
                                : tk('abroad.subscriptionPricesHint', { max: fmt.money(MAX_CYCLE_AMOUNT_INR, { fractionDigits: 0 }) })}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                <div data-pf-subtab="faqs" hidden={detailsTab !== 'faqs'} className="space-y-4">
                  <FaqEditor
                  aiContext={productAiContext}
                  aiDetails={() =>
                    [
                      description,
                      specifications.filter(x => x.key && x.value).map(x => `${x.key}: ${x.value}`).join('; '),
                      (formRef.current?.elements.namedItem('short_description') as HTMLTextAreaElement | null)?.value,
                    ]
                      .filter(Boolean)
                      .join('\n')
                  }
                    initial={initialFaqs}
                    disabled={lock.readOnly}
                    onChange={() => {
                      userEditedRef.current = true
                      dirtyRef.current = true
                      if (isDraft) void serverSaveNowRef.current()
                    }}
                  />
                </div>
                <div data-pf-subtab="internal" hidden={detailsTab !== 'internal'} className="space-y-4">
                  <div className="border border-border-default rounded-xl overflow-hidden divide-y divide-border-default">
                    <ExtraFieldsGroup aiContext={productAiContext} group="internal" product={product} />
                  </div>
                </div>
              </div>
              </div>
            </section>
          </div>
          <div data-pf-tab="channels" role="tabpanel" hidden={shownTab !== 'channels'}>
            <ChannelsTab
              productId={productId ?? null}
              active={shownTab === 'channels'}
              refreshKey={channelCheckKey}
              standardAttributes={standardAttrs}
              onAttributeChange={(key, value) => {
                setStandardAttrs(a => {
                  const next = { ...a }
                  if (value) next[key] = value
                  else delete next[key]
                  return next
                })
                channelsTyped()
              }}
              variantAxis={variantAxis}
              subVariantAxis={subVariantAxis}
              onVariantAxisChange={v => {
                setVariantAxis(v)
                channelsTyped()
              }}
              onSubVariantAxisChange={v => {
                setSubVariantAxis(v)
                channelsTyped()
              }}
              hasVariants={hasVariants}
              hasSubVariants={subVariantParents.length > 0}
              variantLabel={variantTypeLabel}
              subVariantLabel={subVariantTypeLabel}
              categoryNames={categoryPath}
              getField={readNamedField}
              setField={writeNamedField}
              goToTab={place => pickTab(channelPlaceTab(place))}
            />
          </div>
          <div data-pf-tab="seo" role="tabpanel" hidden={shownTab !== 'seo'}>
            <section className="space-y-4 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
              {/* SEO */}
              <div className="md:col-span-2 border border-border-default rounded-xl overflow-hidden">
                <div className="flex items-center px-4 h-11 bg-surface-secondary/50 text-sm font-semibold text-foreground">
                  <span>{t('productForm.seo.title')}</span>
                </div>
                <div className="p-4 space-y-4 border-t border-border-default">
                  <div>
                    <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-foreground-secondary">
                      <span>{t('productForm.seo.metaTitle')}</span>
                      <span className={metaTitle.length > 160 ? 'text-red-500' : 'text-foreground-muted'}>
                        {metaTitle.length}/160
                      </span>
                    </label>
                    <AIEnrichButton
                      fieldLabel="SEO meta title"
                      value={metaTitle}
                      onChange={setMetaTitle}
                      scope="products:write"
                      maxLength={160}
                      write
                      context={`SEO page title for the product "${productName}", ideally under 60 characters. ${description.replace(/<[^>]+>/g, ' ').slice(0, 300)}`}
                    >
                      <input
                        type="text"
                        maxLength={160}
                        value={metaTitle}
                        onChange={e => setMetaTitle(e.target.value)}
                        placeholder={t('productForm.seo.metaTitlePlaceholder')}
                        className={`${inputCls} pe-8`}
                      />
                    </AIEnrichButton>
                  </div>
                  <div>
                    <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-foreground-secondary">
                      <span>{t('productForm.seo.metaDescription')}</span>
                      <span className={metaDescription.length > 320 ? 'text-red-500' : 'text-foreground-muted'}>
                        {metaDescription.length}/320
                      </span>
                    </label>
                    <AIEnrichButton
                      fieldLabel="SEO meta description"
                      value={metaDescription}
                      onChange={setMetaDescription}
                      scope="products:write"
                      maxLength={320}
                      multiline
                      write
                      context={`Search-result description for the product "${productName}", ideally about 155 characters. ${description.replace(/<[^>]+>/g, ' ').slice(0, 600)}`}
                    >
                      <textarea
                        maxLength={320}
                        rows={3}
                        value={metaDescription}
                        onChange={e => setMetaDescription(e.target.value)}
                        placeholder={t('productForm.seo.metaDescriptionPlaceholder')}
                        className={`${inputCls} resize-none pe-8`}
                      />
                    </AIEnrichButton>
                  </div>
                  <Toggle
                    id="is_searchable"
                    checked={isSearchable}
                    onChange={setIsSearchable}
                    label={t('productForm.seo.searchable')}
                  />
                </div>
                <div className="border-t border-border-default">
                  <ExtraFieldsGroup aiContext={productAiContext} group="seo" product={product} />
                </div>
              </div>
              <AiInsightsPanel product={product} />
            </section>
          </div>
          <div data-pf-tab="variants" role="tabpanel" hidden={shownTab !== 'variants'}>
            {variantGalleryOpen && (
              <GalleryPicker
                mode="multi"
                maxSelect={Math.max(0, 5 - (variantImagesMap[variantPopupId || '']?.length || 0))}
                onClose={() => setVariantGalleryOpen(false)}
                onConfirm={addVariantImagesFromGallery}
              />
            )}
            {hasVariants && (
              <div className="space-y-4">
                {/* Toolbar: differentiator + jump-to + add variant (flat row, not a card) */}
                <div className="flex flex-wrap items-center gap-2">
                  {groups[0] && (
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-foreground-muted">{t('productForm.variantList.differentiator')}</span>
                      <input
                        type="text"
                        value={groups[0].variant_type}
                        onChange={e => updateGroupVariantType(groups[0].pricing_type, e.target.value)}
                        className="field-compact h-control-sm border border-border-secondary bg-surface text-foreground text-sm focus:ring-1 focus:ring-accent-500 focus:border-transparent w-36"
                        placeholder={t('productForm.variantList.differentiatorExample')}
                      />
                    </div>
                  )}
                  {activeVariants.length > 1 && (
                    <>
                      <span className="ms-2 me-0.5 text-xs text-foreground-muted">{t('productForm.variantList.jumpTo')}</span>
                      {activeVariants.map(v => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => {
                            focusVariant(v.id)
                            document
                              .querySelector(`[data-variant-card="${v.id}"]`)
                              ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                          }}
                          title={v.variant_name || v.sku || undefined}
                          className="control-sm min-w-0 max-w-full border border-border-default text-foreground-secondary hover:bg-surface-secondary hover:text-foreground"
                        >
                          <span className="truncate">{v.variant_name || v.sku || t('productForm.variantList.untitled')}</span>
                        </button>
                      ))}
                    </>
                  )}
                  <div className="ms-auto">
                    <button
                      type="button"
                      onClick={() => {
                        const g = groups[0]
                        if (g) addVariantToGroup(g.pricing_type, g.unit)
                        else addGroup('unit')
                      }}
                      className="control-sm border border-accent-500/40 text-accent-500 hover:bg-accent-500/10 font-medium"
                    >
                      {t('productForm.variantList.add')}
                    </button>
                  </div>
                </div>

                {groups.length === 0 && (
                  <div className="rounded-xl border border-dashed border-border-secondary p-6 max-md:p-4 text-center">
                    <p className="text-sm text-foreground-muted">{t('productForm.variantList.none')}</p>
                  </div>
                )}
                {groups.map(group => {
                  const groupVariants = variants.filter(v => v.pricing_type === group.pricing_type && !v._isDeleted)
                  const allGroupVariants = variants.filter(v => v.pricing_type === group.pricing_type)

                  return (
                    <React.Fragment key={group.pricing_type}>
                        {/* Mobile cards */}
                        <div className="md:hidden space-y-3">
                          {groupVariants.map(variant => {
                            const index = variants.indexOf(variant)
                            const perUnit = null
                            return (
                              <div
                                key={variant.id || index}
                                className="border border-border-default rounded-lg p-3 space-y-3 bg-surface"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-medium text-foreground-muted uppercase">{t('productForm.variantList.variant')}</span>
                                  {variant.is_active === false && <Badge tone="muted">{tc('status.inactive')}</Badge>}
                                  <span className="ms-auto">
                                    <Toggle
                                      size="sm"
                                      checked={variant.is_active !== false}
                                      onChange={on => updateVariant(index, 'is_active', on)}
                                      label={tc('status.active')}
                                    />
                                  </span>
                                  {groupVariants.length > 1 && (
                                    <IconButton
                                      size="sm"
                                      variant="danger"
                                      icon={Trash2}
                                      label={tc('actions.remove')}
                                      onClick={() => removeVariant(index)}
                                    />
                                  )}
                                </div>
                                {unitsLine(variant, () => setUnitsOpenId(id => (id === variant.id ? null : variant.id!)), unitsOpenId === variant.id)}
                                {isMobile && <div hidden={unitsOpenId !== variant.id}>{variantUnitsPart(variant)}</div>}

                                <div>
                                  <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                                    {t('productForm.fields.nameRequired')}
                                  </label>
                                  <input
                                    type="text"
                                    value={variant.variant_name}
                                    onChange={e => updateVariant(index, 'variant_name', e.target.value)}
                                    className={inputCls}
                                    placeholder={t('productForm.variantList.mobileNameExample')}
                                    required
                                  />
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                  {variant.sub_variant_type_on ? (
                                    <>
                                      <div className="col-span-2 rounded-lg border border-dashed border-border-secondary bg-surface-secondary/40 p-2.5">
                                        <p className="text-xs text-foreground-secondary">
                                          {t('productForm.variantList.pricingBySubVariantsMobile')}
                                        </p>
                                      </div>
                                      <div>
                                        <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                                          {t('productForm.fields.stockFromSubVariants')}
                                        </label>
                                        <input
                                          type="number"
                                          value={sumSubVariantStock(subVariantsMap[variant.id || ''])}
                                          readOnly
                                          className={`${inputCls} bg-surface-secondary text-foreground-muted cursor-not-allowed`}
                                          placeholder="0"
                                        />
                                      </div>
                                      <div>
                                        <label className="mb-1 block text-xs font-medium text-foreground-secondary" /* i18n-ignore */>
                                          MPN
                                        </label>
                                        <input
                                          type="text"
                                          value={variant.mpn}
                                          onChange={e => updateVariant(index, 'mpn', e.target.value)}
                                          className={inputCls}
                                          placeholder={t('productForm.fields.partNo')}
                                        />
                                      </div>
                                    </>
                                  ) : (
                                    <>
                                      <div>
                                        <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                                          {isIndia ? t('productForm.fields.mrpExGstRequired') : tk('abroad.listPriceRequired')}
                                        </label>
                                        <input
                                          type="number"
                                          step="0.01"
                                          min="0"
                                          value={variant.mrp_ex_gst}
                                          onChange={e => {
                                            const v = e.target.value
                                            const updated = [...variants]
                                            updated[index] = { ...updated[index], mrp_ex_gst: v }
                                            const newMrpIncl = v ? exToIncl(v, gstRate) : ''
                                            updated[index].mrp = newMrpIncl
                                            const mrpExN = parseFloat(v)
                                            const disc = parseFloat(discountPct || '0')
                                            updated[index].discount_pct = discountPct || '0'
                                            if (!isNaN(mrpExN) && mrpExN > 0 && !isNaN(disc)) {
                                              const newPriceEx = parseFloat(
                                                (mrpExN * (1 - disc / 100)).toFixed(2)
                                              ).toString()
                                              const newPriceIncl = exToIncl(newPriceEx, gstRate)
                                              updated[index].price_ex_gst = newPriceEx
                                              updated[index].price = newPriceIncl
                                            } else {
                                              updated[index].price_ex_gst = ''
                                              updated[index].price = ''
                                            }
                                            setVariants(updated)
                                          }}
                                          className={inputCls}
                                          placeholder={t('productForm.fields.fromCatalog')}
                                        />
                                      </div>
                                      <div>
                                        <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                                          {t('productForm.fields.discountPct')}
                                        </label>
                                        <input
                                          type="number"
                                          step="0.01"
                                          min="0"
                                          max="100"
                                          readOnly
                                          value={discountPct || '0'}
                                          className={`${inputCls} bg-surface-secondary text-foreground-muted cursor-not-allowed`}
                                        />
                                      </div>
                                      <div>
                                        <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                                          {isIndia ? t('productForm.fields.sellingPriceInclGstRequired') : tk('abroad.priceRequired')}
                                        </label>
                                        <input
                                          type="number"
                                          step="0.01"
                                          min="0"
                                          value={variant.price}
                                          readOnly
                                          className={`${inputCls} bg-surface-secondary text-foreground-muted cursor-not-allowed`}
                                          placeholder={t('productForm.fields.autoCalculated')}
                                          required
                                        />
                                        {perUnit && (
                                          <p className="text-xs text-accent-500 mt-0.5">
                                            {perUnit}
                                          </p>
                                        )}
                                      </div>
                                      {isIndia && (
                                      <>
                                      <div>
                                        <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                                          {t('productForm.fields.mrpInclGst')}
                                        </label>
                                        <input
                                          type="number"
                                          step="0.01"
                                          min="0"
                                          value={variant.mrp}
                                          readOnly
                                          className={`${inputCls} bg-surface-secondary text-foreground-muted cursor-not-allowed`}
                                          placeholder={t('productForm.fields.autoCalculated')}
                                        />
                                      </div>
                                      <div>
                                        <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                                          {t('productForm.fields.sellingPriceExGst')}
                                        </label>
                                        <input
                                          type="number"
                                          step="0.01"
                                          min="0"
                                          value={variant.price_ex_gst}
                                          readOnly
                                          className={`${inputCls} bg-surface-secondary text-foreground-muted cursor-not-allowed`}
                                          placeholder={t('productForm.fields.autoCalculated')}
                                        />
                                      </div>
                                      </>
                                      )}
                                      <div>
                                        <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                                          {variant.sub_variant_type_on
                                            ? t('productForm.fields.stockFromSubVariants')
                                            : t('productForm.fields.stockStatusRequired')}
                                        </label>
                                        {variant.sub_variant_type_on ? (
                                          <input
                                            type="text"
                                            value={
                                              sumSubVariantStock(subVariantsMap[variant.id || '']) > 0
                                                ? t('productForm.stock.inStock')
                                                : t('productForm.stock.outOfStock')
                                            }
                                            readOnly
                                            className={`${inputCls} bg-surface-secondary text-foreground-muted cursor-not-allowed`}
                                          />
                                        ) : (
                                          <AdminSelect
                                            value={variant.stock_status}
                                            onChange={v => updateVariant(index, 'stock_status', v)}
                                            options={stockOptions}
                                          />
                                        )}
                                      </div>
                                      <div>
                                        <label className="mb-1 block text-xs font-medium text-foreground-secondary" /* i18n-ignore */>
                                          MPN
                                        </label>
                                        <input
                                          type="text"
                                          value={variant.mpn}
                                          onChange={e => updateVariant(index, 'mpn', e.target.value)}
                                          className={inputCls}
                                          placeholder={t('productForm.fields.partNo')}
                                        />
                                      </div>
                                    </>
                                  )}
                                </div>
                                <div>
                                  <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                                    {t('productForm.fields.gtinBarcode')}
                                  </label>
                                  <input
                                    type="text"
                                    value={variant.gtin}
                                    onChange={e => updateVariant(index, 'gtin', e.target.value)}
                                    className={inputCls}
                                    placeholder={t('productForm.fields.barcode')}
                                  />
                                </div>
                                <div>
                                  <label className="mb-1 block text-xs font-medium text-foreground-secondary" /* i18n-ignore */>
                                    Amazon ASIN
                                  </label>
                                  <input
                                    type="text"
                                    value={variant.asin}
                                    onChange={e => updateVariant(index, 'asin', e.target.value)}
                                    className={inputCls}
                                    placeholder={t('productForm.fields.asinExample')}
                                  />
                                </div>
                                <div>
                                  <label className="mb-1 block text-xs font-medium text-foreground-secondary" /* i18n-ignore */>
                                    ISBN
                                  </label>
                                  <input
                                    type="text"
                                    value={variant.isbn}
                                    onChange={e => updateVariant(index, 'isbn', e.target.value)}
                                    className={inputCls}
                                    placeholder={t('productForm.fields.forBooks')}
                                  />
                                </div>
                                <div>
                                  <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                                    {t('productForm.fields.extraDeliveryDays')}
                                  </label>
                                  <input
                                    type="number"
                                    step="1"
                                    min="0"
                                    max="365"
                                    value={variant.extra_delivery_days ?? ''}
                                    onChange={e => updateVariant(index, 'extra_delivery_days', e.target.value)}
                                    className={inputCls}
                                    placeholder={t('productForm.fields.extraDeliveryNone')}
                                  />
                                </div>
                                <div>
                                  <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                                    {signLabel(t('productForm.fields.extraDeliveryCharge'), storeCurrency)}
                                  </label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={variant.extra_delivery_charge ?? ''}
                                    onChange={e => updateVariant(index, 'extra_delivery_charge', e.target.value)}
                                    className={inputCls}
                                    placeholder={t('productForm.fields.extraDeliveryNone')}
                                  />
                                </div>
                                {!variant.sub_variant_type_on && (
                                  <>
                                    <div>
                                      <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                                        {t('productForm.fields.weightPerPiece')}
                                      </label>
                                      <input
                                        type="number"
                                        step="1"
                                        min="1"
                                        value={variant.weight_grams}
                                        onChange={e => updateVariant(index, 'weight_grams', e.target.value)}
                                        className={inputCls}
                                        placeholder={t('productForm.fields.weightExample')}
                                      />
                                      {(variant.package_type || 'flat_poly_auto') === 'flat_poly_auto' &&
                                        parseFloat(variant.weight_grams) > 2000 && (
                                          <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                                            {t('productForm.fields.corrugatedHint')}
                                          </p>
                                        )}
                                    </div>
                                    <div>
                                      <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                                        {t('productForm.fields.packageType')}
                                      </label>
                                      <AdminSelect
                                        value={variant.package_type || 'flat_poly_auto'}
                                        onChange={val => updateVariant(index, 'package_type', val)}
                                        options={packageTypeOptions}
                                        compact
                                      />
                                    </div>
                                    {['drill_bit_tube', 'drill_bit_set_case', 'corrugated_box', 'long_tube'].includes(
                                      variant.package_type || 'flat_poly_auto'
                                    ) && (
                                      <div>
                                        <label className="mb-1 block text-xs font-medium text-foreground-secondary">
                                          {t('productForm.fields.dimensionsPerPiece')}
                                        </label>
                                        <div className="grid grid-cols-3 gap-1">
                                          <input
                                            type="number"
                                            step="0.1"
                                            min="0"
                                            value={variant.length_cm}
                                            onChange={e => updateVariant(index, 'length_cm', e.target.value)}
                                            className={inputCls}
                                            placeholder="L"
                                          />
                                          <input
                                            type="number"
                                            step="0.1"
                                            min="0"
                                            value={variant.breadth_cm}
                                            onChange={e => updateVariant(index, 'breadth_cm', e.target.value)}
                                            className={inputCls}
                                            placeholder="B"
                                          />
                                          <input
                                            type="number"
                                            step="0.1"
                                            min="0"
                                            value={variant.height_cm}
                                            onChange={e => updateVariant(index, 'height_cm', e.target.value)}
                                            className={inputCls}
                                            placeholder="H"
                                          />
                                        </div>
                                      </div>
                                    )}
                                  </>
                                )}
                                <div className="pt-2 border-t border-border-default space-y-2">
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const updated = [...variants]
                                        const row = { ...updated[index] }
                                        row.sub_variant_type_on = !row.sub_variant_type_on
                                        if (row.sub_variant_type_on) row.use_own_images = true
                                        updated[index] = row
                                        setVariants(updated)
                                      }}
                                      className={`relative max-md:hit-44 inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${variant.sub_variant_type_on ? 'bg-accent-500' : 'bg-border-secondary'}`}
                                      role="switch"
                                      aria-checked={variant.sub_variant_type_on}
                                    >
                                      <span
                                        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${variant.sub_variant_type_on ? 'translate-x-4 rtl:-translate-x-4' : 'translate-x-0'}`}
                                      />
                                    </button>
                                    <span className="text-xs font-medium text-foreground-secondary">
                                      {t('productForm.fields.hasSubVariants')}
                                    </span>
                                  </div>
                                  {variant.sub_variant_type_on && (
                                    <div className="flex items-center gap-2 ps-11">
                                      <span className="text-xs text-foreground-muted">{t('productForm.fields.label')}</span>
                                      <input
                                        type="text"
                                        value={variant.sub_variant_type}
                                        onChange={e => updateVariant(index, 'sub_variant_type', e.target.value)}
                                        className="w-32 field-xs border border-border-secondary bg-surface text-foreground focus:ring-2 focus:ring-accent-500 focus:border-transparent text-xs"
                                        placeholder={t('productForm.fields.subTypeExample')}
                                      />
                                    </div>
                                  )}
                                </div>
                                {(variant.sku || variantAutoSku(variant)) && (
                                  <div className="text-xs font-mono text-foreground-muted">
                                    SKU: <Ltr>{variant.sku || variantAutoSku(variant)}</Ltr>
                                  </div>
                                )}
                              </div>
                            )
                          })}
                        </div>

                        {/* Desktop: one card per variant, details inline */}
                        <div className="hidden md:block space-y-4">
                          {groupVariants.map(variant => {
                            const index = variants.indexOf(variant)
                            const pos = activeVariants.indexOf(variant)
                            const stockLabel = variant.sub_variant_type_on
                              ? sumSubVariantStock(subVariantsMap[variant.id || '']) > 0
                                ? 'In Stock'
                                : 'Out of Stock'
                              : variant.stock_status || 'In Stock'
                            return (
                              <div
                                key={variant.id || index}
                                data-variant-card={variant.id || undefined}
                                className="scroll-mt-24 rounded-xl border border-border-default bg-surface-elevated shadow-sm"
                                onFocusCapture={() => focusVariant(variant.id)}
                                onPointerDownCapture={() => focusVariant(variant.id)}
                              >
                                <div className="flex flex-wrap items-center gap-2 rounded-t-xl border-b border-border-default bg-surface-secondary/40 px-4 py-2.5">
                                  <span className="min-w-0 truncate text-sm font-semibold text-foreground" title={variant.variant_name || undefined}>
                                    {variant.variant_name || t('productForm.variantList.untitled')}
                                  </span>
                                  <span className="min-w-0 font-mono text-xs text-foreground-muted [overflow-wrap:anywhere]">{variant.sku || variantAutoSku(variant)}</span>
                                  <Badge tone={stockLabel === 'Out of Stock' ? 'red' : stockLabel === 'Low Stock' ? 'amber' : 'green'}>
                                    {stockText(stockLabel)}
                                  </Badge>
                                  {variant.is_active === false && <Badge tone="muted">{tc('status.inactive')}</Badge>}
                                  <span className="ms-auto text-xs tabular-nums text-foreground-muted">
                                    {t('productForm.variantList.position', { position: pos + 1, total: activeVariants.length })}
                                  </span>
                                  <Toggle
                                    size="sm"
                                    checked={variant.is_active !== false}
                                    onChange={on => updateVariant(index, 'is_active', on)}
                                    label={tc('status.active')}
                                  />
                                  {allGroupVariants.filter(v => !v._isDeleted).length > 1 && (
                                    <IconButton
                                      size="sm"
                                      variant="danger"
                                      icon={Trash2}
                                      label={tc('actions.remove')}
                                      onClick={() => removeVariant(index)}
                                    />
                                  )}
                                  {unitsLine(variant, () => goToUnits(variant.id!))}
                                </div>
                                <div className="grid grid-cols-2 gap-3 p-4 lg:grid-cols-4 xl:grid-cols-8">
                              <div>
                                <label className="mb-1 block text-xs font-medium text-foreground-secondary truncate">{t('productForm.fields.nameRequired')}</label>
                                <input
                                  type="text"
                                  value={variant.variant_name}
                                  onChange={e => updateVariant(index, 'variant_name', e.target.value)}
                                  className="w-full field-compact border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent text-sm"
                                  placeholder={t('productForm.variantList.nameExample')}
                                  required
                                />
                              </div>
                              <div>
                                <label className="mb-1 block text-xs font-medium text-foreground-secondary whitespace-nowrap" /* i18n-ignore */>SKU</label>
                                <input
                                  type="text"
                                  value={variant.sku || variantAutoSku(variant)}
                                  onChange={e => updateVariant(index, 'sku', e.target.value.toUpperCase())}
                                  className="w-full field-compact border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent text-sm"
                                  placeholder={t('productForm.fields.auto')}
                                />
                              </div>
                                  {variant.sub_variant_type_on ? (
                                    <p className="col-span-2 self-end pb-2 text-xs italic text-foreground-muted lg:col-span-4 xl:col-span-5">
                                      {t('productForm.variantList.pricingBySubVariants')}
                                    </p>
                                  ) : (
                                    <>
                                      <div>
                                        <label className="mb-1 block text-xs font-medium text-foreground-secondary truncate">{isIndia ? t('productForm.fields.mrpExGstRequired') : tk('abroad.listPriceRequired')}</label>
                                        <input
                                          type="number"
                                          step="0.01"
                                          min="0"
                                          value={variant.mrp_ex_gst}
                                          onChange={e => {
                                            const v = e.target.value
                                            const updated = [...variants]
                                            updated[index] = { ...updated[index], mrp_ex_gst: v }
                                            const newMrpIncl = v ? exToIncl(v, gstRate) : ''
                                            updated[index].mrp = newMrpIncl
                                            const mrpExN = parseFloat(v)
                                            const disc = parseFloat(discountPct || '0')
                                            updated[index].discount_pct = discountPct || '0'
                                            if (!isNaN(mrpExN) && mrpExN > 0 && !isNaN(disc)) {
                                              const newPriceEx = parseFloat(
                                                (mrpExN * (1 - disc / 100)).toFixed(2)
                                              ).toString()
                                              const newPriceIncl = exToIncl(newPriceEx, gstRate)
                                              updated[index].price_ex_gst = newPriceEx
                                              updated[index].price = newPriceIncl
                                            } else {
                                              updated[index].price_ex_gst = ''
                                              updated[index].price = ''
                                            }
                                            setVariants(updated)
                                          }}
                                          className="w-full field-compact border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:ring-2 focus:ring-accent-500 focus:border-transparent text-sm"
                                          placeholder={t('productForm.fields.fromCatalog')}
                                        />
                                      </div>
                                      <div>
                                        <label className="mb-1 block text-xs font-medium text-foreground-secondary truncate">{t('productForm.fields.discShort')}</label>
                                        <input
                                          type="number"
                                          step="0.01"
                                          min="0"
                                          max="100"
                                          readOnly
                                          value={discountPct || '0'}
                                          className="w-full field-compact border border-border-secondary bg-surface-secondary text-foreground-muted cursor-not-allowed text-sm"
                                        />
                                      </div>
                                      {isIndia && (
                                      <div>
                                        <label className="mb-1 block text-xs font-medium text-foreground-secondary truncate">{t('productForm.fields.mrpIncl')}</label>
                                        <input
                                          type="number"
                                          step="0.01"
                                          min="0"
                                          value={variant.mrp}
                                          readOnly
                                          className="w-full field-compact border border-border-secondary bg-surface-secondary text-foreground-muted cursor-not-allowed text-sm"
                                          placeholder={t('productForm.fields.auto')}
                                        />
                                      </div>
                                      )}
                                      <div>
                                        <label className="mb-1 block text-xs font-medium text-foreground-secondary truncate">{isIndia ? t('productForm.fields.priceInclRequired') : tk('abroad.priceRequired')}</label>
                                        <input
                                          type="number"
                                          step="0.01"
                                          min="0"
                                          value={variant.price}
                                          readOnly
                                          className="w-full field-compact border border-border-secondary bg-surface-secondary text-foreground-muted cursor-not-allowed text-sm"
                                          placeholder={t('productForm.fields.auto')}
                                          required
                                        />
                                      </div>
                                      {isIndia && (
                                      <div>
                                        <label className="mb-1 block text-xs font-medium text-foreground-secondary truncate">{t('productForm.fields.priceEx')}</label>
                                        <input
                                          type="number"
                                          step="0.01"
                                          min="0"
                                          value={variant.price_ex_gst}
                                          readOnly
                                          className="w-full field-compact border border-border-secondary bg-surface-secondary text-foreground-muted cursor-not-allowed text-sm"
                                          placeholder={t('productForm.fields.auto')}
                                        />
                                      </div>
                                      )}
                                    </>
                                  )}
                                  <div>
                                    <label className="mb-1 block text-xs font-medium text-foreground-secondary truncate">{t('productForm.fields.stockStatusRequired')}</label>
                                    {variant.sub_variant_type_on ? (
                                      <input
                                        type="text"
                                        value={
                                          sumSubVariantStock(subVariantsMap[variant.id || '']) > 0
                                            ? t('productForm.stock.inStock')
                                            : t('productForm.stock.outOfStock')
                                        }
                                        readOnly
                                        className="w-full field-compact border border-border-secondary bg-surface-secondary text-foreground-muted cursor-not-allowed text-sm"
                                        title={t('productForm.variantList.derived')}
                                      />
                                    ) : (
                                      <AdminSelect
                                        value={variant.stock_status}
                                        onChange={v => updateVariant(index, 'stock_status', v)}
                                        sm
                                        className="w-full"
                                        options={stockOptions}
                                      />
                                    )}
                                  </div>
                                </div>
                                {variant.id && (
                                  <div className="border-t border-border-default">
                                    {renderVariantDetail(
                                      variant.id,
                                      variant,
                                      index,
                                      pricedIn(unitsOf(variant.id)),
                                      unitsOf(variant.id)
                                    )}
                                  </div>
                                )}
                              </div>
                            )
                          })}
                        </div>

                    </React.Fragment>
                  )
                })}

                <p className="text-xs text-foreground-muted">
                  {t('productForm.variantList.footnote')}
                </p>
              </div>
            )}
          </div>
          <div data-pf-tab="subvariants" role="tabpanel" hidden={shownTab !== 'subvariants'}>
            {svParent && (() => {
              const svList = (svParent.id && subVariantsMap[svParent.id]) || []
              return (
                <div className="space-y-4">
                  {/* Toolbar: variant selector + jump-to + add sub-variant (flat row, not a card) */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-foreground-muted">{t('productForm.subVariantList.variantPrefix')}</span>
                    {subVariantParents.map(v => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => setSvVariantId(v.id ?? null)}
                        aria-pressed={v.id === svParent.id}
                        title={v.variant_name || v.sku || undefined}
                        className={`control-sm min-w-0 max-w-full border ${
                          v.id === svParent.id
                            ? 'border-accent-500 bg-accent-500/10 text-foreground font-medium'
                            : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'
                        }`}
                      >
                        <span className="truncate">{v.variant_name || v.sku || t('productForm.variantList.untitled')}</span>
                        <span className="ms-1 shrink-0 tabular-nums text-foreground-muted">
                          ({(subVariantsMap[v.id || ''] || []).length})
                        </span>
                      </button>
                    ))}
                    {svList.length > 1 && (
                      <>
                        <span className="ms-2 me-0.5 text-xs text-foreground-muted">{t('productForm.variantList.jumpTo')}</span>
                        {svList.map((sv: any) => (
                          <button
                            key={sv.id}
                            type="button"
                            onClick={() =>
                              document
                                .querySelector(`[data-sub-variant-card="${sv.id}"]`)
                                ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                            }
                            title={sv.sub_variant_name || sv.sku || undefined}
                            className="control-sm min-w-0 max-w-full border border-border-default text-foreground-secondary hover:bg-surface-secondary hover:text-foreground"
                          >
                            <span className="truncate">{sv.sub_variant_name || sv.sku || t('productForm.subVariantList.untitled')}</span>
                          </button>
                        ))}
                      </>
                    )}
                    <div className="ms-auto">
                      <button
                        type="button"
                        onClick={() => {
                          if (!svParent.id) return
                          document
                            .querySelector(`[data-add-subvariant-form="${svParent.id}"]`)
                            ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                        }}
                        disabled={!svParent.id || (svParent.id.startsWith('temp-') && !isDraft)}
                        className="control-sm border border-accent-500/40 text-accent-500 hover:bg-accent-500/10 font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {t('productForm.subVariantList.addButton')}
                      </button>
                    </div>
                  </div>
                  {svParent.id &&
                    renderSubVariants(
                      svParent.id,
                      svParent,
                      pricedIn(unitsOf(svParent.id)),
                      unitsOf(svParent.id)
                    )}
                </div>
              )
            })()}
          </div>
          <div data-pf-tab="units" role="tabpanel" hidden={shownTab !== 'units'}>
            {/* Selling Units (product-level — applies to every variant) */}
            {productId && isDigital && (
              <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-1">{t('productForm.units.title')}</h3>
                <p className="text-xs text-foreground-muted" data-testid="digital-units-note">
                  {DIGITAL_UNIT_MESSAGE}.
                </p>
              </div>
            )}
            {productId && !isDigital && (
              <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-3">{t('productForm.units.title')}</h3>
                <p className="text-xs text-foreground-muted mb-4">
                  {t.rich('productForm.units.intro', { b: chunks => <strong>{chunks}</strong> })}
                </p>
                <UnitsManager
                  productId={productId}
                  basePrice={basePrice}
                  onLoaded={line => setLineUnits(m => ({ ...m, [productId]: line }))}
                  isDraft={isDraft}
                  draftId={draftId}
                />
              </div>
            )}
          </div>
          <div data-pf-tab="services" role="tabpanel" hidden={shownTab !== 'services'}>
            {productId && (
              <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-3">{t('productForm.tabs.services')}</h3>
                <ProductAddonsEditor kind="service" state={addonsState} disabled={lock.readOnly} productGst={gstRate} productHsn={hsnValue} />
              </div>
            )}
          </div>
          <div data-pf-tab="warranty" role="tabpanel" hidden={shownTab !== 'warranty'}>
            {productId && (
              <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-3">{t('productForm.tabs.warranty')}</h3>
                <ProductAddonsEditor kind="warranty" state={addonsState} disabled={lock.readOnly} productGst={gstRate} productHsn={hsnValue} />
              </div>
            )}
          </div>
          <ProductAddonsHiddenInput state={addonsState} />

        </LockedFieldset>

        {/* Form Actions — shared editor bottom bar. See infra/docs/plans/EDITOR_SESSION_SEMANTICS.md. */}
        <div className={trActive ? undefined : 'contents'} hidden={trActive}>
        <FormFooter
          sticky
          lock={lock}
          autosave={
            isDraft && serverSaveStatus !== 'idle' ? (
              <AutosaveStatusPill status={serverSaveStatus as AutosaveStatus} />
            ) : null
          }
          banner={hasDraft ? t('productForm.footer.localAutosave') : null}
          restore={hasDraft ? restoreDraft : undefined}
          discard={hasDraft ? discardDraft : isDraft ? discardServerDraft : undefined}
          cancel={
            edit.sessionId
              ? async () => {
                  const ok = await cancelEditSession()
                  if (ok) router.push(ap(productId ? `/admin/products/${productId}` : '/admin/products'))
                }
              : undefined
          }
          cancelHref={edit.sessionId ? undefined : ap('/admin/products')}
        >
          <RequireWrite scope="products:write">
            <div className="w-full sm:w-auto flex flex-wrap sm:flex-nowrap justify-end gap-2">
              <button
                type="submit"
                name="intent"
                value="draft"
                // Drafts may be partial: skip native required checks (the server fills placeholders).
                formNoValidate
                disabled={isSubmitting}
                className="control-md border border-border-secondary bg-surface text-foreground hover:bg-surface-secondary font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting ? tc('status.saving') : t('productForm.footer.saveAsDraft')}
              </button>
              <button
                type="submit"
                name="intent"
                value="publish"
                disabled={isSubmitting}
                className="control-md bg-accent-500 hover:bg-accent-600 text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting
                  ? tc('status.saving')
                  : product
                    ? t('productForm.footer.updatePublish')
                    : t('productForm.footer.savePublish')}
              </button>
            </div>
          </RequireWrite>
        </FormFooter>
        </div>
      </form>
    </>
  )
}

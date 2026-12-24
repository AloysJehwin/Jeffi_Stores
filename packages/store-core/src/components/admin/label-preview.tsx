'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY, currencyDigits } from '@jeffi/i18n'
import { signOf } from '@/components/admin/kit/format'
import { MM, SHEET_STOCK, findLabelSpec, type LabelSpec } from '@/lib/documents/label-sizes'
import { DOT_MM, DOT_PT, layoutLabel, type LabelCodes, type LabelContent, type LabelNote } from '@/lib/documents/label-layout'
import { batchContent, productContent, scanQuery, serialContent } from '@/lib/documents/label-content'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

// On-screen label previews, drawn from the same layout as the PDF.

export interface PreviewProduct {
  name: string
  variant_name?: string | null
  sku: string
  brand_name?: string | null
  mrp?: number | null
  price_ex_gst?: number | null
  base_price?: number
  gst_percentage?: number
  fragile?: boolean | null
  hazardous?: boolean | null
  flammable?: boolean | null
}

/** A label's price: "Rs. 1300" as Indian labels have always printed; another currency gets its sign and decimals. */
export function fmtPrice(p: number | null | undefined, currency?: string): string {
  if (!p || p === 0) return ''
  if (currency && currency !== DEFAULT_CURRENCY) return `${signOf(currency)}${Number(p).toFixed(currencyDigits(currency))}`
  return `Rs. ${Number(p).toFixed(0)}`
}

export const LABEL_NOTES: Record<LabelNote, string> = {
  'barcode-omitted': 'Too long for a barcode on this size: only the QR code and text print.',
  'barcode-replaced': 'Too long for a barcode on this size: a QR code prints instead.',
}

/** A QR Action link shaped like the printed one, so the preview's QR has the same density. */
export function previewActionUrl(productId = '00000000-0000-0000-0000-000000000000', variantId?: string | null) {
  const origin = typeof window === 'undefined' ? '' : window.location.origin
  return `${origin}/admin/dashboard?${scanQuery(productId, variantId)}`
}

// Screen text for LABEL_NOTES.
const NOTE_KEYS: Record<LabelNote, 'barcodeOmitted' | 'barcodeReplaced'> = {
  'barcode-omitted': 'barcodeOmitted',
  'barcode-replaced': 'barcodeReplaced',
}

export function CodesToggle({ value, onChange }: { value: LabelCodes; onChange: (value: LabelCodes) => void }) {
  const t = useTranslations('admin.commerce')
  const choices: { value: LabelCodes; label: string }[] = [
    { value: 'both', label: t('labelPreview.barcodeQr') },
    { value: 'barcode', label: t('labelPreview.barcode') },
    { value: 'qr', label: 'QR' },
  ]
  return (
    <div role="group" aria-label={t('labelPreview.codesToPrint')} className="flex h-control max-w-full rounded-lg border border-border-default overflow-x-auto overflow-y-hidden">
      {choices.map(c => (
        <button
          key={c.value}
          type="button"
          aria-pressed={value === c.value}
          onClick={() => onChange(c.value)}
          className={`px-3 text-sm font-medium whitespace-nowrap transition-colors ${value === c.value ? 'bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400' : 'text-foreground-secondary hover:bg-surface-secondary'}`}
        >
          {c.label}
        </button>
      ))}
    </div>
  )
}

/** `scale` is screen pixels per PDF point; the art shrinks to fit a narrower container. */
function LabelArt({
  spec,
  content,
  scale,
  sheet,
}: {
  spec: LabelSpec
  content: LabelContent
  scale: number
  sheet?: boolean
}) {
  const t = useTranslations('admin.commerce')
  const stock = sheet ? SHEET_STOCK[spec.size] : undefined
  const widthMm = stock?.labelW ?? spec.widthMm
  const heightMm = stock?.labelH ?? spec.heightMm
  const key = JSON.stringify([content, widthMm, heightMm, stock?.pad ?? null])
  const layout = useMemo(() => {
    const [c, w, h, pad] = JSON.parse(key)
    return layoutLabel(c, w, h, { padMm: pad ?? undefined })
  }, [key])
  const bars = layout.ops
    .map(op => (op.type === 'rect' ? `M${op.x} ${op.y}h${op.w}v${op.h}h${-op.w}z` : ''))
    .join('')

  return (
    <div className="flex min-w-0 max-w-full flex-col items-center gap-1.5">
      <svg
        role="img"
        aria-label={t('labelPreview.labelPreview')}
        width={Math.round(widthMm * MM * scale)}
        height={Math.round(heightMm * MM * scale)}
        viewBox={`0 0 ${widthMm / DOT_MM} ${heightMm / DOT_MM}`}
        fontFamily="Helvetica, Arial, sans-serif"
        style={{ display: 'block', maxWidth: '100%', height: 'auto', background: '#fff', border: '1px solid #d1d5db' }}
      >
        <path d={bars} fill="#000" shapeRendering="crispEdges" />
        {layout.ops.map((op, i) =>
          op.type === 'text' && op.text ? (
            <text
              key={i}
              x={op.x}
              y={op.y}
              fontSize={op.sizePt / DOT_PT}
              fontWeight={op.bold ? 700 : 400}
              fill={op.invert ? '#fff' : '#000'}
              textLength={op.w}
              lengthAdjust="spacingAndGlyphs"
            >
              {op.text}
            </text>
          ) : null
        )}
      </svg>
      {layout.notes.map(note => (
        <p key={note} className="max-w-[240px] text-center text-[11px] text-amber-700 dark:text-amber-400">
          {/* i18n-keys: admin.commerce.labelPreview.notes.* */}
          {t(`labelPreview.notes.${NOTE_KEYS[note]}`)}
        </p>
      ))}
    </div>
  )
}

export function LabelPreview({
  size,
  product,
  scale,
  showPrice,
  codes,
  qrUrl,
  sheet,
}: {
  size: LabelSpec
  product: PreviewProduct | null
  scale: number
  showPrice: boolean
  codes?: LabelCodes
  qrUrl?: string
  sheet?: boolean
}) {
  // A store abroad prints its own currency (the label routes pass it too); India's labels read rupees.
  const region = useStoreConfig().region
  if (!findLabelSpec(size.size)) return null
  const content = productContent({
    name: product?.name || 'Product Name',
    variant_name: product?.variant_name,
    sku: product?.sku || 'SKU-001',
    brand_name: product?.brand_name,
    mrp: product?.mrp,
    price_ex_gst: product?.price_ex_gst,
    base_price: product?.base_price,
    gst_percentage: product?.gst_percentage,
    currency: region && !region.isIndia ? region.currency : undefined,
    fragile: product?.fragile,
    hazardous: product?.hazardous,
    flammable: product?.flammable,
    showPrice,
    codes,
    qrUrl,
  })
  return <LabelArt spec={size} content={content} scale={scale} sheet={sheet} />
}

// ── Batch / Serial preview ──────────────────────────────────────────────────

export interface BatchPreviewData {
  productName: string
  variantName?: string | null
  sku?: string | null
  lotNumber?: string | null
  manufactureDate?: string | null
  expiryDate?: string | null
  quantity?: number | null
}

export interface SerialPreviewData {
  productName: string
  variantName?: string | null
  sku?: string | null
  serialNumber: string
  lotNumber?: string | null
}

export function BatchSerialPreview({
  size,
  mode,
  batch,
  serial,
  scale,
  codes,
  qrUrl,
  sheet,
}: {
  size: LabelSpec
  mode: 'batch' | 'serial'
  batch?: BatchPreviewData | null
  serial?: SerialPreviewData | null
  scale: number
  codes?: LabelCodes
  qrUrl?: string
  sheet?: boolean
}) {
  if (!findLabelSpec(size.size)) return null
  const content =
    mode === 'batch'
      ? batchContent({
          batchId: 'preview',
          productName: batch?.productName || 'Product Name',
          variantName: batch?.variantName,
          sku: batch?.sku,
          lotNumber: batch ? batch.lotNumber : 'LOT-0001',
          manufactureDate: batch?.manufactureDate,
          expiryDate: batch?.expiryDate,
          quantity: batch?.quantity,
          codes,
          qrUrl,
        })
      : serialContent({
          serialNumber: serial?.serialNumber || 'SN-0001',
          productName: serial?.productName || 'Product Name',
          variantName: serial?.variantName,
          sku: serial?.sku,
          lotNumber: serial?.lotNumber,
          codes,
          qrUrl,
        })
  return <LabelArt spec={size} content={content} scale={scale} sheet={sheet} />
}

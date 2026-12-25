'use client'

import { useEffect, useState } from 'react'
import { Check, ClipboardList, Download, FileText, Tag, type LucideIcon } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

export type DocKey = 'invoice' | 'packing_slip' | 'label'
export type LabelSize = '4x6' | 'a4'
type Translator = ReturnType<typeof useTranslations>
/** Order numbers left out, per document. */
export type SkippedDocs = Partial<Record<DocKey, string[]>>
export interface DocumentSet {
  docs: DocKey[]
  label: LabelSize
}

export interface DocOrder {
  id: string
  order_number: string
  awb_number?: string | null
  /** 'manual': sent with the store's own carrier, whose label we can't print. */
  shipping_provider?: string | null
  invoice_number?: string | null
  /** The number is AJIO's: we hold no PDF of it. */
  ajio_invoice?: boolean
  digital_only?: boolean
}

/** Page order within an order's set. */
export const DOC_ORDER: DocKey[] = ['invoice', 'packing_slip', 'label']

export const DOC_META: Record<DocKey, { icon: LucideIcon }> = {
  invoice: { icon: FileText },
  packing_slip: { icon: ClipboardList },
  label: { icon: Tag },
}

export const DOWNLOAD_ICON: LucideIcon = Download

export function docAvailable(order: DocOrder, doc: DocKey): boolean {
  if (doc === 'invoice') return !!order.invoice_number && !order.ajio_invoice
  if (doc === 'label') return !!order.awb_number && order.shipping_provider !== 'manual'
  return !order.digital_only
}

/** Why a document can't be downloaded. */
export function docMissing(order: DocOrder, doc: DocKey, t: Translator): string {
  if (doc === 'label' && order.awb_number) return t('packingSlips.ownCarrier')
  // i18n-keys: admin.commerce.packingSlips.unavailable.*
  return doc === 'invoice' && order.ajio_invoice
    ? t('packingSlips.ajioInvoice', { number: String(order.invoice_number) })
    : t(`packingSlips.unavailable.${doc}`)
}

const STORAGE_KEY = 'admin.packingSlips.documentSet'
const DEFAULT_SET: DocumentSet = { docs: ['packing_slip'], label: '4x6' }

/** The documents to choose from: invoice and label need `orders:read`, and the courier labels are India's. */
const offered = (canOrders: boolean, india: boolean) => (d: DocKey) => d === 'packing_slip' || (canOrders && (india || d !== 'label'))

/** The admin's chosen documents, remembered on this device. */
export function useDocumentSet(canOrders: boolean): [DocumentSet, (next: DocumentSet) => void] {
  const [set, setSet] = useState<DocumentSet>(DEFAULT_SET)
  const india = useStoreIsIndia()
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
      if (saved && Array.isArray(saved.docs))
        setSet({
          docs: DOC_ORDER.filter(d => saved.docs.includes(d)),
          label: saved.label === 'a4' ? 'a4' : '4x6',
        })
    } catch {}
  }, [])
  const update = (next: DocumentSet) => {
    setSet(next)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {}
  }
  const docs = set.docs.filter(offered(canOrders, india))
  return [{ ...set, docs: docs.length ? docs : ['packing_slip'] }, update]
}

export function Icon({ d: Glyph, className = 'w-4 h-4' }: { d: LucideIcon; className?: string }) {
  return <Glyph aria-hidden className={className} />
}

export function DocumentSetPicker({
  value,
  onChange,
  canOrders,
}: {
  value: DocumentSet
  onChange: (next: DocumentSet) => void
  canOrders: boolean
}) {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const choices = DOC_ORDER.filter(offered(canOrders, india))
  const toggle = (doc: DocKey) => {
    const on = value.docs.includes(doc)
    if (on && value.docs.length === 1) return
    onChange({ ...value, docs: DOC_ORDER.filter(d => (d === doc ? !on : value.docs.includes(d))) })
  }
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('packingSlips.picker.group')}>
      <span className="text-xs font-medium text-foreground-muted">{t('packingSlips.documents')}</span>
      {choices.map(doc => {
        const on = value.docs.includes(doc)
        return (
          <button
            key={doc}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(doc)}
            title={on && value.docs.length === 1 ? t('packingSlips.picker.keepOne') : undefined}
            className={`inline-flex items-center gap-1.5 h-control-sm px-3 rounded-lg border text-sm font-medium transition-colors ${
              on
                ? 'border-secondary-500 bg-secondary-500/10 text-foreground'
                : 'border-border-default text-foreground-muted hover:text-foreground hover:bg-surface-secondary'
            }`}
          >
            <Icon d={on ? Check : DOC_META[doc].icon} className="w-3.5 h-3.5" />
            {/* i18n-keys: admin.commerce.packingSlips.docs.* */}
            {t(`packingSlips.docs.${doc}`)}
          </button>
        )
      })}
      {value.docs.includes('label') && (
        <div className="inline-flex h-control-sm rounded-lg border border-border-default p-0.5" role="radiogroup" aria-label={t('packingSlips.picker.labelSize')}>
          {(['4x6', 'a4'] as const).map(size => (
            <button
              key={size}
              type="button"
              role="radio"
              aria-checked={value.label === size}
              onClick={() => onChange({ ...value, label: size })}
              title={size === '4x6' ? t('packingSlips.picker.thermal') : india ? t('packingSlips.picker.a4') : t('packingSlips.picker.abroad.a4')}
              className={`px-2.5 rounded-md text-xs font-medium transition-colors ${
                value.label === size ? 'bg-secondary-500 text-white' : 'text-foreground-muted hover:text-foreground'
              }`}
            >
              {size === '4x6' ? '4×6' : 'A4'}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function filenameFrom(res: Response, fallback: string) {
  return /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || fallback
}

/** The X-Documents-Skipped header, or '' when nothing was left out. */
function skippedDocs(res: Response): SkippedDocs | '' {
  let skipped: SkippedDocs = {}
  try {
    skipped = JSON.parse(res.headers.get('x-documents-skipped') || '{}')
  } catch {}
  return DOC_ORDER.some(d => skipped[d]?.length) ? skipped : ''
}

/** Downloads the merged PDF. Returns what was left out ('' for nothing); throws the API's error. */
export async function downloadDocuments(
  target: { orderId: string } | { orderIds: string[] },
  set: DocumentSet
): Promise<SkippedDocs | string> {
  const res =
    'orderId' in target
      ? await fetch(`/api/admin/packing-slips/${target.orderId}/documents?docs=${set.docs.join(',')}&label=${set.label}`)
      : await fetch('/api/admin/packing-slips/documents', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ order_ids: target.orderIds, docs: set.docs, label_size: set.label }),
        })
  if (!res.ok) {
    const d = await res.json().catch(() => ({}))
    throw new Error(d.error || '')
  }
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = filenameFrom(res, 'documents.pdf')
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
  return skippedDocs(res)
}

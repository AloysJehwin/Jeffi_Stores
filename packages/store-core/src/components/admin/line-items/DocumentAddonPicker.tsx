'use client'

import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslations } from 'next-intl'
import { TextInput } from '@/components/admin/kit/form'
import Popover from '@/components/ui/Popover'
import { newCustomLineItem, type LineItem } from '@/components/admin/LineItemsSection'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { documentAddonTax, documentAddonUnitPrice, type DocumentAddon } from '@/lib/documents/addons-shared'

const SEARCH_AT = 6

// One fetch per page; a failure is not cached.
let cache: DocumentAddon[] | null = null
let inflight: Promise<DocumentAddon[]> | null = null

export function clearDocumentAddonCache() {
  cache = null
  inflight = null
}

function loadAddons(): Promise<DocumentAddon[]> {
  if (cache) return Promise.resolve(cache)
  inflight ??= fetch('/api/admin/invoices/addons?active=1', { credentials: 'same-origin' })
    .then(async r => {
      if (r.status === 403) throw new Error('forbidden')
      if (!r.ok) throw new Error('failed')
      const d = await r.json().catch(() => ({}))
      return (cache = Array.isArray(d.addons) ? d.addons : [])
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}

/** Inserts a standalone charge (packing, delivery) as a normal custom line, taxed per its mode. */
export default function DocumentAddonPicker({ items, onInsert, gstEnabled }: { items: LineItem[]; onInsert: (line: LineItem) => void; gstEnabled: boolean }) {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const formatters = useStoreFormatters()
  const uid = useId()
  const root = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [addons, setAddons] = useState<DocumentAddon[] | null>(cache)
  const [problem, setProblem] = useState<'forbidden' | 'failed' | null>(null)
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)

  const toggle = () => {
    const next = !open
    setOpen(next)
    setQ('')
    setHi(0)
    if (!next || addons) return
    setProblem(null)
    loadAddons().then(setAddons, e => setProblem(e?.message === 'forbidden' ? 'forbidden' : 'failed'))
  }

  const needle = q.trim().toLowerCase()
  const list = (addons ?? []).filter(a => !needle || a.name.toLowerCase().includes(needle))

  const pick = (a: DocumentAddon) => {
    // Abroad a document carries no tax or tax code.
    const tax = india ? documentAddonTax(a, items) : { gst_rate: 0, hsn_code: null }
    onInsert({
      ...newCustomLineItem(india),
      product_name: a.name,
      hsn_code: tax.hsn_code ?? '',
      gst_rate: String(tax.gst_rate),
      quantity: 1,
      unit: a.unit,
      unit_price: documentAddonUnitPrice(a, tax.gst_rate, gstEnabled),
      mrp: 0,
      discount_pct: 0,
      is_custom: true,
    })
    setOpen(false)
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setHi(h => (list.length ? (h + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length : 0))
    } else if (e.key === 'Enter' && list[hi]) {
      e.preventDefault()
      pick(list[hi])
    }
  }

  const status = problem ? t(`documentAddons.picker.${problem}`) : !addons ? t('documentAddons.picker.loading') : list.length === 0 ? t('documentAddons.picker.empty') : null
  return (
    <div ref={root} className="relative" onKeyDown={onKey}>
      <button
        type="button"
        onClick={toggle}
        title={t('documentAddons.picker.title')}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="hit-44 relative text-xs text-foreground-secondary font-semibold hover:text-foreground transition-colors"
      >
        {t('documentAddons.picker.button')}
      </button>
      <Popover open={open} anchor={root} placement="bottom-end" onDismiss={() => setOpen(false)} className="w-80 max-w-[85vw] rounded-lg border border-border-default bg-surface-elevated py-1 shadow-xl">
          {addons && addons.length > SEARCH_AT && (
            <div className="px-2 pb-1">
              <TextInput
                autoFocus
                aria-label={t('documentAddons.picker.search')}
                placeholder={t('documentAddons.picker.search')}
                value={q}
                onChange={e => {
                  setQ(e.target.value)
                  setHi(0)
                }}
              />
            </div>
          )}
          {status && <p className="px-3 py-2 text-xs text-foreground-muted">{status}</p>}
          {!problem && list.length > 0 && (
            <ul id={`${uid}-list`} role="listbox" aria-label={t('documentAddons.picker.list')} className="max-h-[280px] overflow-y-auto">
              {list.map((a, i) => (
                <li key={a.id} role="option" aria-selected={i === hi}>
                  <button
                    type="button"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => pick(a)}
                    onMouseEnter={() => setHi(i)}
                    className={`w-full px-3 py-2 max-md:min-h-control text-start text-sm ${i === hi ? 'bg-accent-50 text-accent-700 dark:bg-accent-900/20 dark:text-accent-300' : 'text-foreground-secondary'}`}
                  >
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="font-semibold">{a.name}</span>
                      <span className="shrink-0 text-xs">{formatters.money(a.price)}</span>
                    </span>
                    {india && (
                      <span className="block text-xs text-foreground-muted">
                        {a.tax_mode === 'items' ? t('documentAddons.picker.gstOfGoods') : t('documentAddons.picker.sacLine', { code: a.sac_code ?? '', rate: a.gst_rate })}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
      </Popover>
    </div>
  )
}

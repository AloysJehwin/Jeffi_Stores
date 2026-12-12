'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import AdminTypeahead from '@/components/admin/AdminTypeahead'
import { api, btnPrimary, FormField, NumberInput, useActionToast } from '@/components/admin/kit'
import type { WarehouseRow } from '@/lib/warehouses/types'
import { Switch } from './ui'

/** Pick products (and any ticked rows) and assign them to a warehouse, inline above the table. */
export default function AssignPanel({ warehouses, selectedProducts, onDone }: { warehouses: WarehouseRow[]; selectedProducts: string[]; onDone: () => void }) {
  const t = useTranslations('admin.warehouses')
  const toast = useActionToast()
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<{ id: string; label: string }[]>([])
  const [warehouseId, setWarehouseId] = useState('')
  const [primary, setPrimary] = useState(false)
  const [stock, setStock] = useState('')
  const [busy, setBusy] = useState(false)
  const canWrite = useCanWrite('warehouses:write')
  const refs = [...picked.map(p => p.id), ...selectedProducts.map(id => `product:${id}`)]

  const assign = async () => {
    setBusy(true)
    const r = await api<{ assigned: number }>('/api/admin/warehouses/products', {
      method: 'POST',
      json: { warehouseId, refs, primary, stock: stock === '' ? null : Number(stock) },
    })
    setBusy(false)
    toast.result(r, { success: t('products.assigned', { count: r.data.assigned ?? 0 }) })
    if (r.ok) {
      setPicked([])
      setQ('')
      onDone()
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-border-default bg-surface-secondary/40 p-4">
      <FormField label={t('products.pick')} hint={t('products.pickHint', { count: selectedProducts.length })}>
        <AdminTypeahead
          type="label_products"
          value={q}
          onChange={setQ}
          placeholder={t('products.searchPlaceholder')}
          onSelect={item => {
            setPicked(p => (p.some(x => x.id === item.id) ? p : [...p, { id: item.id, label: item.label }]))
            setQ('')
          }}
        />
      </FormField>
      {picked.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {picked.map(p => (
            <button key={p.id} type="button" onClick={() => setPicked(x => x.filter(y => y.id !== p.id))} className="rounded-full bg-accent-500/10 px-2.5 py-1 text-xs text-accent-600" aria-label={t('products.removePicked', { name: p.label })}>
              {p.label} x
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <AdminSelect
          label={t('products.warehouse')}
          value={warehouseId}
          onChange={setWarehouseId}
          placeholder={t('products.choose')}
          options={warehouses.filter(w => w.is_active).map(w => ({ value: w.id, label: `${w.code} - ${w.name}` }))}
        />
        <FormField label={t('products.stockHeld')} hint={t('products.stockHint')} htmlFor="assign-stock">
          <NumberInput id="assign-stock" min={0} value={stock} onChange={e => setStock(e.target.value)} />
        </FormField>
        <div className="flex items-end">
          <Switch checked={primary} onChange={setPrimary} label={t('products.makePrimary')} />
        </div>
      </div>
      <button type="button" className={btnPrimary} disabled={busy || !canWrite || !warehouseId || !refs.length} onClick={assign}>
        {busy ? t('products.assigning') : t('products.assign', { count: refs.length })}
      </button>
    </div>
  )
}

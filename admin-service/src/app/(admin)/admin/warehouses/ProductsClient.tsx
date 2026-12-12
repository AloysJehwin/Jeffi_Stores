'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { api, Badge, btnPrimary, TextInput, useActionToast } from '@/components/admin/kit'
import { LoadingTable } from '@/components/admin/kit/skeleton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { AssignmentRow } from '@/lib/warehouses/assignments'
import type { WarehouseRow } from '@/lib/warehouses/types'
import AssignPanel from './AssignPanel'
import { btnDangerSm, btnSm, Switch } from './ui'

const PAGE = 25

/** Which warehouse holds which products: search, filter, bulk assign, unassign and inline stock. */
export default function ProductsClient() {
  const t = useTranslations('admin.warehouses')
  const toast = useActionToast()
  const canWrite = useCanWrite('warehouses:write')
  const [warehouses, setWarehouses] = useState<WarehouseRow[]>([])
  const [rows, setRows] = useState<AssignmentRow[] | null>(null)
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [warehouseId, setWarehouseId] = useState('')
  const [unassigned, setUnassigned] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [panel, setPanel] = useState(false)

  useEffect(() => {
    api<{ warehouses: WarehouseRow[] }>('/api/admin/warehouses').then(r => r.ok && setWarehouses(r.data.warehouses))
  }, [])
  useEffect(() => {
    const id = setTimeout(() => { setSearch(q); setPage(1) }, 300)
    return () => clearTimeout(id)
  }, [q])

  const load = useCallback(async () => {
    const sp = new URLSearchParams({ page: String(page), pageSize: String(PAGE) })
    if (search) sp.set('q', search)
    if (warehouseId) sp.set('warehouseId', warehouseId)
    if (unassigned) sp.set('unassigned', '1')
    const r = await api<{ rows: AssignmentRow[]; total: number }>(`/api/admin/warehouses/products?${sp}`)
    if (r.ok) { setRows(r.data.rows); setTotal(r.data.total); setSelected(new Set()) }
    else toast.error(r.data.error ?? t('loadFailed'))
  }, [page, search, warehouseId, unassigned, toast, t])
  useEffect(() => {
    load()
  }, [load])

  const key = (r: AssignmentRow) => r.id ?? `p:${r.product_id}`
  const toggle = (k: string) => setSelected(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const selRows = (rows ?? []).filter(r => selected.has(key(r)))

  const saveStock = async (r: AssignmentRow, v: string) => {
    if (!r.id) return
    const next = v === '' ? null : Number(v)
    if (next === r.stock_quantity || (next != null && (!Number.isInteger(next) || next < 0))) return
    const res = await api(`/api/admin/warehouses/products/${r.id}`, { method: 'PATCH', json: { stock_quantity: next } })
    toast.result(res, { success: t('products.stockSaved') })
    if (res.ok) setRows(x => x && x.map(y => (y.id === r.id ? { ...y, stock_quantity: next } : y)))
  }
  const setPrimary = async (r: AssignmentRow) => {
    if (!r.id) return
    const res = await api(`/api/admin/warehouses/products/${r.id}`, { method: 'PATCH', json: { is_primary: !r.is_primary } })
    toast.result(res, { success: t('products.primarySaved') })
    if (res.ok) load()
  }
  const unassign = async () => {
    const ids = selRows.map(r => r.id).filter((x): x is string => !!x)
    if (!ids.length) return
    const res = await api('/api/admin/warehouses/products', { method: 'DELETE', json: { ids } })
    toast.result(res, { success: t('products.unassigned', { count: ids.length }) })
    if (res.ok) load()
  }

  const pages = Math.max(1, Math.ceil(total / PAGE))
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-72">
          <TextInput value={q} onChange={e => setQ(e.target.value)} placeholder={t('products.search')} aria-label={t('products.search')} />
        </div>
        <AdminSelect
          ariaLabel={t('products.filterWarehouse')}
          value={warehouseId}
          onChange={v => { setWarehouseId(v); setPage(1) }}
          options={[{ value: '', label: t('products.allWarehouses') }, ...warehouses.map(w => ({ value: w.id, label: `${w.code} - ${w.name}` }))]}
          className="w-full sm:w-56"
          disabled={unassigned}
        />
        <Switch checked={unassigned} onChange={v => { setUnassigned(v); setPage(1) }} label={t('products.notInAny')} />
        {canWrite && (
          <div className="ml-auto flex flex-wrap gap-2">
            {selRows.some(r => r.id) && <button type="button" className={btnDangerSm} onClick={unassign}>{t('products.unassign', { count: selRows.filter(r => r.id).length })}</button>}
            <button type="button" className={btnPrimary} onClick={() => setPanel(p => !p)}>{t('products.assignProducts')}</button>
          </div>
        )}
      </div>
      {panel && canWrite && (
        <AssignPanel
          warehouses={warehouses}
          selectedProducts={selRows.filter(r => !r.id).map(r => r.product_id)}
          onDone={() => { setPanel(false); load() }}
        />
      )}
      {!rows ? (
        <LoadingTable rows={6} columns={[t('products.col.product'), t('products.col.warehouse'), t('products.col.stock')]} />
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-border-default bg-surface-elevated p-6 text-center text-sm text-foreground-muted">{t('products.empty')}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border-default bg-surface-elevated">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-default bg-surface-secondary text-left text-foreground-secondary">
                {canWrite && <th className="w-10 px-3 py-2.5" />}
                <th className="px-3 py-2.5 font-medium">{t('products.col.product')}</th>
                <th className="px-3 py-2.5 font-medium">{t('products.col.warehouse')}</th>
                <th className="px-3 py-2.5 font-medium">{t('products.col.primary')}</th>
                <th className="px-3 py-2.5 font-medium">{t('products.col.stock')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={key(r)} className="border-b border-border-default last:border-0">
                  {canWrite && (
                    <td className="px-3 py-2.5">
                      <input type="checkbox" aria-label={t('products.select', { name: r.product_name })} checked={selected.has(key(r))} onChange={() => toggle(key(r))} className="h-4 w-4 accent-accent-500" />
                    </td>
                  )}
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-foreground">{r.product_name}</div>
                    <div className="text-xs text-foreground-muted">{[r.sku, r.variant_name].filter(Boolean).join(' / ')}</div>
                  </td>
                  <td className="px-3 py-2.5">{r.warehouse_code ? <Badge tone="blue">{r.warehouse_code}</Badge> : <Badge tone="amber">{t('products.none')}</Badge>}</td>
                  <td className="px-3 py-2.5">
                    {r.id && (canWrite ? (
                      <button type="button" className={btnSm} onClick={() => setPrimary(r)} aria-pressed={r.is_primary}>{r.is_primary ? t('products.primary') : t('products.makePrimaryShort')}</button>
                    ) : r.is_primary ? <Badge tone="green">{t('products.primary')}</Badge> : null)}
                  </td>
                  <td className="px-3 py-2.5">
                    {r.id && (canWrite ? (
                      <input
                        type="number"
                        min={0}
                        defaultValue={r.stock_quantity ?? ''}
                        aria-label={t('products.stockFor', { name: r.product_name })}
                        onBlur={e => saveStock(r, e.target.value)}
                        className="h-control w-24 rounded-lg border border-border-default bg-surface px-2 text-sm tabular-nums"
                      />
                    ) : (r.stock_quantity ?? '-'))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {total > PAGE && (
        <div className="flex items-center justify-between text-sm text-foreground-secondary">
          <span>{t('products.page', { page, pages, total })}</span>
          <div className="flex gap-2">
            <button type="button" className={btnSm} disabled={page <= 1} onClick={() => setPage(p => p - 1)}>{t('products.prev')}</button>
            <button type="button" className={btnSm} disabled={page >= pages} onClick={() => setPage(p => p + 1)}>{t('products.next')}</button>
          </div>
        </div>
      )}
    </div>
  )
}

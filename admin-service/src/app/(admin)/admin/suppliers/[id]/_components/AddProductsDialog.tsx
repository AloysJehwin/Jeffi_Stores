'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton } from '@/components/admin/kit/form'
import { fetchJson } from '@/components/admin/kit/infinite'
import { EMBEDDED_PAGE_SIZE, Pager, usePagedList } from '@/components/admin/kit/pager'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { poLeafKey } from '@/lib/purchasing/prefill'
import type { PickableProduct } from '@/lib/purchasing/supplier-products'
import { useDebounced } from '@admin/app/(admin)/admin/tasks/_components/board/use-debounced'
import { ListSearch, ProductCell } from '../../_components/SupplierProductParts'

const keyOf = (p: PickableProduct) => poLeafKey(p.product_id, p.variant_id, p.sub_variant_id)

/** Puts several of the store's products on the supplier's list at once: search, tick, add. */
export default function AddProductsDialog({ supplierId, onClose, onAdded }: { supplierId: string; onClose: () => void; onAdded: (added: number) => void }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const canWrite = useCanWrite('inventory')
  const [search, setSearch] = useState('')
  const q = useDebounced(search.trim(), 300)
  // Ticks stay while the search and the page change.
  const [ticked, setTicked] = useState<Map<string, PickableProduct>>(new Map())
  const [saving, setSaving] = useState(false)
  const list = usePagedList<PickableProduct>({
    key: q,
    fetchPage: (page, signal) =>
      fetchJson(`/api/admin/suppliers/${supplierId}/products?${new URLSearchParams({ pick: '1', page: String(page), limit: String(EMBEDDED_PAGE_SIZE), q })}`, signal),
  })
  const free = list.rows.filter(p => !p.listed)

  function tick(rows: PickableProduct[], on: boolean) {
    setTicked(prev => {
      const next = new Map(prev)
      for (const p of rows) {
        if (on) next.set(keyOf(p), p)
        else next.delete(keyOf(p))
      }
      return next
    })
  }

  async function save() {
    setSaving(true)
    try {
      const items = [...ticked.values()].map(({ product_id, variant_id, sub_variant_id }) => ({ product_id, variant_id, sub_variant_id }))
      const { added } = await fetchJson<{ added: number }>(`/api/admin/suppliers/${supplierId}/products`, undefined, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      })
      toast.success(t('suppliers.products.addedToast', { count: added }))
      onAdded(added)
    } catch (e: any) {
      toast.error(e?.message || t('suppliers.products.addFailed'))
      setSaving(false)
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={t('suppliers.products.add')}
      description={t('suppliers.products.addHint')}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>{tc('actions.cancel')}</FormButton>
          <FormButton type="button" disabled={!canWrite || !ticked.size} pending={saving} pendingLabel={tc('status.saving')} onClick={() => void save()}>
            {t('suppliers.products.addCount', { count: ticked.size })}
          </FormButton>
        </>
      }
    >
      <div className="min-h-[28rem] space-y-3">
        <ListSearch value={search} onChange={setSearch} placeholder={t('suppliers.products.pickSearch')} />
        {list.loading ? (
          <LoadingLines lines={EMBEDDED_PAGE_SIZE} />
        ) : list.error || !list.rows.length ? (
          <p role={list.error ? 'alert' : undefined} className={`py-8 text-center text-sm ${list.error ? 'text-red-600 dark:text-red-400' : 'text-foreground-muted'}`}>
            {list.error || t('suppliers.products.pickNone')}
          </p>
        ) : (
          <>
            {free.length > 1 && (
              <label className="flex min-h-control cursor-pointer items-center gap-3 border-b border-border-default pb-2 text-sm text-foreground-secondary">
                <input type="checkbox" className="h-4 w-4 shrink-0 accent-accent-500" checked={free.every(p => ticked.has(keyOf(p)))} onChange={e => tick(free, e.target.checked)} />
                {t('suppliers.products.tickPage')}
              </label>
            )}
            <ul className="divide-y divide-border-default">
              {list.rows.map(p => (
                <li key={keyOf(p)}>
                  <label className={`flex items-center gap-3 py-2 text-sm ${p.listed ? 'opacity-60' : 'cursor-pointer'}`}>
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0 accent-accent-500"
                      checked={p.listed || ticked.has(keyOf(p))}
                      disabled={p.listed}
                      onChange={e => tick([p], e.target.checked)}
                    />
                    <div className="min-w-0 flex-1"><ProductCell p={p} /></div>
                    {p.listed && <Badge tone="muted">{t('suppliers.products.onList')}</Badge>}
                  </label>
                </li>
              ))}
            </ul>
            <Pager control={list.pager} noun={t('suppliers.products.noun')} className="px-0" />
          </>
        )}
      </div>
    </Dialog>
  )
}

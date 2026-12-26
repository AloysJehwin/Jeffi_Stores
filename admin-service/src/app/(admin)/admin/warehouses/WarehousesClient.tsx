'use client'

import { Fragment, useCallback, useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { api, Badge, Card, TabAction, useActionToast } from '@/components/admin/kit'
import { LoadingTable } from '@/components/admin/kit/skeleton'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { localityLine } from '@/lib/site/address-lines'
import type { WarehouseRow } from '@/lib/warehouses/types'
import WarehouseForm from './WarehouseForm'
import { btnDangerSm, btnSm, SyncPills } from './ui'

/** The warehouse list: sync state per delivery provider, counts and row actions. */
export default function WarehousesClient() {
  const t = useTranslations('admin.warehouses')
  const toast = useActionToast()
  const canWrite = useCanWrite('warehouses:write')
  // Abroad the town line follows the warehouse's country ("10115 Berlin"); India keeps "City, State, PIN".
  const abroad = useStoreConfig().region?.isIndia === false
  const place = (w: WarehouseRow) =>
    abroad ? localityLine({ city: w.city, state: w.state, postal_code: w.pincode, country: w.country }) : [w.city, w.state, w.pincode].filter(Boolean).join(', ')
  const [rows, setRows] = useState<WarehouseRow[] | null>(null)
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await api<{ warehouses: WarehouseRow[] }>('/api/admin/warehouses')
    if (r.ok) setRows(r.data.warehouses)
    else toast.error(r.data.error ?? t('loadFailed'))
  }, [toast, t])
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const act = async (id: string, label: string, run: () => ReturnType<typeof api>) => {
    setBusy(id)
    const r = await run()
    setBusy(null)
    toast.result(r, { success: label })
    if (r.ok) load()
  }

  if (!rows) return <LoadingTable rows={4} columns={[t('list.code'), t('list.name'), t('list.location'), t('list.sync')]} />

  return (
    <div className="space-y-4">
      {canWrite && <TabAction onClick={() => setEditing(editing === 'new' ? null : 'new')} icon={<Plus className="h-4 w-4" />} label={t('list.add')} tour="warehouses.add" />}
      {editing === 'new' && <WarehouseForm onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
      {rows.length === 0 && <Card>{<p className="text-sm text-foreground-muted">{t('list.empty')}</p>}</Card>}
      <ul className="space-y-3" data-tour="warehouses.list">
        {rows.map(w => (
          <Fragment key={w.id}>
            <li className="rounded-xl border border-border-default bg-surface-elevated p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm text-accent-500">{w.code}</span>
                    <span className="break-words font-medium text-foreground">{w.name}</span>
                    {w.is_default && <Badge tone="blue">{t('list.default')}</Badge>}
                    {!w.is_active && <Badge tone="muted">{t('list.inactive')}</Badge>}
                  </div>
                  <p className="text-sm text-foreground-secondary"><bdi>{place(w) || t('list.noAddress')}</bdi></p>
                  <p className="text-xs text-foreground-muted">
                    {t('list.counts', { products: w.product_count, orders: w.open_order_count, bins: w.bin_count })}
                  </p>
                  <SyncPills providers={w.providers} />
                </div>
                {canWrite && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={btnSm} onClick={() => setEditing(editing === w.id ? null : w.id)}>{t('list.edit')}</button>
                    <button type="button" className={btnSm} disabled={busy === w.id} onClick={() => act(w.id, t('list.synced'), () => api(`/api/admin/warehouses/${w.id}/sync`, { method: 'POST', json: {} }))}>
                      {t('list.resync')}
                    </button>
                    {!w.is_default && w.is_active && (
                      <button type="button" className={btnSm} disabled={busy === w.id} onClick={() => act(w.id, t('list.defaultSet'), () => api(`/api/admin/warehouses/${w.id}/default`, { method: 'POST', json: {} }))}>
                        {t('list.makeDefault')}
                      </button>
                    )}
                    {!w.is_default && (
                      <button type="button" className={btnSm} disabled={busy === w.id} onClick={() => act(w.id, w.is_active ? t('list.deactivated') : t('list.activated'), () => api(`/api/admin/warehouses/${w.id}`, { method: 'PATCH', json: { is_active: !w.is_active } }))}>
                        {w.is_active ? t('list.deactivate') : t('list.activate')}
                      </button>
                    )}
                    {!w.is_default && confirmDelete !== w.id && (
                      <button type="button" className={btnDangerSm} onClick={() => setConfirmDelete(w.id)}>{t('list.delete')}</button>
                    )}
                    {confirmDelete === w.id && (
                      <>
                        <button type="button" className={btnDangerSm} disabled={busy === w.id} onClick={() => act(w.id, t('list.deleted'), () => api(`/api/admin/warehouses/${w.id}`, { method: 'DELETE' })).then(() => setConfirmDelete(null))}>
                          {t('list.confirmDelete')}
                        </button>
                        <button type="button" className={btnSm} onClick={() => setConfirmDelete(null)}>{t('form.cancel')}</button>
                      </>
                    )}
                  </div>
                )}
              </div>
              {editing === w.id && (
                <div className="mt-4">
                  <WarehouseForm warehouse={w} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />
                </div>
              )}
            </li>
          </Fragment>
        ))}
      </ul>
    </div>
  )
}

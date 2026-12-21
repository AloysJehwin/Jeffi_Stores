'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import AdminSelect from '@/components/admin/AdminSelect'
import { Check, Package, X } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import { FormButton } from '@/components/admin/kit/form'

export default function CreateShipmentButton({ orderId, awbNumber }: { orderId: string; awbNumber?: string | null }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const [loading, setLoading] = useState(false)
  const [awb, setAwb] = useState<string | null>(awbNumber || null)
  const [seenAwb, setSeenAwb] = useState(awbNumber)
  if (seenAwb !== awbNumber) {
    setSeenAwb(awbNumber)
    setAwb(awbNumber || null)
  }
  const [confirming, setConfirming] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [cancelConfirming, setCancelConfirming] = useState(false)
  const [warehouses, setWarehouses] = useState<{ value: string; label: string }[]>([])
  const [pickupLocation, setPickupLocation] = useState('')
  const [providers, setProviders] = useState<{ value: string; label: string }[]>([])
  const [provider, setProvider] = useState('')

  const loadWarehouses = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/delhivery/pickup-locations${id ? `?provider=${id}` : ''}`)
      const data = await res.json()
      const opts = (data.locations || []).map((l: { name: string }) => ({ value: l.name, label: l.name }))
      setWarehouses(opts)
      setPickupLocation(opts[0]?.value || '')
    } catch {
      setWarehouses([])
    }
  }

  const beginConfirm = async () => {
    setConfirming(true)
    // The carrier select shows only when more than one carrier is connected.
    let chosen = provider
    try {
      const data = await fetch('/api/admin/delhivery/providers').then(r => r.json())
      const opts = (data.providers || [])
        .filter((p: { state: string }) => p.state !== 'not_connected')
        .map((p: { id: string; label: string }) => ({ value: p.id, label: p.label }))
      setProviders(opts)
      if (!chosen) chosen = data.defaultProvider || opts[0]?.value || ''
      setProvider(chosen)
    } catch {
      setProviders([])
    }
    await loadWarehouses(chosen)
  }

  const changeProvider = (id: string) => {
    setProvider(id)
    loadWarehouses(id)
  }

  const handleCreate = async () => {
    setConfirming(false)
    setLoading(true)
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/create-shipment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(pickupLocation ? { pickupLocation } : {}), ...(provider ? { provider } : {}) }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.details || data.error || t('orders.shipment.createFailed'))
      setAwb(data.awb)
      toast.success(t('orders.shipment.registered', { awb: data.awb }))
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleCancel = async () => {
    setCancelConfirming(false)
    setCancelling(true)
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/cancel-shipment`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.details || data.error || t('orders.shipment.cancelFailed'))
      setAwb(null)
      toast.success(t('orders.shipment.cancelled'))
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setCancelling(false)
    }
  }

  if (awb) {
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-3 rounded-lg border border-green-500/40 bg-green-500/5 px-4 py-3">
          <Check className="h-5 w-5 shrink-0 text-green-600" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-foreground">{t('orders.shipment.registeredTitle')}</p>
            <p className="mt-0.5 break-all font-mono text-xs text-foreground-muted">{t('orders.shipment.awb', { awb })}</p>
          </div>
        </div>
        {cancelConfirming ? (
          <RequireWrite scope="orders:write">
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-red-500/40 bg-red-500/5 px-4 py-3">
              <p className="flex-1 text-sm text-foreground">{t('orders.shipment.cancelPrompt')}</p>
              <div className="flex shrink-0 gap-2">
                <button type="button" onClick={handleCancel} disabled={cancelling} className="control-sm bg-red-600 font-semibold text-white hover:bg-red-700 disabled:opacity-50">
                  {cancelling ? t('orders.shipment.cancelling') : t('orders.shipment.confirmCancel')}
                </button>
                <button type="button" onClick={() => setCancelConfirming(false)} className="control-sm text-foreground-secondary hover:text-foreground">
                  {t('orders.shipment.keep')}
                </button>
              </div>
            </div>
          </RequireWrite>
        ) : (
          <RequireWrite scope="orders:write">
            <button
              type="button"
              onClick={() => setCancelConfirming(true)}
              disabled={cancelling}
              className="control-md w-full justify-center border border-red-500/40 text-red-600 hover:bg-red-500/10 disabled:opacity-50 dark:text-red-400 sm:w-auto"
            >
              <X className="h-4 w-4" />
              {t('orders.shipment.cancelShipment')}
            </button>
          </RequireWrite>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-2">
      {confirming ? (
        <RequireWrite scope="orders:write">
          <div className="space-y-3 rounded-lg border border-amber-500/40 bg-amber-500/5 px-4 py-3">
            <p className="text-sm text-foreground">{t('orders.shipment.registerPrompt')}</p>
            {providers.length > 1 && (
              <label className="block space-y-1 text-xs font-medium text-foreground-secondary">
                <span className="block">{t('orders.shipment.carrier')}</span>
                <AdminSelect sm value={provider} options={providers} onChange={changeProvider} />
              </label>
            )}
            {warehouses.length > 1 && (
              <label className="block space-y-1 text-xs font-medium text-foreground-secondary">
                <span className="block">{t('orders.shipment.pickupWarehouse')}</span>
                <AdminSelect sm value={pickupLocation} options={warehouses} onChange={setPickupLocation} />
              </label>
            )}
            <div className="flex gap-2">
              <FormButton type="button" onClick={handleCreate} disabled={loading}>
                {tc('actions.confirm')}
              </FormButton>
              <FormButton type="button" variant="secondary" onClick={() => setConfirming(false)}>
                {tc('actions.cancel')}
              </FormButton>
            </div>
          </div>
        </RequireWrite>
      ) : (
        <RequireWrite scope="orders:write">
          <button type="button" onClick={beginConfirm} disabled={loading} className="control-md w-full justify-center bg-accent-500 font-semibold text-white hover:bg-accent-600 disabled:opacity-50 sm:w-auto">
            <Package className="h-4 w-4" />
            {loading ? t('orders.shipment.creating') : t('orders.shipment.create')}
          </button>
        </RequireWrite>
      )}
    </div>
  )
}

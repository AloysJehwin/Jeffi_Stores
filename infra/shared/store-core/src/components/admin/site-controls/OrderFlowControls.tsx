'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import Toggle from '@/components/ui/Toggle'
import AdminSelect from '@/components/admin/AdminSelect'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

// Site Controls › Orders: where a placed order starts, stock validation and the automatic AWB. Orders that go
// straight to processing with stock validation on need every product's storefront stock to follow its units
// (products.inventory_sync), so entering that mode warns first and the save switches stock sync on for all of them.
// That change is kept in the Controls log, and can be restored once the store leaves the mode.

type Status = 'pending' | 'confirmed' | 'processing'

// Abroad there is no cash on delivery, so these two hints read differently.
const ABROAD_HINT = { pending: 'siteControls.abroad.orderPending', confirmed: 'siteControls.abroad.orderConfirmed' } as const

async function save(key: string, value: string): Promise<{ ok: boolean; error?: string; switched?: number }> {
  const res = await fetch('/api/admin/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ key, value }),
  })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, error: data?.error, switched: data?.stockSync?.switched }
}

export default function OrderFlowControls({
  initialStatus,
  initialValidation,
  validationLocked,
  validationLockedHint,
  initialAutoAwb,
  withoutSync,
  restorable = 0,
  channelListings = 0,
}: {
  initialStatus: Status
  initialValidation: boolean
  validationLocked: boolean
  validationLockedHint?: string
  initialAutoAwb: boolean
  /** Physical products with stock sync off. */
  withoutSync: number
  /** Products a forced stock sync changed and not yet restored. */
  restorable?: number
  /** Listings on sales channels, whose stock numbers follow the validation switch. */
  channelListings?: number
}) {
  const router = useRouter()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const canWrite = useCanWrite('settings:write')
  // Automatic AWBs come from the Indian couriers; a store abroad books its own tracking numbers.
  const isIndia = useStoreIsIndia()
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const statusOptions: { value: Status; label: string }[] = [
    { value: 'pending', label: tc('status.pending') },
    { value: 'confirmed', label: t('siteControls.orderFlow.confirmed') },
    { value: 'processing', label: tc('status.processing') },
  ]
  const [status, setStatus] = useState<Status>(initialStatus)
  const [validation, setValidation] = useState(initialValidation)
  const [autoAwb, setAutoAwb] = useState(initialAutoAwb)
  const [busy, setBusy] = useState<string | null>(null)

  const strict = status === 'processing' && validation

  /** Entering "processing with stock validation" with products not yet synced: say what will happen first. */
  async function confirmStockSync(next: { status: Status; validation: boolean }, also?: string): Promise<boolean> {
    if (!(next.status === 'processing' && next.validation) || strict || withoutSync === 0) return true
    return confirm({
      title: t('siteControls.orderFlow.confirmTitle'),
      message: [t('siteControls.orderFlow.confirmMessage', { count: withoutSync }), also].filter(Boolean).join(' '),
      confirmLabel: t('siteControls.orderFlow.confirmLabel'),
    })
  }

  async function apply(key: string, value: string, label: string, revert: () => void) {
    setBusy(key)
    const r = await save(key, value)
    setBusy(null)
    if (!r.ok) {
      revert()
      showToast(r.error || t('siteControls.toast.saveFailed'), 'error')
      return
    }
    showToast(r.switched ? t('siteControls.orderFlow.savedSwitched', { label, count: r.switched }) : t('siteControls.orderFlow.saved', { label }), 'success')
    router.refresh()
  }

  async function onStatus(next: string) {
    const prev = status
    const s = next as Status
    if (!(await confirmStockSync({ status: s, validation }))) return
    setStatus(s)
    await apply('order_default_status', s, t('siteControls.orderFlow.status'), () => setStatus(prev))
  }

  async function onValidation(next: boolean) {
    if (validationLocked) return
    // i18n-keys: admin.core.siteControls.orderFlow.channelsMessageOn, admin.core.siteControls.orderFlow.channelsMessageOff
    const channels = channelListings > 0 ? t(`siteControls.orderFlow.channelsMessage${next ? 'On' : 'Off'}`, { count: channelListings }) : undefined
    const syncs = next && status === 'processing' && withoutSync > 0
    if (syncs || !channels) {
      if (!(await confirmStockSync({ status, validation: next }, channels))) return
    } else if (
      !(await confirm({
        title: next ? t('siteControls.orderFlow.channelsTitleOn') : t('siteControls.orderFlow.channelsTitleOff'),
        message: channels,
        confirmLabel: next ? t('siteControls.orderFlow.confirmLabel') : t('siteControls.orderFlow.confirmLabelOff'),
      }))
    )
      return
    setValidation(next)
    await apply('feature_inventory_validation_enabled', next ? 'true' : 'false', t('siteControls.orderFlow.validation'), () => setValidation(!next))
  }

  async function onAutoAwb(next: boolean) {
    setAutoAwb(next)
    await apply('feature_auto_awb_enabled', next ? 'true' : 'false', t('siteControls.orderFlow.autoShipment'), () => setAutoAwb(!next))
  }

  async function syncAll() {
    setBusy('sync')
    const res = await fetch('/api/admin/settings/stock-sync', { method: 'POST', credentials: 'include' }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    setBusy(null)
    if (!res?.ok) return showToast(data?.error || t('siteControls.orderFlow.syncFailed'), 'error')
    showToast(t('siteControls.orderFlow.switched', { count: data.switched }), 'success')
    router.refresh()
  }

  async function restore() {
    const ok = await confirm({
      title: t('siteControls.orderFlow.restore'),
      message: t('siteControls.orderFlow.restoreMessage', { count: restorable }),
      confirmLabel: t('siteControls.orderFlow.restore'),
    })
    if (!ok) return
    setBusy('restore')
    const res = await fetch('/api/admin/settings/stock-sync', { method: 'DELETE', credentials: 'include' }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    setBusy(null)
    if (!res?.ok) return showToast(data?.error || t('siteControls.orderFlow.restoreFailed'), 'error')
    showToast(t('siteControls.orderFlow.restored', { count: data.restored }), 'success')
    router.refresh()
  }

  const row = `flex items-center justify-between gap-3 p-4 bg-surface-secondary rounded-lg border border-border-default ${!canWrite ? 'opacity-60' : ''}`
  const title = 'text-sm font-semibold text-foreground'
  const hint = 'text-xs text-foreground-muted mt-0.5'

  return (
    <div className="space-y-3">
      <div data-list-card="" className={row}>
        <div className="min-w-0">
          <p className={title}>{t('siteControls.orderFlow.status')}</p>
          {/* i18n-keys: admin.core.siteControls.orderFlow.hints.* */}
          <p className={hint}>{isIndia || !(status in ABROAD_HINT) ? t(`siteControls.orderFlow.hints.${status}`) : t(ABROAD_HINT[status as keyof typeof ABROAD_HINT])}</p>
        </div>
        <AdminSelect className="shrink-0" value={status} options={statusOptions} onChange={onStatus} disabled={!!busy || !canWrite} sm ariaLabel={t('siteControls.orderFlow.status')} />
      </div>

      <div data-list-card="" className={`${row} ${validationLocked ? 'opacity-60' : ''}`}>
        <div className="min-w-0">
          <p className={title}>{t('siteControls.orderFlow.validation')}</p>
          <p className={hint}>
            {validationLocked && validationLockedHint
              ? validationLockedHint
              : t('siteControls.orderFlow.validationHint')}
          </p>
          <p className={hint}>{t(validation ? 'siteControls.orderFlow.channelsFollow' : 'siteControls.orderFlow.channelsOwn')}</p>
        </div>
        <Toggle ariaLabel={t('siteControls.orderFlow.validation')} checked={validation} onChange={onValidation} disabled={!!busy || validationLocked || !canWrite} />
      </div>

      {isIndia && (
        <div data-list-card="" className={row}>
          <div className="min-w-0">
            <p className={title}>{t('siteControls.orderFlow.autoAwb')}</p>
            <p className={hint}>{t('siteControls.orderFlow.autoAwbHint')}</p>
          </div>
          <Toggle ariaLabel={t('siteControls.orderFlow.autoShipment')} checked={autoAwb} onChange={onAutoAwb} disabled={!!busy || !canWrite} />
        </div>
      )}

      {!strict && restorable > 0 && canWrite && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-default bg-surface-elevated p-4">
          <p className="min-w-0 flex-1 text-sm text-foreground-secondary">{t('siteControls.orderFlow.restoreHint', { count: restorable })}</p>
          <button
            type="button"
            onClick={restore}
            disabled={!!busy}
            className="h-control-sm max-md:h-control whitespace-nowrap rounded-lg border border-border-default px-3 text-xs font-semibold text-foreground hover:bg-surface-secondary disabled:opacity-60"
          >
            {t('siteControls.orderFlow.restore')}
          </button>
        </div>
      )}

      {status === 'processing' && (
        <div
          className={`flex items-start gap-3 rounded-lg border p-4 text-sm ${
            !validation || withoutSync === 0 ? 'border-border-default bg-surface-elevated' : 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/20'
          }`}
        >
          {!validation ? (
            <p className="text-foreground-secondary">{t('siteControls.orderFlow.validationOff')}</p>
          ) : withoutSync === 0 ? (
            <>
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-600" />
              <p className="text-foreground-secondary">{t('siteControls.orderFlow.allSynced')}</p>
            </>
          ) : (
            <>
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-foreground">
                  {t('siteControls.orderFlow.unsynced', { count: withoutSync })}
                </p>
                {canWrite && (
                  <button
                    type="button"
                    onClick={syncAll}
                    disabled={!!busy}
                    className="h-control-sm max-md:h-control whitespace-nowrap rounded-lg bg-accent-500 px-3 text-xs font-semibold text-white hover:bg-accent-600 disabled:opacity-60"
                  >
                    {busy === 'sync' ? t('siteControls.orderFlow.switchingOn') : t('siteControls.orderFlow.switchOnAll')}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

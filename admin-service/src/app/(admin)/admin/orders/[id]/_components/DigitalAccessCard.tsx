'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { Card } from '@/components/admin/kit/layout'
import RowActions from '@/components/admin/RowActions'
import { useActionToast } from '@/components/admin/kit/toast'

export interface DigitalAccessLine {
  order_item_id: string
  product_name: string
  status: string | null
  granted_at: string | null
  revoked_at: string | null
  revoke_reason: string | null
  access_expires_at: string | null
}

export default function DigitalAccessCard({ orderId, initial }: { orderId: string; initial: DigitalAccessLine[] }) {
  const t = useTranslations('admin.commerce')
  const f = createFormatters(useLocale())
  const fmt = (d: string | null) => (d ? f.date(d, { dateStyle: 'medium', timeStyle: 'short' }) : '—')
  const [lines, setLines] = useState(initial)
  // A page refresh brings new lines.
  const [seen, setSeen] = useState(initial)
  if (seen !== initial) {
    setSeen(initial)
    setLines(initial)
  }
  const toast = useActionToast()
  const [busy, setBusy] = useState<string | null>(null)

  const act = async (action: 'revoke' | 'grant', orderItemIds?: string[]) => {
    const key = action + (orderItemIds?.[0] ?? '')
    setBusy(key)
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/entitlements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, orderItemIds }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error || t('orders.digitalAccess.failed'))
        return
      }
      setLines(data.entitlements)
      toast.success(action === 'grant' ? t('orders.digitalAccess.granted') : t('orders.digitalAccess.revoked'))
    } catch {
      toast.error(t('orders.digitalAccess.failed'))
    } finally {
      setBusy(null)
    }
  }

  const anyInactive = lines.some(l => l.status !== 'active')

  return (
    <Card
      title={t('orders.digitalAccess.title')}
      flush
      action={
        anyInactive && (
          <RequireWrite scope="orders:write">
            <button type="button" onClick={() => act('grant')} disabled={busy !== null} className="control-sm border border-green-500/40 font-semibold text-green-700 hover:bg-green-500/10 disabled:opacity-50 dark:text-green-400">
              {busy === 'grant' ? t('orders.digitalAccess.granting') : t('orders.digitalAccess.regrant')}
            </button>
          </RequireWrite>
        )
      }
    >
      <div className="divide-y divide-border-default border-t border-border-default">
        {lines.map(l => (
          <div key={l.order_item_id} className="flex items-start justify-between gap-3 px-4 py-3 text-sm sm:px-5">
            <div className="min-w-0">
              <p className="font-medium text-foreground truncate" title={l.product_name}>{l.product_name}</p>
              <p className="text-xs text-foreground-muted mt-0.5">
                {l.status === 'active' ? (
                  <span className="text-green-600 dark:text-green-400 font-medium">{t('orders.digitalAccess.active')}</span>
                ) : l.status === 'revoked' ? (
                  <span className="text-red-600 dark:text-red-400 font-medium">
                    {l.revoke_reason ? t('orders.digitalAccess.revokedStateReason', { reason: l.revoke_reason }) : t('orders.digitalAccess.revokedState')}
                  </span>
                ) : (
                  <span>{l.status ?? t('orders.digitalAccess.notGranted')}</span>
                )}
                {' · '}
                {t('orders.digitalAccess.grantedOn', { date: fmt(l.granted_at) })}
                {l.revoked_at && ` · ${t('orders.digitalAccess.revokedOn', { date: fmt(l.revoked_at) })}`}
                {l.access_expires_at && ` · ${t('orders.digitalAccess.expiresOn', { date: fmt(l.access_expires_at) })}`}
              </p>
            </div>
            {l.status === 'active' && (
              <RequireWrite scope="orders:write">
                <RowActions
                  className="shrink-0"
                  actions={[
                    {
                      key: 'revoke',
                      kind: 'revoke',
                      confirm: {
                        title: t('orders.digitalAccess.revokeTitle'),
                        message: t('orders.digitalAccess.revokeMessage', { product: l.product_name }),
                        confirmLabel: t('orders.digitalAccess.revoke'),
                        variant: 'danger',
                      },
                      disabled: busy !== null,
                      busy: busy === 'revoke' + l.order_item_id,
                      onSelect: () => act('revoke', [l.order_item_id]),
                    },
                  ]}
                />
              </RequireWrite>
            )}
          </div>
        ))}
      </div>
    </Card>
  )
}

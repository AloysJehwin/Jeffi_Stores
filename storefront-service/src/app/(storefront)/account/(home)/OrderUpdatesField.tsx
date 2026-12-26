'use client'

import { useId, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatList } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import type { OrderUpdates } from '@/lib/messaging/abroad'
import { CHANNEL_LABEL } from '@/lib/messaging/audiences'

/** How a shopper of a store outside India gets order updates besides the email. Drawn only where the store has an SMS
 *  or WhatsApp number of its own; a channel is a choice once it reaches the shopper's verified phone. */
export default function OrderUpdatesField({ updates, verified, className = '' }: { updates: OrderUpdates; verified: boolean; className?: string }) {
  const t = useTranslations('account')
  const locale = useLocale()
  const { refreshUser } = useAuth()
  const { showToast } = useToast()
  const [busy, setBusy] = useState(false)
  const id = useId()
  const channels = formatList(updates.offered.map(c => CHANNEL_LABEL[c]), locale, 'disjunction')

  async function choose(next: string) {
    if (next === updates.channel) return
    setBusy(true)
    try {
      const res = await fetch('/api/user/update', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notificationChannel: next }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error)
      await refreshUser()
      showToast(t('home.saved'), 'success')
    } catch (e) {
      showToast((e instanceof Error && e.message) || t('home.errors.update'), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={className}>
      {/* i18n-keys: account.home.updates.* */}
      <AdminSelect
        id={id}
        label={t('home.updates.label')}
        value={updates.channel}
        disabled={busy || !updates.reachable.length}
        onChange={next => void choose(next)}
        options={(['email', ...updates.reachable] as const).map(c => ({ value: c, label: t(`home.updates.${c}`) }))}
      />
      {!updates.reachable.length && (
        <p className="mt-1.5 text-xs text-foreground-muted">
          {verified ? t('home.updates.unreachable', { channels }) : t('home.updates.verify', { channels })}
        </p>
      )}
    </div>
  )
}

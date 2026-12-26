'use client'

import { useState } from 'react'
import { Ban } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { SupportSession } from '@/lib/support/types'
import { chatPath, wa } from '../api'

/** Replaces the composer for a blocked contact. */
export default function BlockedBar({ chatId, onUnblocked }: { chatId: string; onUnblocked: (c: SupportSession | null) => void }) {
  const t = useTranslations('admin.customers')
  const toast = useActionToast()
  const canWrite = useCanWrite('whatsapp')
  const [busy, setBusy] = useState(false)
  const unblock = async () => {
    setBusy(true)
    const r = await wa.api<{ chat?: SupportSession }>(chatPath(chatId, 'block'), 'POST', { blocked: false })
    setBusy(false)
    if (r.ok) onUnblocked(r.data.chat ?? null)
    else toast.error(r.error ?? t('waThread.blocked.failed'))
  }
  return (
    <div className="shrink-0 flex items-center gap-3 border-t border-border-default bg-surface px-3 py-3">
      <Ban className="w-4 h-4 shrink-0 text-red-500" />
      <p className="flex-1 min-w-0 text-sm text-foreground-secondary">{t('waThread.blocked.text')}</p>
      {canWrite && (
        <button type="button" onClick={unblock} disabled={busy} className="h-control rounded-lg border border-border-default px-3 text-xs font-medium text-foreground hover:bg-surface-secondary disabled:opacity-50">
          {busy ? t('waThread.blocked.unblocking') : t('waThread.blocked.unblock')}
        </button>
      )}
    </div>
  )
}

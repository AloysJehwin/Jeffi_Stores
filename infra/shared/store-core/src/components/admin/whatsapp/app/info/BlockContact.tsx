'use client'

import { useState } from 'react'
import { Ban } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { SupportSession } from '@/lib/support/types'
import { waApi } from '../api'

/** Block / Unblock the contact on the store's number, with an inline confirm. */
export default function BlockContact({ chat, onChatChange }: { chat: SupportSession; onChatChange: (c: SupportSession) => void }) {
  const toast = useActionToast()
  const canWrite = useCanWrite('whatsapp')
  const t = useTranslations('admin.customers')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const blocked = !!chat.blocked

  const run = async () => {
    setBusy(true)
    const r = await waApi<{ chat?: SupportSession }>(`chats/${chat.id}/block`, 'POST', { blocked: !blocked })
    setBusy(false)
    setConfirming(false)
    if (r.ok && r.data.chat) {
      onChatChange(r.data.chat)
      toast.success(blocked ? t('waApp.block.unblocked') : t('waApp.block.blocked'))
    } else toast.error(r.error ?? (blocked ? t('waApp.block.unblockFailed') : t('waApp.block.blockFailed')))
  }

  if (!canWrite) return blocked ? <p className="px-4 py-3 text-xs text-foreground-muted">{t('waApp.block.isBlocked')}</p> : null
  return (
    <div className="px-4 py-3">
      {!confirming ? (
        <button type="button" onClick={() => setConfirming(true)} className={`inline-flex items-center gap-1.5 text-sm font-medium ${blocked ? 'text-foreground' : 'text-red-600 dark:text-red-400'}`}>
          <Ban className="h-4 w-4" /> {blocked ? t('waApp.block.unblock') : t('waApp.block.block')}
        </button>
      ) : (
        <div className="rounded-lg border border-red-500/40 bg-red-500/5 px-3 py-3 text-sm">
          <p className="text-foreground">{blocked ? t('waApp.block.unblockConfirm') : t('waApp.block.blockConfirm')}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={run} className="inline-flex h-control items-center rounded-lg bg-red-600 px-3 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50 whitespace-nowrap">
              {busy ? t('waApp.working') : blocked ? t('waApp.block.yesUnblock') : t('waApp.block.yesBlock')}
            </button>
            <button type="button" disabled={busy} onClick={() => setConfirming(false)} className="h-control rounded-lg border border-border-default px-3 text-xs font-medium text-foreground-secondary hover:bg-surface-secondary">
              {t('waApp.cancel')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

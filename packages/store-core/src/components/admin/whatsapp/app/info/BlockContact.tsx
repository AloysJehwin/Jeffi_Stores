'use client'

import { useState } from 'react'
import { Ban } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { SupportSession } from '@/lib/support/types'
import { waApi } from '../api'

/** Block / Unblock the contact on the store's number, with an inline confirm. */
export default function BlockContact({ chat, onChatChange }: { chat: SupportSession; onChatChange: (c: SupportSession) => void }) {
  const toast = useActionToast()
  const canWrite = useCanWrite('whatsapp')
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
      toast.success(blocked ? 'Contact unblocked' : 'Contact blocked')
    } else toast.error(r.error ?? (blocked ? 'Could not unblock' : 'Could not block'))
  }

  if (!canWrite) return blocked ? <p className="px-4 py-3 text-xs text-foreground-muted">This contact is blocked.</p> : null
  return (
    <div className="px-4 py-3">
      {!confirming ? (
        <button type="button" onClick={() => setConfirming(true)} className={`inline-flex items-center gap-1.5 text-sm font-medium ${blocked ? 'text-foreground' : 'text-red-600 dark:text-red-400'}`}>
          <Ban className="h-4 w-4" /> {blocked ? 'Unblock contact' : 'Block contact'}
        </button>
      ) : (
        <div className="rounded-lg border border-red-500/40 bg-red-500/5 px-3 py-3 text-sm">
          <p className="text-foreground">{blocked ? 'Unblock this contact? They can message you again.' : 'Block this contact? They will not be able to message you on this number, and you cannot message them until you unblock.'}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={run} className="inline-flex h-8 items-center rounded-lg bg-red-600 px-3 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50 whitespace-nowrap">
              {busy ? 'Working…' : blocked ? 'Yes, unblock' : 'Yes, block'}
            </button>
            <button type="button" disabled={busy} onClick={() => setConfirming(false)} className="h-8 rounded-lg border border-border-default px-3 text-xs font-medium text-foreground-secondary hover:bg-surface-secondary">
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

'use client'

import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { WaQuickReply } from '@/lib/support/inbox-types'
import { fillName, loadLocalReplies } from './quick-replies'

/** The team's replies as a list above the composer; picking one fills the box. */
export default function QuickRepliesPanel({ name, replies, loaded, onPick, onImport }: { name: string; replies: WaQuickReply[]; loaded: boolean; onPick: (t: string) => void; onImport: () => Promise<number> }) {
  const toast = useActionToast()
  const canWrite = useCanWrite('whatsapp')
  const [busy, setBusy] = useState(false)
  const local = useMemo(() => (loaded && !replies.length ? loadLocalReplies() : []), [loaded, replies.length])

  const run = async () => {
    setBusy(true)
    const n = await onImport()
    setBusy(false)
    if (n) toast.success(`Added ${n} quick ${n === 1 ? 'reply' : 'replies'} to the team list`)
    else toast.error('Could not add your saved replies')
  }

  return (
    <div role="dialog" aria-label="Quick replies" className="absolute bottom-full mb-2 left-0 z-20 w-[min(22rem,88vw)] rounded-xl border border-border-default bg-surface-elevated shadow-xl overflow-hidden">
      <div className="px-3 py-2 border-b border-border-default">
        <p className="text-xs font-semibold text-foreground-secondary">Quick replies</p>
        <p className="text-[11px] text-foreground-muted">Type / in the message to search them. Manage them in WhatsApp settings.</p>
      </div>
      <ul className="max-h-56 overflow-y-auto p-1.5 space-y-0.5">
        {replies.map(r => (
          <li key={r.id}>
            <button type="button" onClick={() => onPick(fillName(r.body, name))} className="w-full text-left text-xs text-foreground-secondary hover:text-foreground hover:bg-surface-secondary rounded-lg px-2.5 py-2">
              <span className="block font-medium text-foreground">/{r.shortcut}</span>
              <span className="block line-clamp-2">{r.body}</span>
            </button>
          </li>
        ))}
        {!loaded && <li className="px-2.5 py-2 text-xs text-foreground-muted">Loading…</li>}
        {loaded && !replies.length && <li className="px-2.5 py-2 text-xs text-foreground-muted">No quick replies yet.</li>}
      </ul>
      {local.length > 0 && canWrite && (
        <div className="p-2 border-t border-border-default">
          <button type="button" onClick={run} disabled={busy} className="w-full inline-flex items-center justify-center gap-1.5 h-8 rounded-lg border border-border-default text-xs font-medium text-foreground hover:bg-surface-secondary disabled:opacity-50">
            <Download className="w-3.5 h-3.5" /> {busy ? 'Adding…' : `Add my ${local.length} saved ${local.length === 1 ? 'reply' : 'replies'} to the team list`}
          </button>
        </div>
      )}
    </div>
  )
}

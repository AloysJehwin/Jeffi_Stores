'use client'

import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { WaQuickReply } from '@/lib/support/inbox-types'
import { fillName, loadLocalReplies } from './quick-replies'

/** The team's replies as a list above the composer; picking one fills the box. */
export default function QuickRepliesPanel({ name, replies, loaded, onPick, onImport }: { name: string; replies: WaQuickReply[]; loaded: boolean; onPick: (t: string) => void; onImport: () => Promise<number> }) {
  const t = useTranslations('admin.customers')
  const toast = useActionToast()
  const canWrite = useCanWrite('whatsapp')
  const [busy, setBusy] = useState(false)
  const local = useMemo(() => (loaded && !replies.length ? loadLocalReplies() : []), [loaded, replies.length])

  const run = async () => {
    setBusy(true)
    const n = await onImport()
    setBusy(false)
    if (n) toast.success(t('waThread.quick.added', { count: n, n: formatNumber(n) }))
    else toast.error(t('waThread.quick.addFailed'))
  }

  return (
    <div role="dialog" aria-label={t('waThread.quick.title')} className="absolute bottom-full mb-2 left-0 z-20 w-[min(22rem,88vw)] rounded-xl border border-border-default bg-surface-elevated shadow-xl overflow-hidden">
      <div className="px-3 py-2 border-b border-border-default">
        <p className="text-xs font-semibold text-foreground-secondary">{t('waThread.quick.title')}</p>
        <p className="text-[11px] text-foreground-muted">{t('waThread.quick.hint')}</p>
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
        {!loaded && <li className="px-2.5 py-2 text-xs text-foreground-muted">{t('waThread.quick.loading')}</li>}
        {loaded && !replies.length && <li className="px-2.5 py-2 text-xs text-foreground-muted">{t('waThread.quick.empty')}</li>}
      </ul>
      {local.length > 0 && canWrite && (
        <div className="p-2 border-t border-border-default">
          <button type="button" onClick={run} disabled={busy} className="w-full inline-flex items-center justify-center gap-1.5 h-8 rounded-lg border border-border-default text-xs font-medium text-foreground hover:bg-surface-secondary disabled:opacity-50">
            <Download className="w-3.5 h-3.5" /> {busy ? t('waThread.quick.adding') : t('waThread.quick.importMine', { count: local.length, n: formatNumber(local.length) })}
          </button>
        </div>
      )}
    </div>
  )
}

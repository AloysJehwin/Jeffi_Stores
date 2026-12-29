'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { api, btnGhost } from '@/components/admin/kit/core'
import { ConfirmDialog } from '@/components/admin/kit/dialog'
import { useActionToast } from '@/components/admin/kit/toast'
import type { OutreachContact, OutreachEvent } from '@controller/lib/outreach/types'
import { API, maskPhone } from './shared'
import { useOutreachText } from './outreach-text'

type Evidence = 'consent' | 'checked'
const EVIDENCE: readonly Evidence[] = ['consent', 'checked']

/** Who cleared the number for advertising calls, when and how: the newest `dnd_checked` event. */
export function dndEvidence(events: OutreachEvent[]): { evidence: Evidence; by: string; at: string } | null {
  const e = events.find(x => x.kind === 'dnd_checked')
  const d = e?.data ?? {}
  if (!e || !EVIDENCE.includes(d.evidence as Evidence)) return null
  return { evidence: d.evidence as Evidence, by: typeof d.by === 'string' && d.by ? d.by : (e.actor ?? '-'), at: e.created_at }
}

/** A contact's DND field: its state and who cleared it how; on an unchecked number, the person's word that clears it. */
export default function DndCheck<D>({ contact, events, canWrite, onDone }: { contact: OutreachContact; events: OutreachEvent[]; canWrite: boolean; onDone: (detail: D) => void }) {
  const t = useTranslations('controller.workflows.executions.dnd')
  const tx = useTranslations('controller.console')
  const text = useOutreachText()
  const toast = useActionToast()
  const [asked, setAsked] = useState<Evidence | null>(null)
  const [busy, setBusy] = useState(false)
  const said = contact.dnd_status === 'clear' ? dndEvidence(events) : null

  async function mark(evidence: Evidence) {
    setBusy(true)
    const { ok, data } = await api<D & { error?: string }>(`${API}/contacts/${contact.id}`, { method: 'PATCH', json: { action: 'dnd_checked', evidence } })
    setBusy(false)
    if (!ok) return toast.error(data.error || tx('outreach.contact.updateFailed'))
    onDone(data)
    toast.success(t('saved'))
  }

  return (
    <div className="space-y-1">
      <span>{text.dndState(contact.dnd_status)}</span>
      {said && <p className="break-words text-xs text-foreground-muted" data-testid="dnd-evidence">{t('clearedBy', { name: said.by, date: text.when(said.at), how: t(`how.${said.evidence}`) })}</p>}
      {canWrite && contact.dnd_status === 'unknown' && (
        <div className="space-y-1" data-testid="dnd-mark">
          <p className="text-xs text-amber-700 dark:text-amber-400">{t('unchecked')}</p>
          <div className="flex flex-wrap gap-2">
            {EVIDENCE.map(e => (
              <button key={e} type="button" className={btnGhost} disabled={busy} onClick={() => setAsked(e)}>
                {t(e)}
              </button>
            ))}
          </div>
        </div>
      )}
      <ConfirmDialog
        open={!!asked}
        title={t('confirmTitle', { phone: maskPhone(contact.phone) })}
        message={t('confirmMessage', { choice: asked ? t(asked) : '' })}
        confirmLabel={t('confirm')}
        onClose={yes => {
          const e = asked
          setAsked(null)
          if (yes && e) mark(e)
        }}
      />
    </div>
  )
}

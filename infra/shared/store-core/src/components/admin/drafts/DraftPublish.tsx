'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useActionToast, type BulkAction } from '@/components/admin/kit'
import type { DraftListItem } from '@/hooks/useDraftsList'
import type { MergeConflict } from '@/lib/admin/draft-merge'
import { isNewEntityDraft } from '@/lib/admin/draft-publish'
import MergeDialog from './MergeDialog'

// Publish on a drafts row (and for several rows at once), with the checks and errors of the old
// "Ready to publish" rows: confirm first, a merge dialog on conflicting edits, the error under the row.

type Outcome = { ok: true } | { ok: false; conflicts?: MergeConflict[]; error: string | null }

async function send(r: DraftListItem): Promise<Outcome> {
  const p = r.publish!
  try {
    const res = await fetch(p.path, {
      method: p.method,
      credentials: 'include',
      ...(p.body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p.body) } : {}),
    })
    const data = await res.json().catch(() => ({}))
    if (res.status === 409 && data.code === 'DRAFT_CONFLICT') return { ok: false, conflicts: data.conflicts ?? [], error: null }
    return res.ok ? { ok: true } : { ok: false, error: data.error || null }
  } catch {
    return { ok: false, error: null }
  }
}

// Types finished in their own editor (no publish on the row); values are keys under drafts.oneList.finish.
// Invoices are left out: their page adds Finalize to the row.
const FINISH: Record<string, string> = {
  quotation: 'quotation',
  purchase_order: 'purchaseOrder',
  po_new: 'poNew',
  po_receive: 'poReceive',
  cash_sale: 'cashSale',
  scenario: 'wizard',
  google_ads_campaign: 'wizard',
  meta_ads_campaign: 'wizard',
  mailer: 'mailer',
  rfq_reply: 'rfqReply',
  campaign: 'broadcast',
}

/** Why this row has no Publish, for those who may write: finished in its editor, or someone else holds it. */
export function NotReadyNote({ r }: { r: DraftListItem }) {
  const t = useTranslations('admin.core')
  const writer = useCanWrite(r.writeScope)
  if (r.canPublish || !writer) return null
  const finish = !r.publish ? FINISH[r.resourceType] : null
  const holder = r.publish && r.lock?.ownerId && r.lock.ownerCanEdit && !r.isMine ? (r.lock.ownerName ?? t('drafts.table.anotherAdmin')) : null
  if (!finish && !holder) return null
  return (
    <p className="whitespace-normal text-end text-[11px] text-foreground-muted md:max-w-[16rem]">
      {/* i18n-keys: admin.core.drafts.oneList.finish.* */}
      {finish ? t(`drafts.oneList.finish.${finish}`) : t('drafts.oneList.heldReason', { name: holder! })}
    </p>
  )
}

/** What the draft changes: a count of fields, or that the entity was never published. */
export function ChangesNote({ r }: { r: DraftListItem }) {
  const t = useTranslations('admin.core')
  if (isNewEntityDraft(r.resourceType, r.resourceId, r.ref ?? null)) return <span>{t('drafts.oneList.newEntity')}</span>
  if (r.changes) return <span>{t('drafts.oneList.changes', { count: r.changes })}</span>
  return null
}

const green =
  'control-sm inline-flex items-center whitespace-nowrap bg-green-600 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50'

export function PublishButton({ r, onDone }: { r: DraftListItem; onDone: () => void }) {
  const t = useTranslations('admin.core')
  const confirm = useConfirm()
  const toast = useActionToast()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [conflicts, setConflicts] = useState<MergeConflict[] | null>(null)
  if (!r.canPublish || !r.publish) return null
  const isNew = isNewEntityDraft(r.resourceType, r.resourceId, r.ref ?? null)
  const publish = async () => {
    const ok = await confirm({
      message: t(isNew ? 'drafts.oneList.publishNewConfirm' : 'drafts.oneList.publishConfirm', { name: r.label }),
      confirmLabel: t('drafts.publish'),
    })
    if (!ok) return
    setBusy(true)
    setError(null)
    const out = await send(r)
    setBusy(false)
    if (out.ok) {
      toast.success(t('drafts.oneList.published', { name: r.label }))
      onDone()
    } else if (out.conflicts) setConflicts(out.conflicts)
    else setError(out.error || t('drafts.publishFailed'))
  }
  return (
    <>
      <button type="button" className={green} disabled={busy} onClick={publish}>
        {busy ? t('drafts.publishing') : t('drafts.publish')}
      </button>
      {error && <p role="alert" className="w-full text-end text-xs text-red-600 [overflow-wrap:anywhere] dark:text-red-400">{error}</p>}
      {conflicts && (
        <MergeDialog
          open
          conflicts={conflicts}
          publishPath={r.publish.path}
          extraBody={r.publish.body}
          onClose={() => setConflicts(null)}
          onDone={() => {
            setConflicts(null)
            onDone()
          }}
        />
      )}
    </>
  )
}

/** Rows a bulk discard leaves out: someone else is editing them, or a purchase order (cancelled one at a time, with its own question). */
export function bulkDiscardLeftOut(rows: DraftListItem[]) {
  const orders = rows.filter(r => r.resourceType === 'purchase_order')
  const held = rows.filter(r => r.resourceType !== 'purchase_order' && !!r.lock?.ownerId && r.lock.ownerCanEdit && !r.isMine)
  return { held, orders, skip: new Set([...orders, ...held]) }
}

/** Publish / delete for the ticked rows; each row gets its own outcome, conflicts are left to its editor. */
export function useDraftBulkActions(onDone: () => void): BulkAction<DraftListItem>[] {
  const t = useTranslations('admin.core')
  const toast = useActionToast()
  const report = (done: number, failed: string[], doneKey: string) => {
    if (done) toast.success(t(doneKey, { count: done }))
    if (failed.length) toast.error(t('drafts.oneList.bulkFailed', { count: failed.length, names: failed.join(', ') }))
    onDone()
  }
  return [
    {
      key: 'publish',
      label: t('drafts.publish'),
      confirm: t('drafts.oneList.bulkPublishConfirm'),
      onRun: async rows => {
        let done = 0
        const failed: string[] = []
        for (const r of rows) {
          if (!r.canPublish || !r.publish) {
            failed.push(r.label)
            continue
          }
          const out = await send(r)
          if (out.ok) done++
          else failed.push(out.conflicts ? t('drafts.oneList.conflictName', { name: r.label }) : r.label)
        }
        report(done, failed, 'drafts.oneList.bulkPublished')
      },
    },
    {
      key: 'delete',
      label: t('drafts.discard'),
      danger: true,
      confirm: rows => {
        const { held, orders } = bulkDiscardLeftOut(rows)
        return [
          t('drafts.oneList.bulkDiscardConfirm'),
          held.length ? t('drafts.oneList.bulkDiscardHeld', { count: held.length }) : '',
          orders.length ? t('drafts.oneList.bulkDiscardOrders', { count: orders.length }) : '',
        ].filter(Boolean).join('\n\n')
      },
      onRun: async rows => {
        let done = 0
        const failed: string[] = []
        const { skip } = bulkDiscardLeftOut(rows)
        for (const r of rows) {
          if (skip.has(r)) continue
          if (!r.canDiscard) {
            failed.push(r.label)
            continue
          }
          const res = await fetch(`/api/admin/draft-locks/${r.resourceType}/${r.resourceId}`, { method: 'DELETE', credentials: 'include' }).catch(() => null)
          if (res?.ok) done++
          else failed.push(r.label)
        }
        report(done, failed, 'drafts.oneList.bulkDiscarded')
      },
    },
  ]
}

'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { RefreshCw, Undo2 } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, badgeCls, ConfirmDialog, Dialog, FormButton, useActionToast } from '@/components/admin/kit'
import { useOverviewData } from '@/components/admin/overview/kit'
import type { BankImportRow } from '@/lib/finance/bank-reconciliation/types'
import { errorKey, rupees, useDay } from './bank-ui'

/** Imported statements (with undo) and running the matcher again. */
export function BankToolsDialog({ open, onClose, accountId, onChanged }: { open: boolean; onClose: () => void; accountId: string | null; onChanged: () => void }) {
  const t = useTranslations('admin.commerce.financial.bank')
  const canWrite = useCanWrite('financial:write')
  const toast = useActionToast()
  const day = useDay()
  const imports = useOverviewData<{ imports: BankImportRow[] }>(open ? `/api/admin/financial/bank/imports${accountId ? `?accountId=${accountId}` : ''}` : null)
  const [busy, setBusy] = useState<string | null>(null)
  const [undo, setUndo] = useState<BankImportRow | null>(null)

  async function rerun() {
    setBusy('rerun')
    const r = await api<{ autoMatched: number; suggested: number; categorized: number }>('/api/admin/financial/bank/reconcile', { method: 'POST', json: accountId ? { accountId } : {} })
    setBusy(null)
    if (!r.ok) return toast.error(t(errorKey(r.data.error)))
    toast.success(t('tools.rerunDone', { linked: r.data.autoMatched, suggested: r.data.suggested, categorized: r.data.categorized }))
    onChanged()
  }

  async function undoImport(row: BankImportRow) {
    setBusy(row.id)
    const r = await api<{ removed: number; kept: number }>(`/api/admin/financial/bank/imports/${row.id}`, { method: 'DELETE' })
    setBusy(null)
    if (!r.ok) return toast.error(t(errorKey(r.data.error)))
    toast.success(t('statements.undoneDone', { removed: r.data.removed, kept: r.data.kept }))
    imports.reload()
    onChanged()
  }

  const rows = imports.data?.imports ?? []
  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        size="lg"
        title={t('tools.title')}
        footer={
          canWrite ? (
            <FormButton type="button" variant="secondary" icon={RefreshCw} pending={busy === 'rerun'} onClick={rerun}>
              {t('tools.rerun')}
            </FormButton>
          ) : undefined
        }
      >
        <p className="mb-3 text-xs text-foreground-muted">{t('tools.rerunHint')}</p>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('statements.title')}</h3>
        {imports.loading ? (
          <div className="h-24 animate-pulse rounded-lg bg-surface-secondary" />
        ) : !rows.length ? (
          <p className="py-6 text-center text-sm text-foreground-muted">{t('statements.empty')}</p>
        ) : (
          <ul className="divide-y divide-border-default rounded-lg border border-border-default">
            {rows.map(r => (
              <li key={r.id} className="flex items-start gap-3 px-3 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-foreground" title={r.fileName}>
                    {r.fileName}
                  </p>
                  <p className="text-xs text-foreground-muted">
                    {[r.accountLabel, r.periodFrom && r.periodTo ? t('upload.periodValue', { from: day(r.periodFrom), to: day(r.periodTo) }) : null, t('statements.importedOn', { date: day(r.importedAt.slice(0, 10)) })]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <p className="text-xs text-foreground-muted">
                    {t('statements.lines', { imported: r.importedCount, total: r.lineCount })} · {t('statements.auto', { count: r.autoMatchedCount })} · {rupees(r.creditPaise)} / {rupees(r.debitPaise)}
                  </p>
                </div>
                {r.status === 'undone' ? (
                  <span className={badgeCls('muted')}>{t('statements.undone')}</span>
                ) : (
                  canWrite && (
                    <button type="button" disabled={busy === r.id} onClick={() => setUndo(r)} aria-label={t('statements.undo')} title={t('statements.undo')} className="inline-flex h-control w-control shrink-0 items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-secondary disabled:opacity-50">
                      <Undo2 className="h-4 w-4" />
                    </button>
                  )
                )}
              </li>
            ))}
          </ul>
        )}
      </Dialog>
      <ConfirmDialog
        open={!!undo}
        title={t('statements.undo')}
        message={t('statements.undoConfirm')}
        confirmLabel={t('statements.undo')}
        variant="danger"
        onClose={ok => {
          const row = undo
          setUndo(null)
          if (ok && row) undoImport(row)
        }}
      />
    </>
  )
}

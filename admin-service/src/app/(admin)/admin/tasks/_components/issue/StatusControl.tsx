'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { api, ConfirmDialog, Dialog, FormButton, FormField, useActionToast } from '@/components/admin/kit'
import { RESOLUTIONS, type IssueCard, type Resolution, type TaskStatus } from '@/lib/tasks/types'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { StatusPill, useStatusName } from '../ui'
import { statusOptions } from './issue-logic'
import type { IssueControl } from './use-issue'

// Status through the workflow: only allowed targets, a WIP-limit confirm, and a resolution when the target is done.

interface Pending {
  status: TaskStatus
  resolution: Resolution | null
}

export default function StatusControl({ ctl }: { ctl: IssueControl }) {
  const t = useTranslations('admin.tasks')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const statusName = useStatusName()
  const { issue, project, update, patch } = ctl
  const canWrite = useCanWrite('tasks')
  const current = project?.statuses.find(s => s.id === issue.statusId) ?? null
  const [ask, setAsk] = useState<TaskStatus | null>(null)
  const [resolution, setResolution] = useState<Resolution>('done')
  const [wip, setWip] = useState<Pending | null>(null)
  const [busy, setBusy] = useState(false)

  if (!canWrite || !project) return <StatusPill status={current} category={issue.statusCategory} />

  const move = async ({ status, resolution: res }: Pending, force = false) => {
    const before = { statusId: issue.statusId, statusCategory: issue.statusCategory, resolution: issue.resolution }
    update(i => ({ ...i, statusId: status.id, statusCategory: status.category }))
    setBusy(true)
    try {
      const { ok, data } = await api<{ issue: IssueCard; code?: string }>(`/api/admin/tasks/issues/${issue.id}/move`, { method: 'POST', json: force ? { statusId: status.id, force: true } : { statusId: status.id } })
      if (ok && data.issue) {
        // The database sets resolution done on entering done and clears it on leaving.
        update(i => ({ ...i, ...data.issue, resolution: status.category === 'done' ? (i.resolution ?? 'done') : null }))
        if (res && res !== 'done') await patch({ resolution: res }, { resolution: res })
        return
      }
      update(i => ({ ...i, ...before }))
      if (data.code === 'wip' && !force) setWip({ status, resolution: res })
      else toast.error(data.error || t('board.errors.transition'))
    } catch {
      update(i => ({ ...i, ...before }))
      toast.error(t('board.errors.transition'))
    } finally {
      setBusy(false)
    }
  }

  const pick = (id: string) => {
    const status = project.statuses.find(s => s.id === id)
    if (!status || id === issue.statusId) return
    if (status.category === 'done' && issue.statusCategory !== 'done') {
      setResolution('done')
      setAsk(status)
    } else void move({ status, resolution: null })
  }

  return (
    <>
      <AdminSelect
        sm
        ariaLabel={t('issue.field.status')}
        value={issue.statusId ?? ''}
        disabled={busy}
        onChange={pick}
        options={statusOptions(project, issue.statusId).map(s => ({ value: s.id, label: statusName(s) }))}
      />
      <Dialog
        open={!!ask}
        onClose={() => setAsk(null)}
        size="sm"
        title={t('issue.resolve.title')}
        footer={
          <>
            <FormButton type="button" variant="secondary" onClick={() => setAsk(null)}>
              {tc('actions.cancel')}
            </FormButton>
            <FormButton
              type="button"
              onClick={() => {
                const status = ask
                setAsk(null)
                if (status) void move({ status, resolution })
              }}
            >
              {t('issue.resolve.confirm')}
            </FormButton>
          </>
        }
      >
        <p className="mb-3 text-sm text-foreground-muted">{t('issue.resolve.message', { status: statusName(ask) })}</p>
        <FormField label={t('issue.field.resolution')}>
          <AdminSelect ariaLabel={t('issue.field.resolution')} value={resolution} onChange={v => setResolution(v as Resolution)} options={RESOLUTIONS.map(r => ({ value: r, label: t(`resolution.${r}`) }))} />
        </FormField>
      </Dialog>
      <ConfirmDialog
        open={!!wip}
        title={t('board.wip.title')}
        message={wip ? t('board.wip.message', { column: statusName(wip.status), limit: wip.status.wipLimit ?? 0 }) : ''}
        confirmLabel={t('board.wip.confirm')}
        onClose={ok => {
          const pending = wip
          setWip(null)
          if (ok && pending) void move(pending, true)
        }}
      />
    </>
  )
}

/** The resolution of a done issue; writers can change it. */
export function ResolutionControl({ ctl }: { ctl: IssueControl }) {
  const t = useTranslations('admin.tasks')
  const { issue, patch } = ctl
  const canWrite = useCanWrite('tasks')
  if (issue.statusCategory !== 'done') return null
  const value = issue.resolution ?? 'done'
  if (!canWrite) return <span className="text-sm text-foreground">{t(`resolution.${value}`)}</span>
  return (
    <AdminSelect
      sm
      ariaLabel={t('issue.field.resolution')}
      value={value}
      onChange={v => v !== value && void patch({ resolution: v as Resolution }, { resolution: v as Resolution })}
      options={RESOLUTIONS.map(r => ({ value: r, label: t(`resolution.${r}`) }))}
    />
  )
}

'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Eye, EyeOff, Link2, Maximize2, Trash2, X } from 'lucide-react'
import { api, ConfirmDialog, useActionToast } from '@/components/admin/kit'
import { ActionCorner, PrimarySlot } from '@/components/admin/kit/core'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { IssueKey, TypeIcon } from '../ui'
import type { IssueControl } from './use-issue'

// In the panel: key and parent on the left, then open page, copy link, watch and delete (behind "…" on phones) and the X.
// On its own page the header above names the key: the icons join its corner and only a parent stays here.

const iconBtn = 'control-sm control-icon relative hit-44 text-foreground-muted hover:bg-surface-secondary hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 disabled:opacity-50'

export default function IssueHeader({ ctl, variant, onClose, onDeleted }: { ctl: IssueControl; variant: 'panel' | 'page'; onClose?: () => void; onDeleted?: () => void }) {
  const t = useTranslations('admin.tasks')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const { issue, me, people, update, openIssue } = ctl
  const canWrite = useCanWrite('tasks')
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState(false)
  const page = ap(`/admin/tasks/${issue.key}`)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${page}`)
      toast.success(t('issue.linkCopied'))
    } catch {
      toast.error(t('issue.copyFailed'))
    }
  }

  const watch = async () => {
    const next = !issue.watching
    setBusy(true)
    try {
      const { ok, data } = await api<{ watching: boolean }>(`/api/admin/tasks/issues/${issue.id}/watch`, { method: next ? 'POST' : 'DELETE' })
      if (!ok) return toast.error(data.error || t('issue.saveFailed'))
      const self = people.find(p => p.id === me) ?? { id: me, name: '' }
      update(i => ({ ...i, watching: data.watching, watchers: data.watching ? [...i.watchers.filter(w => w.id !== me), self] : i.watchers.filter(w => w.id !== me) }))
    } catch {
      toast.error(t('issue.saveFailed'))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setBusy(true)
    try {
      const { ok, data } = await api(`/api/admin/tasks/issues/${issue.id}`, { method: 'DELETE' })
      if (!ok) return toast.error(data.error || t('issue.deleteFailed'))
      toast.success(t('issue.deleted', { key: issue.key }))
      onDeleted?.()
    } catch {
      toast.error(t('issue.deleteFailed'))
    } finally {
      setBusy(false)
    }
  }

  const actions = (
    <ActionCorner className="flex shrink-0 items-center gap-1">
      {variant === 'panel' && (
        <Link href={page} aria-label={t('issue.openPage')} title={t('issue.openPage')} className={iconBtn}>
          <Maximize2 className="h-4 w-4" />
        </Link>
      )}
      <button type="button" onClick={copy} aria-label={t('issue.copyLink')} title={t('issue.copyLink')} className={iconBtn}>
        <Link2 className="h-4 w-4" />
      </button>
      <button type="button" onClick={watch} disabled={busy} aria-pressed={issue.watching} aria-label={issue.watching ? t('issue.unwatch') : t('issue.watch')} title={issue.watching ? t('issue.unwatch') : t('issue.watch')} className={iconBtn}>
        {issue.watching ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
      {canWrite && (
        <button type="button" onClick={() => setAsking(true)} disabled={busy} aria-label={t('issue.delete')} title={t('issue.delete')} className={`${iconBtn} hover:text-red-600`}>
          <Trash2 className="h-4 w-4" />
        </button>
      )}
    </ActionCorner>
  )
  const confirm = (
    <ConfirmDialog
      open={asking}
      variant="danger"
      title={t('issue.deleteTitle', { key: issue.key })}
      message={t('issue.deleteMessage')}
      onClose={ok => {
        setAsking(false)
        if (ok) void remove()
      }}
    />
  )
  const parent = issue.parentKey && (
    <>
      <IssueKey issueKey={issue.parentKey} onOpen={openIssue ? () => openIssue(issue.parentKey!) : undefined} />
      <span aria-hidden>/</span>
    </>
  )

  if (variant === 'page')
    return (
      <>
        <PrimarySlot>{actions}</PrimarySlot>
        {parent && <div className="flex min-w-0 items-center gap-1.5 text-xs text-foreground-muted">{parent}</div>}
        {confirm}
      </>
    )
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-1.5 text-xs text-foreground-muted">
        {parent}
        <TypeIcon type={issue.type} className="h-4 w-4 shrink-0" />
        <span className="font-mono">{issue.key}</span>
      </div>
      <div className="-me-1 flex shrink-0 items-center gap-1">
        {actions}
        {onClose && (
          <button type="button" onClick={onClose} aria-label={tc('actions.close')} title={tc('actions.close')} className={iconBtn}>
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      {confirm}
    </div>
  )
}

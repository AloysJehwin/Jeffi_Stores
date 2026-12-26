'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Plus } from 'lucide-react'
import { api, TextInput, useActionToast } from '@/components/admin/kit'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { IssueCard } from '@/lib/tasks/types'

/** Inline create: a "+ Create issue" button that opens a title field; Enter POSTs a task to /api/admin/tasks with projectId, statusId and sprintId (when given) and hands the new card to onCreated. */
export default function QuickCreate({
  projectId,
  statusId,
  sprintId,
  onCreated,
}: {
  projectId: string
  statusId?: string | null
  sprintId?: string | null
  onCreated: (issue: IssueCard) => void
}) {
  const t = useTranslations('admin.tasks')
  const toast = useActionToast()
  const canWrite = useCanWrite('tasks')
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)

  const create = async () => {
    const text = title.trim()
    if (!text || busy) return
    setBusy(true)
    try {
      const { ok, data } = await api<{ issue: IssueCard }>('/api/admin/tasks', {
        method: 'POST',
        json: { projectId, ...(statusId ? { statusId } : {}), ...(sprintId ? { sprintId } : {}), title: text, type: 'task' },
      })
      if (!ok || !data.issue) {
        toast.error(data.error || t('quickCreate.failed'))
        return
      }
      setTitle('')
      onCreated(data.issue)
    } catch {
      toast.error(t('quickCreate.failed'))
    } finally {
      setBusy(false)
    }
  }

  if (!canWrite) return null
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-9 max-md:h-control w-full items-center gap-1.5 rounded-lg px-2 text-start text-sm text-foreground-muted hover:bg-black/5 hover:text-foreground dark:hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
      >
        <Plus className="h-4 w-4 shrink-0" aria-hidden />
        {t('quickCreate.open')}
      </button>
    )
  }
  return (
    <div className="space-y-1">
      <TextInput
        autoFocus
        value={title}
        readOnly={busy}
        aria-busy={busy}
        maxLength={255}
        aria-label={t('quickCreate.placeholder')}
        placeholder={t('quickCreate.placeholder')}
        onChange={e => setTitle(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void create()
          }
          if (e.key === 'Escape') {
            e.stopPropagation()
            setTitle('')
            setOpen(false)
          }
        }}
        onBlur={() => !title.trim() && !busy && setOpen(false)}
      />
      <p className="px-1 text-[11px] text-foreground-muted">{t('quickCreate.hint')}</p>
    </div>
  )
}

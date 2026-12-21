'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { api, TextInput, useActionToast } from '@/components/admin/kit'
import type { IssueCard } from '@/lib/tasks/types'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Avatar, IssueKey, StatusPill, TypeIcon } from '../ui'
import { Muted, Section } from './parts'
import type { IssueControl } from './use-issue'

// Child issues with their status, and an inline field that adds one.

export default function SubtasksSection({ ctl }: { ctl: IssueControl }) {
  const t = useTranslations('admin.tasks')
  const toast = useActionToast()
  const { issue, project, update, openIssue } = ctl
  const canWrite = useCanWrite('tasks')
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const kids = issue.children
  const done = kids.filter(k => k.statusCategory === 'done').length
  const statusOf = (k: IssueCard) => project?.statuses.find(s => s.id === k.statusId) ?? null

  const add = async () => {
    const text = title.trim()
    if (!text || busy) return
    setBusy(true)
    try {
      const { ok, data } = await api<{ issue: IssueCard }>('/api/admin/tasks', { method: 'POST', json: { projectId: issue.projectId, parentId: issue.id, type: 'subtask', title: text.slice(0, 255) } })
      if (!ok || !data.issue) return toast.error(data.error || t('issue.subtasks.failed'))
      update(i => ({ ...i, children: [...i.children, data.issue], subtasks: { total: i.subtasks.total + 1, done: i.subtasks.done } }))
      setTitle('')
    } catch {
      toast.error(t('issue.subtasks.failed'))
    } finally {
      setBusy(false)
    }
  }

  if (!kids.length && !canWrite) return null
  return (
    <Section title={t('issue.subtasks.title')} count={kids.length} addLabel={t('issue.subtasks.add')} onAdd={canWrite && !adding ? () => setAdding(true) : undefined}>
      {kids.length > 0 && (
        <>
          <p className="mb-1.5 text-xs text-foreground-muted">{t('issue.subtasks.progress', { done, total: kids.length })}</p>
          <ul className="divide-y divide-border-default rounded-lg border border-border-default">
            {kids.map(k => (
              <li key={k.id} className="flex min-w-0 items-center gap-2 px-3 py-2">
                <TypeIcon type={k.type} className="h-4 w-4 shrink-0" />
                <IssueKey issueKey={k.key} done={k.statusCategory === 'done'} onOpen={openIssue ? () => openIssue(k.key) : undefined} className="shrink-0" />
                <span className="min-w-0 flex-1 truncate text-sm">{k.title}</span>
                <StatusPill status={statusOf(k)} category={k.statusCategory} />
                <Avatar person={k.assignee} />
              </li>
            ))}
          </ul>
        </>
      )}
      {!kids.length && !adding && <Muted>{t('issue.subtasks.none')}</Muted>}
      {adding && (
        <div className="mt-2">
          <TextInput
            autoFocus
            aria-label={t('issue.subtasks.placeholder')}
            placeholder={t('issue.subtasks.placeholder')}
            value={title}
            maxLength={255}
            disabled={busy}
            onChange={e => setTitle(e.target.value)}
            onBlur={() => !title.trim() && setAdding(false)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                void add()
              } else if (e.key === 'Escape') {
                e.stopPropagation()
                setTitle('')
                setAdding(false)
              }
            }}
          />
          <p className="mt-1 text-xs text-foreground-muted">{t('issue.subtasks.hint')}</p>
        </div>
      )}
    </Section>
  )
}

'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Pencil, X } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { api } from '@/components/admin/kit'
import type { IssueCard } from '@/lib/tasks/types'
import { IssueKey, TypeIcon } from '../ui'
import { Chip, iconBtn } from './parts'
import SearchField from './SearchField'
import type { IssueControl } from './use-issue'

// Details fields picked from a list: labels, components and the parent issue.

const MAX_LABELS = 20

export function LabelsField({ ctl }: { ctl: IssueControl }) {
  const t = useTranslations('admin.tasks')
  const { issue, canWrite, patch } = ctl
  const set = (labels: string[]) => patch({ labels }, { labels })
  const add = (label: string) => {
    const l = label.trim().slice(0, 50)
    if (!l || issue.labels.some(x => x.toLowerCase() === l.toLowerCase())) return
    void set([...issue.labels, l])
  }
  return (
    <div className="space-y-1.5">
      {issue.labels.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {issue.labels.map(l => (
            <Chip key={l} removeLabel={canWrite ? t('issue.labels.remove', { label: l }) : undefined} onRemove={canWrite ? () => void set(issue.labels.filter(x => x !== l)) : undefined}>
              {l}
            </Chip>
          ))}
        </div>
      ) : (
        !canWrite && <span className="text-foreground-muted">{t('issue.none')}</span>
      )}
      {canWrite && issue.labels.length < MAX_LABELS && (
        <SearchField<string>
          label={t('issue.labels.add')}
          loadEmpty
          load={async q => {
            const { ok, data } = await api<{ labels: string[] }>(`/api/admin/tasks/labels?q=${encodeURIComponent(q)}`)
            return ok ? (data.labels ?? []).filter(l => !issue.labels.includes(l)).slice(0, 12) : []
          }}
          keyOf={l => l}
          render={l => <span className="truncate">{l}</span>}
          onPick={add}
          extra={q => (q && !issue.labels.some(l => l.toLowerCase() === q.toLowerCase()) ? { key: `new:${q}`, node: <span className="truncate">{t('issue.labels.create', { label: q.slice(0, 50) })}</span>, onPick: () => add(q) } : null)}
          emptyText={t('issue.labels.none')}
        />
      )}
    </div>
  )
}

export function ComponentsField({ ctl }: { ctl: IssueControl }) {
  const t = useTranslations('admin.tasks')
  const { issue, project, canWrite, patch } = ctl
  const all = project?.components ?? []
  const chosen = issue.componentIds.map(id => all.find(c => c.id === id)).filter(Boolean) as typeof all
  const left = all.filter(c => !issue.componentIds.includes(c.id))
  const set = (componentIds: string[]) => patch({ componentIds }, { componentIds })
  return (
    <div className="space-y-1.5">
      {chosen.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {chosen.map(c => (
            <Chip key={c.id} removeLabel={canWrite ? t('issue.components.remove', { name: c.name }) : undefined} onRemove={canWrite ? () => void set(issue.componentIds.filter(id => id !== c.id)) : undefined}>
              {c.name}
            </Chip>
          ))}
        </div>
      ) : (
        !canWrite && <span className="text-foreground-muted">{t('issue.none')}</span>
      )}
      {canWrite && left.length > 0 && (
        <AdminSelect sm ariaLabel={t('issue.components.add')} placeholder={t('issue.components.add')} value="" onChange={id => id && void set([...issue.componentIds, id])} options={left.map(c => ({ value: c.id, label: c.name }))} />
      )}
    </div>
  )
}

export function ParentField({ ctl }: { ctl: IssueControl }) {
  const t = useTranslations('admin.tasks')
  const { issue, canWrite, patch, openIssue } = ctl
  const [editing, setEditing] = useState(false)
  const choose = (parent: IssueCard | null) => {
    setEditing(false)
    if ((parent?.id ?? null) === issue.parentId) return
    void patch({ parentId: parent?.id ?? null }, { parentId: parent?.id ?? null, parentKey: parent?.key ?? null })
  }
  if (editing) {
    return (
      <SearchField<IssueCard>
        autoFocus
        label={t('issue.parent.search')}
        load={async q => {
          const { ok, data } = await api<{ issues: IssueCard[] }>(`/api/admin/tasks/search?q=${encodeURIComponent(q)}&project=${encodeURIComponent(issue.projectId)}`)
          return ok ? (data.issues ?? []).filter(i => i.id !== issue.id && i.type !== 'subtask') : []
        }}
        keyOf={i => i.id}
        render={i => (
          <>
            <TypeIcon type={i.type} className="h-4 w-4 shrink-0" />
            <span className="shrink-0 font-mono text-xs text-foreground-muted">{i.key}</span>
            <span className="truncate">{i.title}</span>
          </>
        )}
        onPick={choose}
        onEscape={() => setEditing(false)}
        emptyText={t('board.search.none')}
      />
    )
  }
  return (
    <div className="flex items-center gap-1">
      {issue.parentKey ? <IssueKey issueKey={issue.parentKey} onOpen={openIssue ? () => openIssue(issue.parentKey!) : undefined} className="text-sm" /> : <span className="text-foreground-muted">{t('issue.none')}</span>}
      {canWrite && (
        <>
          <button type="button" onClick={() => setEditing(true)} aria-label={t('issue.parent.change')} title={t('issue.parent.change')} className={iconBtn}>
            <Pencil className="h-3.5 w-3.5" />
          </button>
          {issue.parentId && (
            <button type="button" onClick={() => choose(null)} aria-label={t('issue.parent.clear')} title={t('issue.parent.clear')} className={iconBtn}>
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </>
      )}
    </div>
  )
}

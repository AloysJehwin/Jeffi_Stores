'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Archive, ArchiveRestore, Pencil, Plus, Star } from 'lucide-react'
import { Card, api, useActionToast } from '@/components/admin/kit'
import type { Person, TaskProject } from '@/lib/tasks/types'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useProjectName } from '../ui'
import ProjectDialog from './ProjectDialog'

// Every project, archived ones included: create, edit, archive or restore, and pick the default.

const iconBtn = 'control-sm control-icon relative hit-44 text-foreground-muted hover:bg-surface-secondary hover:text-foreground disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500'
const badge = 'inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide whitespace-nowrap'

export default function ProjectsSettings({ projects, people, onChanged }: { projects: TaskProject[]; people: Person[]; onChanged: (project: TaskProject, created?: boolean) => void }) {
  const t = useTranslations('admin.tasks')
  const canWrite = useCanWrite('tasks')
  const projectName = useProjectName()
  const toast = useActionToast()
  const [editing, setEditing] = useState<TaskProject | 'new' | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const personName = (id: string | null) => (id ? (people.find(p => p.id === id)?.name ?? t('settings.projects.inactive')) : null)

  const patch = async (project: TaskProject, body: { archived?: boolean; isDefault?: true }, done: string) => {
    setBusy(project.id)
    try {
      const { ok, data } = await api<{ project: TaskProject }>(`/api/admin/tasks/projects/${project.id}`, { method: 'PATCH', json: body })
      if (!ok || !data.project) {
        toast.error(data.error || t('settings.projects.failed'))
        return
      }
      toast.success(done)
      onChanged(data.project)
    } catch {
      toast.error(t('settings.projects.failed'))
    } finally {
      setBusy(null)
    }
  }

  if (!canWrite) return null
  return (
    <Card
      title={t('settings.projects.title')}
      hint={t('settings.projects.hint')}
      action={
        <button type="button" onClick={() => setEditing('new')} aria-label={t('settings.projects.new')} title={t('settings.projects.new')} className={iconBtn}>
          <Plus className="h-4 w-4" aria-hidden />
        </button>
      }
    >
      <div className="relative md:overflow-x-auto">
        <table className="table-stack w-full text-sm md:min-w-[40rem]">
          <thead>
            <tr className="border-b border-border-default text-left text-xs text-foreground-secondary">
              <th scope="col" className="py-2 pr-3 font-medium">{t('settings.projects.columns.key')}</th>
              <th scope="col" className="py-2 pr-3 font-medium">{t('settings.projects.columns.name')}</th>
              <th scope="col" className="py-2 pr-3 font-medium">{t('settings.projects.columns.lead')}</th>
              <th scope="col" className="py-2 pr-3 font-medium">{t('settings.projects.columns.assignee')}</th>
              <th scope="col" className="py-2 text-right font-medium">
                <span className="sr-only">{t('settings.projects.columns.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-default">
            {projects.map(p => {
              const name = projectName(p)
              const archived = !!p.archivedAt
              return (
                <tr key={p.id} className={archived ? 'text-foreground-muted' : 'text-foreground'}>
                  <td data-label={t('settings.projects.columns.key')} className="py-2 pr-3 font-mono text-xs">{p.key}</td>
                  <td className="py-2 pr-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium">{name}</span>
                      {p.isDefault && <span className={`${badge} bg-blue-500/10 text-blue-700 dark:text-blue-400`}>{t('settings.projects.default')}</span>}
                      {archived && <span className={`${badge} bg-surface-secondary text-foreground-muted`}>{t('settings.projects.archived')}</span>}
                    </div>
                    {p.description && <p className="mt-0.5 line-clamp-1 text-xs text-foreground-muted">{p.description}</p>}
                  </td>
                  <td data-label={t('settings.projects.columns.lead')} className="py-2 pr-3 text-xs">{personName(p.leadId) ?? <span className="text-foreground-muted">{t('settings.projects.none')}</span>}</td>
                  <td data-label={t('settings.projects.columns.assignee')} className="py-2 pr-3 text-xs">{personName(p.defaultAssigneeId) ?? <span className="text-foreground-muted">{t('people.unassigned')}</span>}</td>
                  <td className="py-2">
                    <div className="flex items-center justify-end gap-0.5">
                      <button type="button" onClick={() => setEditing(p)} aria-label={t('settings.projects.edit', { name })} title={t('settings.projects.edit', { name })} className={iconBtn}>
                        <Pencil className="h-4 w-4" aria-hidden />
                      </button>
                      {!p.isDefault && !archived && (
                        <button
                          type="button"
                          disabled={busy === p.id}
                          onClick={() => void patch(p, { isDefault: true }, t('settings.projects.madeDefault', { name }))}
                          aria-label={t('settings.projects.makeDefault', { name })}
                          title={t('settings.projects.makeDefault', { name })}
                          className={iconBtn}
                        >
                          <Star className="h-4 w-4" aria-hidden />
                        </button>
                      )}
                      {!p.isDefault && (
                        <button
                          type="button"
                          disabled={busy === p.id}
                          onClick={() => void patch(p, { archived: !archived }, archived ? t('settings.projects.restored', { name }) : t('settings.projects.archivedDone', { name }))}
                          aria-label={archived ? t('settings.projects.unarchive', { name }) : t('settings.projects.archive', { name })}
                          title={archived ? t('settings.projects.unarchive', { name }) : t('settings.projects.archive', { name })}
                          className={iconBtn}
                        >
                          {archived ? <ArchiveRestore className="h-4 w-4" aria-hidden /> : <Archive className="h-4 w-4" aria-hidden />}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <ProjectDialog
        project={editing}
        people={people}
        onClose={() => setEditing(null)}
        onSaved={(project, created) => {
          setEditing(null)
          onChanged(project, created)
        }}
      />
    </Card>
  )
}

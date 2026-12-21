'use client'

import { useCallback, useEffect, useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { Card, FormButton, FormField, LoadingSection, api } from '@/components/admin/kit'
import { useHasScope } from '@/contexts/AdminScopesContext'
import type { Person, TaskProject } from '@/lib/tasks/types'
import { useProjectName } from '../ui'
import ComponentsSettings from './ComponentsSettings'
import NotificationSettings from './NotificationSettings'
import ProjectsSettings from './ProjectsSettings'
import WorkflowEditor from './WorkflowEditor'

// Task settings: everyone's own notifications; projects, workflow and components for tasks:write.

/** Open projects first, the default at the top, then by key (as the projects route orders them). */
const sortProjects = (list: TaskProject[]) =>
  [...list].sort((a, b) => Number(!!a.archivedAt) - Number(!!b.archivedAt) || Number(b.isDefault) - Number(a.isDefault) || a.key.localeCompare(b.key))

export default function SettingsClient() {
  const t = useTranslations('admin.tasks')
  const canWrite = useHasScope('tasks:write')
  const projectName = useProjectName()
  const scopeId = useId()
  const [projects, setProjects] = useState<TaskProject[] | null>(null)
  const [people, setPeople] = useState<Person[]>([])
  const [failed, setFailed] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)

  const load = useCallback(async () => {
    setFailed(false)
    try {
      const [list, team] = await Promise.all([api<{ projects: TaskProject[] }>('/api/admin/tasks/projects?all=1'), api<{ people: Person[] }>('/api/admin/tasks/people')])
      if (!list.ok) throw new Error(list.data.error)
      setProjects(sortProjects(list.data.projects ?? []))
      if (team.ok) setPeople(team.data.people ?? [])
    } catch {
      setFailed(true)
    }
  }, [])

  useEffect(() => {
    if (canWrite) void load()
  }, [canWrite, load])

  const changed = (project: TaskProject, created?: boolean) => {
    setProjects(list => {
      const rest = (list ?? []).filter(p => p.id !== project.id).map(p => (project.isDefault && p.isDefault ? { ...p, isDefault: false } : p))
      return sortProjects([...rest, project])
    })
    if (created) setSelected(project.id)
  }

  const open = (projects ?? []).filter(p => !p.archivedAt)
  const current = open.find(p => p.id === selected) ?? open.find(p => p.isDefault) ?? open[0]

  return (
    <div className="space-y-4">
      <NotificationSettings />
      {canWrite &&
        (!projects ? (
          failed ? (
            <Card title={t('settings.projects.title')}>
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-sm text-red-600 dark:text-red-400">{t('settings.projects.loadFailed')}</p>
                <FormButton type="button" variant="secondary" onClick={() => void load()}>
                  {t('settings.retry')}
                </FormButton>
              </div>
            </Card>
          ) : (
            <LoadingSection title={t('settings.projects.title')} lines={3} />
          )
        ) : (
          <>
            <ProjectsSettings projects={projects} people={people} onChanged={changed} />
            {current && (
              <>
                <div className="w-full sm:w-72">
                  <FormField label={t('settings.scope.label')} htmlFor={scopeId} hint={t('settings.scope.hint')}>
                    <AdminSelect
                      id={scopeId}
                      ariaLabel={t('settings.scope.label')}
                      value={current.id}
                      onChange={setSelected}
                      options={open.map(p => ({ value: p.id, label: `${projectName(p)} (${p.key})` }))}
                    />
                  </FormField>
                </div>
                <Card title={t('settings.workflow.title')} hint={t('settings.workflow.hint', { project: projectName(current) })}>
                  <WorkflowEditor key={current.id} project={current} onSaved={changed} />
                </Card>
                <Card title={t('settings.components.title')} hint={t('settings.components.hint', { project: projectName(current) })}>
                  <ComponentsSettings key={current.id} project={current} people={people} onChanged={changed} />
                </Card>
              </>
            )}
          </>
        ))}
    </div>
  )
}

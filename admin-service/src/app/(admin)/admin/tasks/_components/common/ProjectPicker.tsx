'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { api } from '@/components/admin/kit'
import type { TaskProject } from '@/lib/tasks/types'
import { useProjectName } from '../ui'

/** Project switcher: loads GET /api/admin/tasks/projects once; renders nothing unless there is more than one open project. value null = the default project. */
export default function ProjectPicker({ value, onChange }: { value: string | null; onChange: (projectId: string) => void }) {
  const t = useTranslations('admin.tasks')
  const projectName = useProjectName()
  const [projects, setProjects] = useState<TaskProject[]>([])

  useEffect(() => {
    let live = true
    api<{ projects: TaskProject[] }>('/api/admin/tasks/projects')
      .then(({ ok, data }) => live && ok && setProjects(data.projects ?? []))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  const open = projects.filter(p => !p.archivedAt || p.id === value)
  if (open.length < 2) return null
  const current = value ?? open.find(p => p.isDefault)?.id ?? open[0].id
  return (
    <div className="w-full sm:w-56">
      <AdminSelect
        ariaLabel={t('projectPicker.label')}
        value={current}
        onChange={id => id !== current && onChange(id)}
        options={open.map(p => ({ value: p.id, label: `${projectName(p)} (${p.key})` }))}
      />
    </div>
  )
}

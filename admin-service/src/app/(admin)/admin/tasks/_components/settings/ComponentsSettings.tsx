'use client'

import { useEffect, useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Trash2 } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { ConfirmDialog, FormButton, FormField, TextInput, api, useActionToast } from '@/components/admin/kit'
import type { Person, TaskComponent, TaskProject } from '@/lib/tasks/types'
import { useCanWrite } from '@/contexts/AdminScopesContext'

// One project's components: rename in place, pick a lead, delete, and add new ones.

const iconBtn = 'control-sm control-icon relative hit-44 text-foreground-muted hover:bg-surface-secondary hover:text-red-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500'
const byName = (a: TaskComponent, b: TaskComponent) => a.name.localeCompare(b.name)

export default function ComponentsSettings({ project, people, onChanged }: { project: TaskProject; people: Person[]; onChanged: (project: TaskProject) => void }) {
  const t = useTranslations('admin.tasks')
  const canWrite = useCanWrite('tasks')
  const toast = useActionToast()
  const uid = useId()
  const saved = project.components
  const components = saved ?? []
  const [names, setNames] = useState<Record<string, string>>({})
  const [newName, setNewName] = useState('')
  const [newLead, setNewLead] = useState('')
  const [adding, setAdding] = useState(false)
  const [deleting, setDeleting] = useState<TaskComponent | null>(null)

  useEffect(() => {
    setNames(Object.fromEntries((saved ?? []).map(c => [c.id, c.name])))
  }, [saved])

  const leadOptions = [{ value: '', label: t('settings.components.noLead') }, ...people.map(p => ({ value: p.id, label: p.name }))]
  const replace = (list: TaskComponent[]) => onChanged({ ...project, components: [...list].sort(byName) })
  const failed = (error?: string) => toast.error(error || t('settings.components.failed'))

  const update = async (c: TaskComponent, body: { name?: string; leadId?: string | null }) => {
    try {
      const { ok, data } = await api<{ component: TaskComponent }>(`/api/admin/tasks/components/${c.id}`, { method: 'PATCH', json: body })
      if (!ok || !data.component) {
        setNames(n => ({ ...n, [c.id]: c.name }))
        return failed(data.error)
      }
      toast.success(t('settings.components.saved'))
      replace(components.map(x => (x.id === c.id ? data.component : x)))
    } catch {
      setNames(n => ({ ...n, [c.id]: c.name }))
      failed()
    }
  }

  const rename = (c: TaskComponent) => {
    const name = (names[c.id] ?? c.name).trim()
    if (name === c.name) return
    if (!name) {
      setNames(n => ({ ...n, [c.id]: c.name }))
      return toast.error(t('settings.components.nameRequired'))
    }
    void update(c, { name })
  }

  const add = async () => {
    const name = newName.trim()
    if (!name) return toast.error(t('settings.components.nameRequired'))
    setAdding(true)
    try {
      const { ok, data } = await api<{ component: TaskComponent }>(`/api/admin/tasks/projects/${project.id}/components`, { method: 'POST', json: { name, leadId: newLead || null } })
      if (!ok || !data.component) return failed(data.error)
      toast.success(t('settings.components.added', { name: data.component.name }))
      setNewName('')
      setNewLead('')
      replace([...components, data.component])
    } catch {
      failed()
    } finally {
      setAdding(false)
    }
  }

  const remove = async (c: TaskComponent) => {
    try {
      const { ok, data } = await api(`/api/admin/tasks/components/${c.id}`, { method: 'DELETE' })
      if (!ok) return failed(data.error)
      toast.success(t('settings.components.deleted', { name: c.name }))
      replace(components.filter(x => x.id !== c.id))
    } catch {
      failed()
    }
  }

  if (!canWrite) return null
  return (
    <div className="space-y-4">
      {components.length ? (
        <div>
          <div className="hidden gap-2 pb-1 text-xs font-medium text-foreground-secondary sm:grid sm:grid-cols-[minmax(0,1fr)_12rem_2.5rem]" aria-hidden>
            <span>{t('settings.components.name')}</span>
            <span>{t('settings.components.lead')}</span>
            <span />
          </div>
          <ul className="divide-y divide-border-default">
            {components.map(c => (
              <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-2 sm:grid-cols-[minmax(0,1fr)_12rem_2.5rem] sm:items-center">
                <TextInput
                  value={names[c.id] ?? c.name}
                  maxLength={80}
                  aria-label={t('settings.components.nameAria', { name: c.name })}
                  onChange={e => setNames(n => ({ ...n, [c.id]: e.target.value }))}
                  onBlur={() => rename(c)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                    if (e.key === 'Escape') setNames(n => ({ ...n, [c.id]: c.name }))
                  }}
                />
                <div className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto">
                  <AdminSelect ariaLabel={t('settings.components.leadAria', { name: c.name })} value={c.leadId ?? ''} onChange={v => (v || null) !== c.leadId && void update(c, { leadId: v || null })} options={leadOptions} />
                </div>
                <button type="button" onClick={() => setDeleting(c)} aria-label={t('settings.components.delete', { name: c.name })} title={t('settings.components.delete', { name: c.name })} className={iconBtn}>
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-foreground-muted">{t('settings.components.empty')}</p>
      )}

      <div className="grid grid-cols-1 gap-3 border-t border-border-default pt-4 sm:grid-cols-[minmax(0,1fr)_12rem_auto] sm:items-end">
        <FormField label={t('settings.components.newName')} htmlFor={`${uid}-name`}>
          <TextInput
            id={`${uid}-name`}
            value={newName}
            maxLength={80}
            onChange={e => setNewName(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void add()
              }
            }}
          />
        </FormField>
        <FormField label={t('settings.components.lead')} htmlFor={`${uid}-lead`}>
          <AdminSelect id={`${uid}-lead`} ariaLabel={t('settings.components.lead')} value={newLead} onChange={setNewLead} options={leadOptions} />
        </FormField>
        <FormButton type="button" pending={adding} disabled={!newName.trim()} onClick={() => void add()}>
          {t('settings.components.add')}
        </FormButton>
      </div>

      <ConfirmDialog
        open={!!deleting}
        variant="danger"
        title={deleting ? t('settings.components.deleteTitle', { name: deleting.name }) : ''}
        message={t('settings.components.deleteBody')}
        confirmLabel={t('settings.components.deleteConfirm')}
        onClose={ok => {
          const c = deleting
          setDeleting(null)
          if (ok && c) void remove(c)
        }}
      />
    </div>
  )
}

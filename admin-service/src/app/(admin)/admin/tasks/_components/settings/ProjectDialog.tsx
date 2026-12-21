'use client'

import { useEffect, useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { Dialog, FormButton, FormField, FormGrid, TextArea, TextInput, api, useActionToast } from '@/components/admin/kit'
import { PROJECT_KEY_RE, type Person, type TaskProject } from '@/lib/tasks/types'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useProjectName } from '../ui'

// Create a project (key, name, description, lead, default assignee) or edit one; the key is fixed once made.

export default function ProjectDialog({
  project,
  people,
  onClose,
  onSaved,
}: {
  /** 'new' to create, a project to edit, null when closed. */
  project: TaskProject | 'new' | null
  people: Person[]
  onClose: () => void
  onSaved: (project: TaskProject, created: boolean) => void
}) {
  const t = useTranslations('admin.tasks')
  const canWrite = useCanWrite('tasks')
  const projectName = useProjectName()
  const toast = useActionToast()
  const uid = useId()
  const editing = project && project !== 'new' ? project : null
  const [key, setKey] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [leadId, setLeadId] = useState('')
  const [assigneeId, setAssigneeId] = useState('')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!project) return
    const p = project === 'new' ? null : project
    setKey(p?.key ?? '')
    setName(p?.name ?? '')
    setDescription(p?.description ?? '')
    setLeadId(p?.leadId ?? '')
    setAssigneeId(p?.defaultAssigneeId ?? '')
    setTried(false)
  }, [project])

  const keyBad = !editing && !PROJECT_KEY_RE.test(key)
  // The default project may go nameless: it then shows its name in each person's language.
  const nameBad = !name.trim() && !editing?.isDefault
  const ids = { key: `${uid}-key`, name: `${uid}-name`, desc: `${uid}-desc`, lead: `${uid}-lead`, assignee: `${uid}-assignee` }
  const options = (none: string) => [{ value: '', label: none }, ...people.map(p => ({ value: p.id, label: p.name }))]

  const submit = async () => {
    setTried(true)
    if (keyBad || nameBad || busy) return
    setBusy(true)
    const fields = { name: name.trim() || null, description: description.trim() || null, leadId: leadId || null, defaultAssigneeId: assigneeId || null }
    try {
      const { ok, data } = editing
        ? await api<{ project: TaskProject }>(`/api/admin/tasks/projects/${editing.id}`, { method: 'PATCH', json: fields })
        : await api<{ project: TaskProject }>('/api/admin/tasks/projects', { method: 'POST', json: { ...fields, key } })
      if (!ok || !data.project) {
        toast.error(data.error || t('settings.projects.failed'))
        return
      }
      toast.success(editing ? t('settings.projects.saved') : t('settings.projects.created', { name: projectName(data.project) }))
      onSaved(data.project, !editing)
    } catch {
      toast.error(t('settings.projects.failed'))
    } finally {
      setBusy(false)
    }
  }

  if (!canWrite) return null
  return (
    <Dialog
      open={project !== null}
      onClose={onClose}
      size="lg"
      title={editing ? t('settings.projects.form.editTitle', { name: projectName(editing) }) : t('settings.projects.form.createTitle')}
      onKeyDown={e => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault()
          void submit()
        }
      }}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>
            {t('settings.cancel')}
          </FormButton>
          <FormButton type="button" pending={busy} pendingLabel={t('settings.saving')} onClick={() => void submit()}>
            {editing ? t('settings.save') : t('settings.projects.form.create')}
          </FormButton>
        </>
      }
    >
      <div className="space-y-4">
        <FormGrid>
          <FormField
            label={t('settings.projects.form.key')}
            htmlFor={ids.key}
            required={!editing}
            hint={editing ? t('settings.projects.form.keyFixed') : t('settings.projects.form.keyHint', { example: `${key || 'WEB'}-1` })}
            error={tried && keyBad ? t('settings.projects.form.keyInvalid') : undefined}
          >
            <TextInput
              id={ids.key}
              value={key}
              disabled={!!editing}
              maxLength={10}
              autoFocus={!editing}
              autoCapitalize="characters"
              spellCheck={false}
              className="font-mono uppercase"
              onChange={e => setKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            />
          </FormField>
          <FormField
            label={t('settings.projects.form.name')}
            htmlFor={ids.name}
            required={!editing?.isDefault}
            hint={editing?.isDefault ? t('settings.projects.form.defaultNameHint', { name: t('project.defaultName') }) : undefined}
            error={tried && nameBad ? t('settings.projects.form.nameRequired') : undefined}
          >
            <TextInput id={ids.name} value={name} maxLength={120} autoFocus={!!editing} placeholder={editing?.isDefault ? t('project.defaultName') : undefined} onChange={e => setName(e.target.value)} />
          </FormField>
        </FormGrid>
        <FormField label={t('settings.projects.form.description')} htmlFor={ids.desc}>
          <TextArea id={ids.desc} rows={3} maxLength={5000} value={description} onChange={e => setDescription(e.target.value)} />
        </FormField>
        <FormGrid>
          <FormField label={t('settings.projects.form.lead')} htmlFor={ids.lead}>
            <AdminSelect id={ids.lead} ariaLabel={t('settings.projects.form.lead')} value={leadId} onChange={setLeadId} options={options(t('settings.projects.none'))} />
          </FormField>
          <FormField label={t('settings.projects.form.defaultAssignee')} htmlFor={ids.assignee} hint={t('settings.projects.form.defaultAssigneeHint')}>
            <AdminSelect id={ids.assignee} ariaLabel={t('settings.projects.form.defaultAssignee')} value={assigneeId} onChange={setAssigneeId} options={options(t('people.unassigned'))} />
          </FormField>
        </FormGrid>
      </div>
    </Dialog>
  )
}

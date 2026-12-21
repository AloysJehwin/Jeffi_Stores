'use client'

import { useEffect, useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Link2, X } from 'lucide-react'
import { Dialog, api, useActionToast } from '@/components/admin/kit'
import { FormButton, FormField, FormGrid, TextArea, TextInput } from '@/components/admin/kit/form'
import AdminSelect from '@/components/admin/AdminSelect'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import DatePicker from '@/components/ui/DatePicker'
import { ap } from '@/lib/shared/admin-path'
import { ISSUE_TYPES, PRIORITIES, TASK_RECORD_KINDS, type Issue, type IssueType, type Person, type Priority, type TaskProject } from '@/lib/tasks/types'
import { PriorityIcon, TypeIcon, useProjectName } from './ui'

/** A store record the new issue links to; kind 'customer' becomes the issue's customer. */
export interface CreateRecord {
  kind: string
  id: string
  label?: string
}

export interface CreateIssuePrefill {
  title?: string
  description?: string
  type?: IssueType
  priority?: Priority
  projectId?: string
  statusId?: string
  sprintId?: string
  parentId?: string
  assigneeId?: string
  customerId?: string
  record?: CreateRecord
}

interface Props {
  open: boolean
  onClose: () => void
  prefill?: CreateIssuePrefill
  /** Called with the new issue; without it a toast offers to open it. */
  onCreated?: (issue: Issue) => void
}

const linkable = (kind: string) => kind === 'customer' || (TASK_RECORD_KINDS as readonly string[]).includes(kind)

/** The create form behind every "Create task" entry: tracker header, record pages, board and backlog. */
export function CreateIssueDialog({ open, onClose, prefill, onCreated }: Props) {
  const t = useTranslations('admin.tasks')
  const canWrite = useCanWrite('tasks')
  const tc = useTranslations('common')
  const projectName = useProjectName()
  const toast = useActionToast()
  const uid = useId()
  const [projects, setProjects] = useState<TaskProject[] | null>(null)
  const [people, setPeople] = useState<Person[]>([])
  const [me, setMe] = useState('')
  const [projectId, setProjectId] = useState('')
  const [type, setType] = useState<IssueType>('task')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [assigneeId, setAssigneeId] = useState('')
  const [assigneePicked, setAssigneePicked] = useState(false)
  const [priority, setPriority] = useState<Priority>('medium')
  const [dueDate, setDueDate] = useState('')
  const [record, setRecord] = useState<CreateRecord | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Fresh form each time it opens, seeded from the caller.
  useEffect(() => {
    if (!open) return
    setType(prefill?.type ?? 'task')
    setTitle(prefill?.title ?? '')
    setDescription(prefill?.description ?? '')
    setAssigneeId(prefill?.assigneeId ?? '')
    setAssigneePicked(!!prefill?.assigneeId)
    setPriority(prefill?.priority ?? 'medium')
    setDueDate('')
    setRecord(prefill?.record && linkable(prefill.record.kind) ? prefill.record : null)
    setProjectId(prefill?.projectId ?? '')
    setError('')
  }, [open, prefill])

  useEffect(() => {
    if (!open || projects) return
    let live = true
    void Promise.all([api<{ projects: TaskProject[] }>('/api/admin/tasks/projects'), api<{ people: Person[]; me?: string }>('/api/admin/tasks/people')]).then(([p, m]) => {
      if (!live) return
      setProjects(p.ok ? (p.data.projects ?? []).filter(x => !x.archivedAt) : [])
      if (m.ok) {
        setPeople(m.data.people ?? [])
        setMe(m.data.me ?? '')
      }
    })
    return () => {
      live = false
    }
  }, [open, projects])

  // Default project once the list is in.
  useEffect(() => {
    if (!open || projectId || !projects?.length) return
    setProjectId((projects.find(p => p.isDefault) ?? projects[0]).id)
  }, [open, projectId, projects])

  // Until the admin picks someone, the project's default assignee.
  useEffect(() => {
    if (!open || assigneePicked || !projects) return
    setAssigneeId(projects.find(p => p.id === projectId)?.defaultAssigneeId ?? '')
  }, [open, assigneePicked, projects, projectId])

  const pickAssignee = (id: string) => {
    setAssigneeId(id)
    setAssigneePicked(true)
  }

  const submit = async () => {
    if (!title.trim()) return setError(t('create.titleRequired'))
    setBusy(true)
    setError('')
    const customerId = record?.kind === 'customer' ? record.id : prefill?.customerId
    const r = await api<{ issue: Issue }>('/api/admin/tasks', {
      method: 'POST',
      json: {
        projectId: projectId || undefined,
        type,
        title: title.trim(),
        description: description.trim() || null,
        priority,
        assigneeId: assigneeId || null,
        dueDate: dueDate || null,
        ...(customerId ? { customerId } : {}),
        ...(prefill?.statusId ? { statusId: prefill.statusId } : {}),
        ...(prefill?.sprintId ? { sprintId: prefill.sprintId } : {}),
        ...(prefill?.parentId ? { parentId: prefill.parentId } : {}),
        ...(record && record.kind !== 'customer' ? { records: [{ kind: record.kind, id: record.id }] } : {}),
      },
    })
    setBusy(false)
    if (!r.ok) return setError(r.data.error ?? t('create.failed'))
    const issue = r.data.issue
    onClose()
    if (onCreated) return onCreated(issue)
    const href = ap(`/admin/tasks/${issue.key}`)
    toast.success(t('create.created', { key: issue.key }), { action: { label: t('create.open'), onClick: () => window.location.assign(href) } })
  }

  const ids = { title: `${uid}-title`, desc: `${uid}-desc`, project: `${uid}-project`, type: `${uid}-type`, assignee: `${uid}-assignee`, priority: `${uid}-priority`, due: `${uid}-due` }
  const projectOptions = (projects ?? []).map(p => ({ value: p.id, label: `${projectName(p)} (${p.key})` }))
  const peopleOptions = [{ value: '', label: t('people.unassigned') }, ...people.map(p => ({ value: p.id, label: p.id === me ? t('create.meName', { name: p.name }) : p.name }))]

  if (!canWrite) return null
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('create.heading')}
      size="lg"
      onKeyDown={e => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !busy) {
          e.preventDefault()
          void submit()
        }
      }}
      footer={
        <div className="flex items-center justify-end gap-2">
          <FormButton type="button" variant="secondary" onClick={onClose}>
            {tc('actions.cancel')}
          </FormButton>
          <FormButton type="button" pending={busy} pendingLabel={t('create.creating')} onClick={() => void submit()}>
            {t('create.submit')}
          </FormButton>
        </div>
      }
    >
      <div className="space-y-4">
        {record && (
          <div className="flex min-w-0 items-center gap-2 rounded-lg border border-border-default bg-surface-secondary px-3 py-2 text-sm">
            <Link2 className="h-4 w-4 shrink-0 text-foreground-muted" aria-hidden />
            <span className="shrink-0 text-foreground-muted">{t('create.linked')}</span>
            <span className="min-w-0 flex-1 truncate font-medium text-foreground">{t('create.recordLabel', { kind: t(`create.kind.${record.kind}`), name: record.label ?? record.id.slice(0, 8) })}</span>
            <button type="button" onClick={() => setRecord(null)} aria-label={t('create.unlink')} title={t('create.unlink')} className="control-sm control-icon text-foreground-muted hover:bg-surface-elevated hover:text-foreground">
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        )}
        <FormGrid>
          <FormField label={t('create.project')} htmlFor={ids.project}>
            <AdminSelect id={ids.project} value={projectId} onChange={setProjectId} options={projectOptions} placeholder={projects ? undefined : tc('status.loading')} disabled={!projects?.length} />
          </FormField>
          <FormField label={t('create.type')} htmlFor={ids.type}>
            <div className="flex items-center gap-2">
              <TypeIcon type={type} />
              <AdminSelect id={ids.type} className="flex-1" value={type} onChange={v => setType(v as IssueType)} options={ISSUE_TYPES.filter(x => x !== 'subtask' || !!prefill?.parentId).map(x => ({ value: x, label: t(`type.${x}`) }))} />
            </div>
          </FormField>
        </FormGrid>
        <FormField label={t('create.summary')} htmlFor={ids.title} required error={error && !title.trim() ? error : undefined}>
          <TextInput id={ids.title} value={title} maxLength={255} autoFocus onChange={e => setTitle(e.target.value)} />
        </FormField>
        <FormField label={t('create.description')} htmlFor={ids.desc} hint={t('create.descriptionHint')}>
          <TextArea id={ids.desc} rows={5} maxLength={20000} value={description} onChange={e => setDescription(e.target.value)} />
        </FormField>
        <FormGrid>
          <FormField label={t('create.assignee')} htmlFor={ids.assignee}>
            <AdminSelect id={ids.assignee} value={assigneeId} onChange={pickAssignee} options={peopleOptions} />
            {me && assigneeId !== me && (
              <button type="button" onClick={() => pickAssignee(me)} className="mt-1 text-xs font-medium text-accent-600 hover:underline">
                {t('create.assignToMe')}
              </button>
            )}
          </FormField>
          <FormField label={t('create.priority')} htmlFor={ids.priority}>
            <div className="flex items-center gap-2">
              <PriorityIcon priority={priority} />
              <AdminSelect id={ids.priority} className="flex-1" value={priority} onChange={v => setPriority(v as Priority)} options={PRIORITIES.map(x => ({ value: x, label: t(`priority.${x}`) }))} />
            </div>
          </FormField>
          <FormField label={t('create.due')} htmlFor={ids.due}>
            <DatePicker value={dueDate} onChange={setDueDate} clearable aria-label={t('create.due')} />
          </FormField>
        </FormGrid>
        {error && title.trim() && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
        <p className="text-xs text-foreground-muted">{t('create.moreLater')}</p>
      </div>
    </Dialog>
  )
}

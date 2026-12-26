'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { FormButton, api, useActionToast } from '@/components/admin/kit'
import type { TaskProject } from '@/lib/tasks/types'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import RemoveStatusDialog from './RemoveStatusDialog'
import TransitionMatrix from './TransitionMatrix'
import WorkflowStatuses from './WorkflowStatuses'
import { addStatus, defaultTarget, draftFrom, moveStatus, removeStatus, sameDraft, setAny, toggleTransition, updateStatus, workflowBody, workflowErrors, type DraftStatus } from './workflow-logic'

// One project's workflow, edited as a draft and saved whole (PUT /projects/<id>/workflow).

export default function WorkflowEditor({ project, onSaved }: { project: TaskProject; onSaved: (project: TaskProject) => void }) {
  const t = useTranslations('admin.tasks')
  const canWrite = useCanWrite('tasks')
  const toast = useActionToast()
  // Only the workflow resets the draft: a component change elsewhere keeps unsaved edits.
  const { statuses, transitions } = project
  const initial = useMemo(() => draftFrom({ statuses, transitions }), [statuses, transitions])
  const [draft, setDraft] = useState(initial)
  const [focusId, setFocusId] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [tried, setTried] = useState(false)

  useEffect(() => {
    setDraft(initial)
    setTried(false)
    setRemoving(null)
  }, [initial])

  const nameOf = (s: DraftStatus) => s.name.trim() || (s.key ? t(`status.${s.key}`) : t('settings.workflow.newStatus'))
  const dirty = !sameDraft(draft, initial)
  const errors = workflowErrors(draft)
  const gone = removing ? draft.statuses.find(s => s.id === removing) : undefined

  const remove = (id: string) => {
    const status = draft.statuses.find(s => s.id === id)
    if (!status) return
    if (status.saved) setRemoving(id)
    else setDraft(d => removeStatus(d, id))
  }

  const save = async () => {
    setTried(true)
    if (errors.length || busy) return
    setBusy(true)
    try {
      const { ok, data } = await api<{ project: TaskProject }>(`/api/admin/tasks/projects/${project.id}/workflow`, { method: 'PUT', json: workflowBody(draft) })
      if (!ok || !data.project) {
        toast.error(data.error || t('settings.workflow.failed'))
        return
      }
      toast.success(t('settings.workflow.saved'))
      onSaved(data.project)
    } catch {
      toast.error(t('settings.workflow.failed'))
    } finally {
      setBusy(false)
    }
  }

  if (!canWrite) return null
  return (
    <div className="space-y-6 max-md:space-y-4">
      <section className="space-y-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{t('settings.workflow.statuses')}</h3>
          <p className="text-xs text-foreground-muted">{t('settings.workflow.statusesHint')}</p>
        </div>
        <WorkflowStatuses
          statuses={draft.statuses}
          nameOf={nameOf}
          focusId={focusId}
          onChange={(id, patch) => setDraft(d => updateStatus(d, id, patch))}
          onMove={(i, by) => setDraft(d => moveStatus(d, i, by))}
          onRemove={remove}
          onAdd={() => {
            const next = addStatus(draft)
            setDraft(next.draft)
            setFocusId(next.id)
          }}
        />
      </section>

      <section className="space-y-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{t('settings.workflow.transitions.title')}</h3>
          <p className="text-xs text-foreground-muted">{t('settings.workflow.transitions.hint')}</p>
        </div>
        <TransitionMatrix
          statuses={draft.statuses}
          transitions={draft.transitions}
          nameOf={nameOf}
          onAny={(from, any) => setDraft(d => setAny(d, from, any))}
          onToggle={(from, to) => setDraft(d => toggleTransition(d, from, to))}
        />
      </section>

      {tried && errors.length > 0 && (
        <ul role="alert" className="space-y-1 text-sm text-red-600 dark:text-red-400">
          {errors.map(e => (
            <li key={e}>{t(`settings.workflow.errors.${e}`)}</li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {dirty && <span className="me-auto text-xs text-foreground-muted">{t('settings.workflow.unsaved')}</span>}
        <FormButton type="button" variant="secondary" disabled={!dirty || busy} onClick={() => setDraft(initial)}>
          {t('settings.workflow.discard')}
        </FormButton>
        <FormButton type="button" disabled={!dirty} pending={busy} pendingLabel={t('settings.saving')} onClick={() => void save()}>
          {t('settings.workflow.save')}
        </FormButton>
      </div>

      <RemoveStatusDialog
        name={gone ? nameOf(gone) : null}
        initial={removing ? defaultTarget(draft, removing) : null}
        options={draft.statuses.filter(s => s.id !== removing).map(s => ({ value: s.id, label: nameOf(s) }))}
        onClose={() => setRemoving(null)}
        onConfirm={target => {
          if (removing) setDraft(d => removeStatus(d, removing, target))
          setRemoving(null)
        }}
      />
    </div>
  )
}

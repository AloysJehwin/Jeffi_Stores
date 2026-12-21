'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { Dialog, FormButton, FormField, TextArea, TextInput, api, useActionToast } from '@/components/admin/kit'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import DatePicker from '@/components/ui/DatePicker'
import type { IssueCard, Sprint } from '@/lib/tasks/types'
import { BACKLOG, addDays, ymd } from './backlog-logic'

// Sprint dialogs: edit (name, goal, dates), start (same fields, then the sprint goes active) and complete.

const SPRINT_DAYS = 14

/** Edit a sprint, or start it: start defaults to today and the end two weeks on. */
export function SprintFormDialog({ mode, sprint, onClose, onDone }: { mode: 'edit' | 'start'; sprint: Sprint; onClose: () => void; onDone: () => void }) {
  const t = useTranslations('admin.tasks')
  const toast = useActionToast()
  const canWrite = useCanWrite('tasks')
  const starting = mode === 'start'
  const today = new Date()
  const [name, setName] = useState(sprint.name)
  const [goal, setGoal] = useState(sprint.goal ?? '')
  const [start, setStart] = useState(sprint.startDate ?? (starting ? ymd(today) : ''))
  const [end, setEnd] = useState(sprint.endDate ?? (starting ? ymd(addDays(today, SPRINT_DAYS)) : ''))
  const [busy, setBusy] = useState(false)
  const nameMissing = !name.trim()
  const datesMissing = starting && (!start || !end)
  const datesBackwards = !!start && !!end && end < start

  const submit = async () => {
    if (nameMissing || datesMissing || datesBackwards || busy) return
    setBusy(true)
    try {
      if (!starting) {
        const { ok, data } = await api(`/api/admin/tasks/sprints/${sprint.id}`, {
          method: 'PATCH',
          json: { name: name.trim(), goal: goal.trim() || null, startDate: start || null, endDate: end || null },
        })
        if (!ok) return toast.error(data.error || t('backlog.errors.save'))
        toast.success(t('backlog.saved'))
        return onDone()
      }
      if (name.trim() !== sprint.name) {
        const { ok, data } = await api(`/api/admin/tasks/sprints/${sprint.id}`, { method: 'PATCH', json: { name: name.trim() } })
        if (!ok) return toast.error(data.error || t('backlog.errors.save'))
      }
      // Raw fetch: a 409 here means another sprint went active meanwhile, and only the status says so.
      const res = await fetch(`/api/admin/tasks/sprints/${sprint.id}/start`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'x-requested-with': 'fetch' },
        body: JSON.stringify({ startDate: start, endDate: end, goal: goal.trim() || null }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string }
      if (res.status === 409) return toast.error(t('backlog.start.conflict'))
      if (!res.ok) return toast.error(data.error || t('backlog.errors.save'))
      toast.success(t('backlog.start.started', { name: name.trim() }))
      onDone()
    } catch {
      toast.error(t('backlog.errors.save'))
    } finally {
      setBusy(false)
    }
  }

  if (!canWrite) return null
  return (
    <Dialog
      open
      onClose={onClose}
      title={starting ? t('backlog.start.title') : t('backlog.editSprint')}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>
            {t('backlog.cancel')}
          </FormButton>
          <FormButton type="button" pending={busy} disabled={nameMissing || datesMissing || datesBackwards} onClick={() => void submit()}>
            {starting ? t('backlog.start.submit') : t('backlog.save')}
          </FormButton>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={e => {
          e.preventDefault()
          void submit()
        }}
      >
        <FormField label={t('backlog.form.name')} htmlFor="sprint-name" required error={nameMissing ? t('backlog.form.nameRequired') : undefined}>
          <TextInput id="sprint-name" value={name} maxLength={120} onChange={e => setName(e.target.value)} />
        </FormField>
        <FormField label={t('backlog.form.goal')} htmlFor="sprint-goal">
          <TextArea id="sprint-goal" value={goal} rows={3} maxLength={1000} onChange={e => setGoal(e.target.value)} />
        </FormField>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label={t('backlog.form.start')} required={starting}>
            <DatePicker value={start} onChange={setStart} clearable={!starting} aria-label={t('backlog.form.start')} />
          </FormField>
          <FormField label={t('backlog.form.end')} required={starting} error={datesBackwards ? t('backlog.form.endBeforeStart') : undefined}>
            <DatePicker value={end} onChange={setEnd} min={start || undefined} clearable={!starting} aria-label={t('backlog.form.end')} />
          </FormField>
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
}

/** Close the active sprint: done issues stay with it, open ones go to the backlog, a planned sprint or a new one. */
export function CompleteSprintDialog({ sprint, issues, planned, onClose, onDone }: { sprint: Sprint; issues: IssueCard[]; planned: Sprint[]; onClose: () => void; onDone: () => void }) {
  const t = useTranslations('admin.tasks')
  const toast = useActionToast()
  const canWrite = useCanWrite('tasks')
  const done = issues.filter(i => i.statusCategory === 'done').length
  const open = issues.length - done
  const [moveTo, setMoveTo] = useState<string>(planned[0]?.id ?? BACKLOG)
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (busy) return
    setBusy(true)
    try {
      const { ok, data } = await api<{ moved?: number }>(`/api/admin/tasks/sprints/${sprint.id}/complete`, { method: 'POST', json: { moveTo } })
      if (!ok) return toast.error(data.error || t('backlog.errors.save'))
      toast.success(t('backlog.complete.completed', { count: data.moved ?? open }))
      onDone()
    } catch {
      toast.error(t('backlog.errors.save'))
    } finally {
      setBusy(false)
    }
  }

  if (!canWrite) return null
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('backlog.complete.title', { name: sprint.name })}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>
            {t('backlog.cancel')}
          </FormButton>
          <FormButton type="button" pending={busy} onClick={() => void submit()}>
            {t('backlog.completeSprint')}
          </FormButton>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-lg border border-border-default p-3">
            <p className="text-2xl font-semibold tabular-nums text-green-700 dark:text-green-400">{done}</p>
            <p className="text-xs text-foreground-muted">{t('backlog.complete.done', { count: done })}</p>
          </div>
          <div className="rounded-lg border border-border-default p-3">
            <p className="text-2xl font-semibold tabular-nums text-foreground">{open}</p>
            <p className="text-xs text-foreground-muted">{t('backlog.complete.open', { count: open })}</p>
          </div>
        </div>
        {open > 0 ? (
          <FormField label={t('backlog.complete.moveTo')}>
            <AdminSelect
              ariaLabel={t('backlog.complete.moveTo')}
              value={moveTo}
              onChange={setMoveTo}
              options={[
                { value: BACKLOG, label: t('backlog.title') },
                ...planned.map(s => ({ value: s.id, label: s.name })),
                { value: 'new', label: t('backlog.complete.newSprint') },
              ]}
            />
          </FormField>
        ) : (
          <p className="text-sm text-foreground-muted">{t('backlog.complete.allDone')}</p>
        )}
      </div>
    </Dialog>
  )
}

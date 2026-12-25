'use client'

import { useLocale, useTranslations } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import { ISSUE_TYPES, PRIORITIES, type IssueType, type Priority } from '@/lib/tasks/types'
import { Avatar, minutesLabel, parseDuration, PriorityIcon, TypeIcon } from '../ui'
import { dueTone } from '../board/board-logic'
import { InlineText } from './InlineEdit'
import { timeProgress } from './issue-logic'
import { Field } from './parts'
import { ComponentsField, LabelsField, ParentField } from './PickFields'
import StatusControl, { ResolutionControl } from './StatusControl'
import type { IssueControl } from './use-issue'
import WatchersReminders from './WatchersReminders'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

// The details column: every field of the issue, editable in place for writers, plain text for readers.

const TONE = { overdue: 'text-red-600 dark:text-red-400', soon: 'text-amber-600 dark:text-amber-400' }

function Person({ person, empty }: { person: { id: string; name: string } | null; empty: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <Avatar person={person} />
      <span className={`truncate ${person ? '' : 'text-foreground-muted'}`}>{person?.name ?? empty}</span>
    </span>
  )
}

export default function IssueFields({ ctl }: { ctl: IssueControl }) {
  const t = useTranslations('admin.tasks')
  const locale = useLocale()
  const sf = useStoreFormatters()
  const { issue, project, sprints, people, canWrite, patch } = ctl
  const done = issue.statusCategory === 'done'
  const when = (v: string) => sf.date(v, { dateStyle: 'medium', timeStyle: 'short' })
  const tone = dueTone(issue.dueDate, done)

  const types = ISSUE_TYPES.filter(x => x !== 'subtask' || issue.parentId || issue.type === 'subtask')
  const sprintOptions = [{ value: '', label: t('issue.sprint.none') }, ...sprints.map(s => ({ value: s.id, label: s.name }))]
  if (issue.sprintId && !sprints.some(s => s.id === issue.sprintId)) sprintOptions.push({ value: issue.sprintId, label: t('issue.sprint.closed') })

  const duration = (field: 'estimateMinutes' | 'remainingMinutes', label: string) => (
    <InlineText
      label={label}
      canEdit={canWrite}
      value={issue[field] ? minutesLabel(issue[field]) : ''}
      placeholder={t('issue.time.placeholder')}
      validate={v => (!v || parseDuration(v) != null ? null : t('issue.time.invalid'))}
      onSave={v => {
        const m = v ? parseDuration(v) : null
        const input = field === 'estimateMinutes' ? { estimateMinutes: m } : { remainingMinutes: m }
        return patch(input, input)
      }}
    />
  )

  return (
    <div className="space-y-5 max-md:space-y-4">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4 [@container_(min-width:52rem)]:grid-cols-1">
        <Field label={t('issue.field.status')}>
          <StatusControl ctl={ctl} />
        </Field>
        {done && (
          <Field label={t('issue.field.resolution')}>
            <ResolutionControl ctl={ctl} />
          </Field>
        )}
        <Field label={t('issue.field.assignee')}>
          {canWrite ? (
            <AdminSelect
              sm
              ariaLabel={t('issue.field.assignee')}
              value={issue.assignee?.id ?? ''}
              onChange={id => {
                const person = people.find(p => p.id === id) ?? null
                if ((person?.id ?? null) !== (issue.assignee?.id ?? null)) void patch({ assigneeId: person?.id ?? null }, { assignee: person })
              }}
              options={[{ value: '', label: t('people.unassigned') }, ...people.map(p => ({ value: p.id, label: p.name }))]}
            />
          ) : (
            <Person person={issue.assignee} empty={t('people.unassigned')} />
          )}
        </Field>
        <Field label={t('issue.field.reporter')}>
          <Person person={issue.reporter} empty={t('issue.none')} />
        </Field>
        <Field label={t('issue.field.priority')}>
          {canWrite ? (
            <AdminSelect sm ariaLabel={t('issue.field.priority')} value={issue.priority} onChange={v => v !== issue.priority && void patch({ priority: v as Priority }, { priority: v as Priority })} options={PRIORITIES.map(p => ({ value: p, label: t(`priority.${p}`) }))} />
          ) : (
            <span className="inline-flex items-center gap-1.5">
              <PriorityIcon priority={issue.priority} />
              {t(`priority.${issue.priority}`)}
            </span>
          )}
        </Field>
        <Field label={t('issue.field.type')}>
          {canWrite ? (
            <AdminSelect sm ariaLabel={t('issue.field.type')} value={issue.type} onChange={v => v !== issue.type && void patch({ type: v as IssueType }, { type: v as IssueType })} options={types.map(x => ({ value: x, label: t(`type.${x}`) }))} />
          ) : (
            <span className="inline-flex items-center gap-1.5">
              <TypeIcon type={issue.type} />
              {t(`type.${issue.type}`)}
            </span>
          )}
        </Field>
        <Field label={t('issue.field.sprint')}>
          {canWrite ? (
            <AdminSelect sm ariaLabel={t('issue.field.sprint')} value={issue.sprintId ?? ''} onChange={id => (id || null) !== issue.sprintId && void patch({ sprintId: id || null }, { sprintId: id || null })} options={sprintOptions} />
          ) : (
            <span>{sprintOptions.find(o => o.value === (issue.sprintId ?? ''))?.label}</span>
          )}
        </Field>
        <Field label={t('issue.field.storyPoints')}>
          <InlineText
            label={t('issue.field.storyPoints')}
            canEdit={canWrite}
            value={issue.storyPoints == null ? '' : String(issue.storyPoints)}
            validate={v => (!v || (/^\d+(\.\d+)?$/.test(v) && Number(v) <= 9999) ? null : t('issue.points.invalid'))}
            onSave={v => {
              const n = v ? Number(v) : null
              return patch({ storyPoints: n }, { storyPoints: n })
            }}
          />
        </Field>
        <Field label={t('issue.field.dueDate')}>
          {canWrite ? (
            <DatePicker size="sm" clearable aria-label={t('issue.field.dueDate')} value={issue.dueDate ?? ''} onChange={v => (v || null) !== issue.dueDate && void patch(issue.dueAt ? { dueAt: null, dueDate: v || null } : { dueDate: v || null }, { dueDate: v || null, dueAt: null })} />
          ) : (
            <span className={tone ? TONE[tone] : issue.dueDate ? '' : 'text-foreground-muted'}>{issue.dueDate ? formatDate(`${issue.dueDate}T00:00:00Z`, locale, { dateStyle: 'medium' }, 'UTC') : t('issue.none')}</span>
          )}
          {tone === 'overdue' && canWrite && <p className={`mt-1 text-xs ${TONE.overdue}`}>{t('issue.overdue')}</p>}
          {issue.dueAt && <p className="mt-1 text-xs text-foreground-muted">{t('issue.dueAt', { time: when(issue.dueAt) })}</p>}
        </Field>
        <Field label={t('issue.field.startDate')}>
          {canWrite ? (
            <DatePicker size="sm" clearable aria-label={t('issue.field.startDate')} value={issue.startDate ?? ''} onChange={v => (v || null) !== issue.startDate && void patch({ startDate: v || null }, { startDate: v || null })} />
          ) : (
            <span className={issue.startDate ? '' : 'text-foreground-muted'}>{issue.startDate ? formatDate(`${issue.startDate}T00:00:00Z`, locale, { dateStyle: 'medium' }, 'UTC') : t('issue.none')}</span>
          )}
        </Field>
        <Field label={t('issue.field.parent')}>
          <ParentField ctl={ctl} />
        </Field>
        {issue.customer && (
          <Field label={t('issue.field.customer')}>
            <span className="truncate">{issue.customer.name}</span>
          </Field>
        )}
      </dl>

      <dl className="space-y-4">
        <Field label={t('issue.field.labels')}>
          <LabelsField ctl={ctl} />
        </Field>
        {!!project?.components.length && (
          <Field label={t('issue.field.components')}>
            <ComponentsField ctl={ctl} />
          </Field>
        )}
      </dl>

      <div>
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{t('issue.time.title')}</h3>
        <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-surface-secondary" role="progressbar" aria-label={t('issue.time.progress')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={timeProgress(issue.spentMinutes, issue.estimateMinutes, issue.remainingMinutes)}>
          <div className="h-full rounded-full bg-accent-500" style={{ width: `${timeProgress(issue.spentMinutes, issue.estimateMinutes, issue.remainingMinutes)}%` }} />
        </div>
        <dl className="grid grid-cols-3 gap-3">
          <Field label={t('issue.field.estimate')}>{duration('estimateMinutes', t('issue.field.estimate'))}</Field>
          <Field label={t('issue.field.remaining')}>{duration('remainingMinutes', t('issue.field.remaining'))}</Field>
          <Field label={t('issue.field.spent')}>
            <span className="block py-1">{minutesLabel(issue.spentMinutes)}</span>
          </Field>
        </dl>
      </div>

      <WatchersReminders ctl={ctl} />

      <dl className="grid grid-cols-2 gap-3 border-t border-border-default pt-4 text-xs [@container_(min-width:52rem)]:grid-cols-1">
        <Field label={t('issue.field.created')}>
          <time dateTime={issue.createdAt} className="text-xs text-foreground-muted">
            {when(issue.createdAt)}
          </time>
        </Field>
        <Field label={t('issue.field.updated')}>
          <time dateTime={issue.updatedAt} className="text-xs text-foreground-muted">
            {when(issue.updatedAt)}
          </time>
        </Field>
      </dl>
    </div>
  )
}

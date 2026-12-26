'use client'

import { useEffect, useRef, useState } from 'react'
import { Bell } from 'lucide-react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { Card, Field, Fields, FormButton, FormField, StatusBadge, TextArea } from '@/components/admin/kit'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import type { EnquiryDetail } from '@/lib/enquiries/detail'
import { ENQUIRY_STATUSES } from '@/lib/enquiries/sources'
import type { Person } from '@/lib/tasks/types'
import { enquiryStatus } from '../../_status'
import type { ChangeEnquiry } from '../EnquiryDetailClient'
import RemindDialog from './RemindDialog'

interface Props {
  e: EnquiryDetail
  people: Person[]
  me: string | null
  canWrite: boolean
  change: ChangeEnquiry
}

const link = 'relative hit-44 text-xs font-medium text-accent-600 hover:underline disabled:opacity-50 dark:text-accent-400'

/** Where the enquiry stands, who has it, and what to remember. */
export default function EnquiryWork({ e, people, me, canWrite, change }: Props) {
  const t = useTranslations('admin.customers')
  const tt = useTranslations('admin.tasks')
  const tc = useTranslations('common')
  const sf = useStoreFormatters()
  const canRemind = useCanWrite('tasks') && canWrite
  const statuses = enquiryStatus(t)
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState(e.note ?? '')
  const [reminding, setReminding] = useState(false)
  const saved = useRef(e.note ?? '')
  // A colleague's note comes in, unless this one is being written.
  useEffect(() => {
    const was = saved.current
    saved.current = e.note ?? ''
    setNote(n => (n === was ? (e.note ?? '') : n))
  }, [e.note])

  const save = async (what: string, c: Record<string, unknown>) => {
    setBusy(what)
    await change(c)
    setBusy('')
  }

  if (!canWrite)
    return (
      <Card title={t('enquiries.work.title')}>
        <Fields cols={1}>
          <Field label={t('enquiries.col.status')} value={<StatusBadge status={e.status} map={statuses} />} />
          <Field label={t('enquiries.col.assigned')} value={e.assigned_name || t('enquiries.nobody')} />
          {e.replied_at && <Field label={t('enquiries.work.answered')} value={sf.dateTime(e.replied_at)} />}
          {e.note && <Field label={t('enquiries.work.note')} value={<span className="whitespace-pre-line">{e.note}</span>} />}
        </Fields>
      </Card>
    )

  // Somebody who left still stands there until it goes to another.
  const gone = e.assigned_to && !people.some(p => p.id === e.assigned_to) ? [{ value: e.assigned_to, label: e.assigned_name || '-' }] : []
  const mine = !!me && people.some(p => p.id === me) && e.assigned_to !== me
  return (
    <Card title={t('enquiries.work.title')} hint={e.replied_at ? t('enquiries.work.answeredOn', { date: sf.dateTime(e.replied_at) }) : undefined}>
      <div className="space-y-4">
        <FormField label={t('enquiries.col.status')} htmlFor="enquiry-status">
          <AdminSelect
            md
            id="enquiry-status"
            value={e.status}
            disabled={busy === 'status'}
            onChange={status => void save('status', { status })}
            options={ENQUIRY_STATUSES.map(s => ({ value: s, label: statuses[s].label }))}
          />
        </FormField>
        <FormField label={t('enquiries.col.assigned')} htmlFor="enquiry-assigned">
          <AdminSelect
            md
            id="enquiry-assigned"
            value={e.assigned_to ?? ''}
            disabled={busy === 'assigned'}
            onChange={v => void save('assigned', { assignedTo: v || null })}
            options={[{ value: '', label: t('enquiries.nobody') }, ...gone, ...people.map(p => ({ value: p.id, label: p.name }))]}
          />
          {mine && (
            <button type="button" className={`mt-2 ${link}`} disabled={busy === 'assigned'} onClick={() => void save('assigned', { assignedTo: me })}>
              {t('enquiries.work.toMe')}
            </button>
          )}
        </FormField>
        <FormField label={t('enquiries.work.note')} htmlFor="enquiry-note" hint={t('enquiries.work.noteHint')}>
          <TextArea id="enquiry-note" rows={3} value={note} maxLength={5000} onChange={ev => setNote(ev.target.value)} />
        </FormField>
        <div className="flex flex-wrap items-center gap-2">
          {note.trim() !== (e.note ?? '') && (
            <FormButton type="button" pending={busy === 'note'} onClick={() => void save('note', { note })}>
              {tc('actions.save')}
            </FormButton>
          )}
          {canRemind && (
            <button type="button" onClick={() => setReminding(true)} className="control-md border border-border-default bg-surface-elevated text-foreground hover:bg-surface-secondary">
              <Bell className="h-4 w-4" />
              {tt('issue.reminders.title')}
            </button>
          )}
        </div>
      </div>
      {reminding && <RemindDialog url={`/api/admin/enquiries/${e.id}/reminder`} onClose={() => setReminding(false)} />}
    </Card>
  )
}

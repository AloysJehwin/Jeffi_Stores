'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { api, Dialog, FormButton, FormField, TextInput, useActionToast } from '@/components/admin/kit'
import DateTimePicker from '@/components/ui/DateTimePicker'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { fromLocalInput, toLocalInput } from '../../../tasks/_components/issue/issue-logic'

const tomorrow = () => new Date(Date.now() + 24 * 60 * 60 * 1000)

/** A follow-up of the caller's own: a task linked to the enquiry, with a reminder. */
export default function RemindDialog({ url, onClose }: { url: string; onClose: () => void }) {
  const t = useTranslations('admin.customers')
  const tt = useTranslations('admin.tasks')
  const tc = useTranslations('common')
  const sf = useStoreFormatters()
  const toast = useActionToast()
  const [at, setAt] = useState(() => toLocalInput(tomorrow()))
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const save = async () => {
    const remindAt = fromLocalInput(at)
    if (!remindAt || new Date(remindAt).getTime() <= Date.now()) return toast.error(tt('issue.reminders.future'))
    setBusy(true)
    try {
      const { ok, data } = await api(url, { method: 'POST', json: { remindAt, ...(note.trim() ? { note: note.trim() } : {}) } })
      if (!ok) return toast.error(data.error || t('enquiries.work.remindFailed'))
      toast.success(tt('issue.reminders.set', { time: sf.date(remindAt, { dateStyle: 'medium', timeStyle: 'short' }) }))
      onClose()
    } catch {
      toast.error(t('enquiries.work.remindFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={tt('issue.reminders.title')}
      description={t('enquiries.work.remindHint')}
      size="sm"
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>
            {tc('actions.cancel')}
          </FormButton>
          <FormButton type="button" onClick={save} pending={busy}>
            {tt('issue.reminders.save')}
          </FormButton>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label={tt('issue.reminders.when')}>
          <DateTimePicker value={at} min={toLocalInput(new Date())} onChange={setAt} />
        </FormField>
        <FormField label={tt('issue.reminders.note')} htmlFor="enquiry-remind-note">
          <TextInput id="enquiry-remind-note" value={note} maxLength={255} onChange={ev => setNote(ev.target.value)} placeholder={tt('issue.reminders.notePlaceholder')} />
        </FormField>
      </div>
    </Dialog>
  )
}

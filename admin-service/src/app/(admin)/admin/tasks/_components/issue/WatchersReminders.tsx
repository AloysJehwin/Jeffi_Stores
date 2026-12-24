'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Bell } from 'lucide-react'
import { api, FormButton, FormField, TextInput, useActionToast } from '@/components/admin/kit'
import DateTimePicker from '@/components/ui/DateTimePicker'
import type { Reminder } from '@/lib/tasks/types'
import { Avatar } from '../ui'
import { fromLocalInput, fromZonedInput, toLocalInput, toZonedInput } from './issue-logic'
import { iconBtn, RemoveButton } from './parts'
import type { IssueControl } from './use-issue'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

// Who watches the issue, and the viewer's own reminders ("Remind me").

const inAnHour = () => new Date(Date.now() + 60 * 60 * 1000)

export default function WatchersReminders({ ctl }: { ctl: IssueControl }) {
  const t = useTranslations('admin.tasks')
  const tc = useTranslations('common')
  const sf = useStoreFormatters()
  // Abroad a typed time is on the store's clock, like the times listed here; India's reads the browser's as before.
  const india = useStoreIsIndia()
  const tz = useStoreConfig().region?.timeZone
  const toInput = (v: Date) => (india || !tz ? toLocalInput(v) : toZonedInput(v, tz))
  const toast = useActionToast()
  const { issue } = ctl
  const [reminders, setReminders] = useState<Reminder[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [at, setAt] = useState(() => toInput(inAnHour()))
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    api<{ reminders: Reminder[] }>(`/api/admin/tasks/issues/${issue.id}/reminders`)
      .then(({ ok, data }) => live && setReminders(ok ? (data.reminders ?? []) : []))
      .catch(() => live && setReminders([]))
    return () => {
      live = false
    }
  }, [issue.id])

  const add = async () => {
    const remindAt = india || !tz ? fromLocalInput(at) : fromZonedInput(at, tz)
    if (!remindAt || new Date(remindAt).getTime() <= Date.now()) return toast.error(t('issue.reminders.future'))
    setBusy(true)
    try {
      const { ok, data } = await api<{ reminder: Reminder }>(`/api/admin/tasks/issues/${issue.id}/reminders`, { method: 'POST', json: { remindAt, ...(note.trim() ? { note: note.trim() } : {}) } })
      if (!ok || !data.reminder) return toast.error(data.error || t('issue.saveFailed'))
      setReminders(list => [...(list ?? []), data.reminder].sort((a, b) => a.remindAt.localeCompare(b.remindAt)))
      setAdding(false)
      setNote('')
      toast.success(t('issue.reminders.set', { time: sf.date(remindAt, { dateStyle: 'medium', timeStyle: 'short' }) }))
    } catch {
      toast.error(t('issue.saveFailed'))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: string) => {
    const before = reminders
    setReminders(list => (list ?? []).filter(r => r.id !== id))
    try {
      const { ok, data } = await api(`/api/admin/tasks/reminders/${id}`, { method: 'DELETE' })
      if (ok) return
      toast.error(data.error || t('issue.saveFailed'))
    } catch {
      toast.error(t('issue.saveFailed'))
    }
    setReminders(before)
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{t('issue.watchers.title', { count: issue.watchers.length })}</h3>
        {issue.watchers.length ? (
          <ul className="space-y-1.5">
            {issue.watchers.map(w => (
              <li key={w.id} className="flex min-w-0 items-center gap-2 text-sm">
                <Avatar person={w} />
                <span className="truncate">{w.name}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-foreground-muted">{t('issue.watchers.none')}</p>
        )}
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{t('issue.reminders.title')}</h3>
          {!adding && (
            <button
              type="button"
              onClick={() => {
                setAt(toInput(inAnHour()))
                setAdding(true)
              }}
              aria-label={t('issue.reminders.add')}
              title={t('issue.reminders.add')}
              className={iconBtn}
            >
              <Bell className="h-4 w-4" />
            </button>
          )}
        </div>
        {adding && (
          <div className="mb-3 space-y-2 rounded-lg border border-border-default p-3">
            <FormField label={t('issue.reminders.when')}>
              <DateTimePicker size="sm" value={at} min={toInput(new Date())} onChange={setAt} />
            </FormField>
            <FormField label={t('issue.reminders.note')}>
              <TextInput aria-label={t('issue.reminders.note')} value={note} maxLength={255} onChange={e => setNote(e.target.value)} placeholder={t('issue.reminders.notePlaceholder')} />
            </FormField>
            <div className="flex gap-2">
              <FormButton type="button" onClick={add} pending={busy}>
                {t('issue.reminders.save')}
              </FormButton>
              <FormButton type="button" variant="secondary" onClick={() => setAdding(false)}>
                {tc('actions.cancel')}
              </FormButton>
            </div>
          </div>
        )}
        {reminders?.length ? (
          <ul className="space-y-1">
            {reminders.map(r => (
              <li key={r.id} className="flex items-start justify-between gap-2 text-sm">
                <div className="min-w-0">
                  <time dateTime={r.remindAt} className={r.sentAt ? 'text-foreground-muted line-through' : ''}>
                    {sf.date(r.remindAt, { dateStyle: 'medium', timeStyle: 'short' })}
                  </time>
                  {r.note && <p className="truncate text-xs text-foreground-muted">{r.note}</p>}
                </div>
                <RemoveButton label={t('issue.reminders.remove')} onClick={() => void remove(r.id)} />
              </li>
            ))}
          </ul>
        ) : (
          !adding && reminders && <p className="text-sm text-foreground-muted">{t('issue.reminders.none')}</p>
        )}
      </div>
    </div>
  )
}

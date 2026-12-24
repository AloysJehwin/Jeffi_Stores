'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { api, FormButton, FormField, TextInput, useActionToast } from '@/components/admin/kit'
import DateTimePicker from '@/components/ui/DateTimePicker'
import type { Worklog } from '@/lib/tasks/types'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Avatar, minutesLabel, parseDuration } from '../ui'
import { fromLocalInput, fromZonedInput, toLocalInput, toZonedInput } from './issue-logic'
import { Muted, RemoveButton } from './parts'
import type { IssueControl } from './use-issue'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

// Time logged on the issue: "Log time" (2h 30m, started, note, time left) and the entries, newest first.

export default function WorklogTab({ ctl }: { ctl: IssueControl }) {
  const t = useTranslations('admin.tasks')
  const tc = useTranslations('common')
  const sf = useStoreFormatters()
  // Abroad the typed start is on the store's clock, like the entries listed here; India's reads the browser's as before.
  const india = useStoreIsIndia()
  const tz = useStoreConfig().region?.timeZone
  const toInput = (v: Date) => (india || !tz ? toLocalInput(v) : toZonedInput(v, tz))
  const toast = useActionToast()
  const { issue, me, reload } = ctl
  const canWrite = useCanWrite('tasks')
  const [list, setList] = useState<Worklog[] | null>(null)
  const [open, setOpen] = useState(false)
  const [spent, setSpent] = useState('')
  const [started, setStarted] = useState(() => toInput(new Date()))
  const [note, setNote] = useState('')
  const [left, setLeft] = useState('')
  const [busy, setBusy] = useState(false)
  const minutes = parseDuration(spent)
  const remaining = left.trim() ? parseDuration(left) : null
  const bad = (!!spent.trim() && (minutes == null || minutes < 1)) || (!!left.trim() && remaining == null)

  useEffect(() => {
    let live = true
    api<{ worklogs: Worklog[] }>(`/api/admin/tasks/issues/${issue.id}/worklogs`)
      .then(({ ok, data }) => live && setList(ok ? (data.worklogs ?? []) : []))
      .catch(() => live && setList([]))
    return () => {
      live = false
    }
  }, [issue.id])

  const add = async () => {
    if (!minutes || minutes < 1 || bad) return
    setBusy(true)
    try {
      const json = { minutes, startedAt: india || !tz ? fromLocalInput(started) : fromZonedInput(started, tz), ...(note.trim() ? { note: note.trim() } : {}), ...(remaining != null ? { remainingMinutes: remaining } : {}) }
      const { ok, data } = await api<{ worklog: Worklog }>(`/api/admin/tasks/issues/${issue.id}/worklogs`, { method: 'POST', json })
      if (!ok || !data.worklog) return toast.error(data.error || t('issue.worklog.failed'))
      setList(l => [data.worklog, ...(l ?? [])].sort((a, b) => b.startedAt.localeCompare(a.startedAt)))
      setOpen(false)
      setSpent('')
      setNote('')
      setLeft('')
      await reload()
    } catch {
      toast.error(t('issue.worklog.failed'))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (w: Worklog) => {
    const before = list
    setList(l => (l ?? []).filter(x => x.id !== w.id))
    try {
      const { ok, data } = await api(`/api/admin/tasks/worklogs/${w.id}`, { method: 'DELETE' })
      if (ok) return void reload()
      toast.error(data.error || t('issue.worklog.failed'))
    } catch {
      toast.error(t('issue.worklog.failed'))
    }
    setList(before)
  }

  return (
    <div className="space-y-4">
      {canWrite &&
        (open ? (
          <div className="space-y-3 rounded-lg border border-border-default p-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label={t('issue.worklog.spent')} hint={t('issue.worklog.spentHint')} error={spent.trim() && (minutes == null || minutes < 1) ? t('issue.time.invalid') : undefined}>
                <TextInput autoFocus aria-label={t('issue.worklog.spent')} value={spent} placeholder={t('issue.time.placeholder')} onChange={e => setSpent(e.target.value)} />
              </FormField>
              <FormField label={t('issue.worklog.started')}>
                <DateTimePicker size="sm" value={started} onChange={setStarted} />
              </FormField>
              <FormField label={t('issue.worklog.remaining')} hint={t('issue.worklog.remainingHint')} error={left.trim() && remaining == null ? t('issue.time.invalid') : undefined}>
                <TextInput aria-label={t('issue.worklog.remaining')} value={left} placeholder={issue.remainingMinutes ? minutesLabel(issue.remainingMinutes) : t('issue.time.placeholder')} onChange={e => setLeft(e.target.value)} />
              </FormField>
              <FormField label={t('issue.worklog.note')}>
                <TextInput aria-label={t('issue.worklog.note')} value={note} maxLength={2000} onChange={e => setNote(e.target.value)} />
              </FormField>
            </div>
            <div className="flex gap-2">
              <FormButton type="button" onClick={add} pending={busy} disabled={!minutes || bad}>
                {t('issue.worklog.save')}
              </FormButton>
              <FormButton type="button" variant="secondary" onClick={() => setOpen(false)}>
                {tc('actions.cancel')}
              </FormButton>
            </div>
          </div>
        ) : (
          <FormButton
            type="button"
            variant="secondary"
            onClick={() => {
              setStarted(toInput(new Date()))
              setOpen(true)
            }}
          >
            {t('issue.worklog.log')}
          </FormButton>
        ))}

      {list == null ? (
        <Muted>{t('issue.loading')}</Muted>
      ) : list.length ? (
        <ul className="space-y-3">
          {list.map(w => (
            <li key={w.id} className="flex gap-3">
              <Avatar person={w.admin} size="h-7 w-7 text-[11px]" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="text-foreground">
                  {t('issue.worklog.entry', { name: w.admin?.name ?? t('issue.someone'), time: minutesLabel(w.minutes) })}
                </p>
                <p className="text-xs text-foreground-muted">{sf.date(w.startedAt, { dateStyle: 'medium', timeStyle: 'short' })}</p>
                {w.note && <p className="mt-0.5 whitespace-pre-wrap break-words text-foreground-muted">{w.note}</p>}
              </div>
              {canWrite && w.admin?.id === me && <RemoveButton label={t('issue.worklog.remove')} onClick={() => void remove(w)} />}
            </li>
          ))}
        </ul>
      ) : (
        <Muted>{t('issue.worklog.none')}</Muted>
      )}
    </div>
  )
}

'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { api, useActionToast } from '@/components/admin/kit'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { Sk } from '@/components/admin/kit/skeleton'
import type { TeamTask } from '@/lib/team-hub/types'
import { RecordChip } from './RecordCards'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { day, type TeamEvents } from './shared'

/** A conversation's tasks, open or done, with a checkbox to finish one. Follows realtime task frames. */
export default function TasksList({ apiBase, events, channelId }: { apiBase: string; events: TeamEvents; channelId: string }) {
  const timeZone = useStoreConfig().region?.timeZone
  const toast = useActionToast()
  const [status, setStatus] = useState<'open' | 'done'>('open')
  const [tasks, setTasks] = useState<TeamTask[] | null>(null)

  const load = useCallback(async () => {
    const r = await api<{ tasks: TeamTask[] }>(`${apiBase}/tasks?channel=${channelId}&status=${status}`)
    setTasks(r.ok ? r.data.tasks ?? [] : [])
  }, [apiBase, channelId, status])

  useEffect(() => {
    setTasks(null)
    void load()
    return events(
      f => f.type === 'task' && f.channelId === channelId && void load(),
      s => s === 'open' && void load()
    )
  }, [events, channelId, load])

  const toggle = async (t: TeamTask) => {
    const next = t.status === 'done' ? 'open' : 'done'
    setTasks(list => (list ?? []).filter(x => x.id !== t.id))
    const r = await api(`${apiBase}/tasks/${t.id}`, { method: 'PATCH', json: { status: next } })
    if (!r.ok) {
      toast.error(r.data.error ?? 'Could not update the task')
      void load()
    }
  }

  return (
    <div className="space-y-3">
      <SegmentedControl ariaLabel="Task status" options={[{ value: 'open', label: 'Open' }, { value: 'done', label: 'Done' }]} value={status} onChange={setStatus} />
      {!tasks ? (
        <div className="space-y-2" aria-busy="true">
          <Sk className="h-12 w-full rounded-lg" />
          <Sk className="h-12 w-full rounded-lg" />
        </div>
      ) : !tasks.length ? (
        <p className="py-4 text-center text-xs text-foreground-muted">{status === 'open' ? 'No open tasks. Make one from a message.' : 'Nothing done yet.'}</p>
      ) : (
        <ul className="space-y-1.5" aria-label={`${status === 'open' ? 'Open' : 'Done'} tasks`}>
          {tasks.map(t => {
            const done = t.status === 'done'
            const late = !done && !!t.dueAt && +new Date(t.dueAt) < Date.now()
            return (
              <li key={t.id} className="flex items-start gap-2 rounded-lg border border-border-default bg-surface px-2.5 py-2">
                <button type="button" role="checkbox" aria-checked={done} aria-label={done ? `Reopen ${t.title}` : `Mark ${t.title} done`} onClick={() => void toggle(t)} className={`mt-0.5 flex h-5 w-5 max-md:relative max-md:hit-44 shrink-0 items-center justify-center rounded-md border ${done ? 'border-primary-500 bg-primary-500 text-white' : 'border-border-secondary hover:border-primary-400'}`}>
                  {done && <Check className="h-3.5 w-3.5" aria-hidden />}
                </button>
                <span className="min-w-0 flex-1">
                  <span className={`block break-words text-sm ${done ? 'text-foreground-muted line-through' : 'font-medium text-foreground'}`}>{t.title}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-foreground-muted">
                    <span>{t.assigneeName}</span>
                    {t.dueAt && <span className={late ? 'font-medium text-red-600 dark:text-red-400' : ''}>{`Due ${day(t.dueAt, timeZone)}`}</span>}
                  </span>
                  {t.record && (
                    <span className="mt-1 block">
                      <RecordChip record={t.record} />
                    </span>
                  )}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

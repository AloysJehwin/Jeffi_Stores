'use client'

import { useCallback, useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, btnPrimary } from '@/components/admin/kit/core'
import { fieldInputCls } from '@/components/admin/kit/form'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import type { OutreachProgramState } from '@controller/lib/outreach/types'
import { API, isE164 } from '@controller/app/(controller)/controller/workflows/shared'

const MAX_NUMBERS = 10
const OPEN = '09:30'
const CLOSE = '20:30'
const parseNumbers = (s: string) => s.split(/[\s,;]+/).map(x => x.trim()).filter(Boolean)

/** What the old Program tab held: live outreach on/off, the calling window, daily cap, concurrency and the numbers reachable while it is off. */
export default function ExecutionSettings({ onClose }: { onClose: () => void }) {
  const canWrite = useCanWrite('ecom_outreach:write')
  const toast = useActionToast()
  const [state, setState] = useState<OutreachProgramState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({ daily_cap: 0, concurrency: 1, window_start: OPEN, window_end: CLOSE, numbers: '' })

  const apply = useCallback((s: OutreachProgramState) => {
    setState(s)
    setForm({ daily_cap: s.daily_cap, concurrency: s.concurrency, window_start: s.window_start, window_end: s.window_end, numbers: s.test_numbers.join('\n') })
  }, [])
  useEffect(() => {
    api<{ state: OutreachProgramState }>(`${API}/program`).then(({ ok, data }) => (ok ? apply(data.state) : setError(data.error || 'Could not load the settings')))
  }, [apply])

  async function patch(body: Record<string, unknown>, done: string) {
    setSaving(true)
    const { ok, data } = await api<{ state: OutreachProgramState }>(`${API}/program`, { method: 'PATCH', json: body })
    setSaving(false)
    if (!ok) return toast.error(data.error || 'Could not save')
    toast.success(done)
    apply(data.state)
  }

  const close = <IconButton icon={X} label="Close settings" onClick={onClose} />
  if (error) return <Card title="Settings" action={close}><p className="text-sm text-red-600 dark:text-red-400">{error}</p></Card>
  if (!state) return <div className="h-48 animate-pulse rounded-xl border border-border-default bg-surface-elevated" />

  const numbers = parseNumbers(form.numbers)
  const badNumber = numbers.find(n => !isE164(n))
  const numbersError = badNumber ? `${badNumber} is not in E.164 form (+919876543210)` : numbers.length > MAX_NUMBERS ? `At most ${MAX_NUMBERS} numbers` : null
  const windowError = form.window_start < OPEN || form.window_end > CLOSE || form.window_start >= form.window_end ? `The window must sit inside ${OPEN}-${CLOSE} IST, start before end` : null
  const field = 'space-y-1 text-xs text-foreground-muted'

  return (
    <Card title="Settings" hint="Guards every execution, test or production, the same way. Calls never go out on DND or suppressed numbers." action={close}>
      <div className="space-y-5" data-testid="execution-settings">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-default p-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">Live outreach</p>
            <p className="text-xs text-foreground-muted">{state.enabled ? 'On: calls and messages reach any eligible number.' : 'Off: only the numbers listed below can be reached.'}</p>
          </div>
          <Toggle label={state.enabled ? 'On' : 'Off'} checked={state.enabled} disabled={!canWrite || saving} onChange={on => patch({ enabled: on }, on ? 'Live outreach on' : 'Live outreach off')} />
        </div>

        <div>
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className={field}>
              Daily call cap
              <input type="number" min={0} max={5000} className={fieldInputCls} value={form.daily_cap} disabled={!canWrite} onChange={e => setForm({ ...form, daily_cap: Number(e.target.value) })} />
            </label>
            <label className={field}>
              Concurrency
              <input type="number" min={1} max={20} className={fieldInputCls} value={form.concurrency} disabled={!canWrite} onChange={e => setForm({ ...form, concurrency: Number(e.target.value) })} />
            </label>
            <label className={field}>
              Calling window start (IST)
              <input type="time" className={fieldInputCls} value={form.window_start} disabled={!canWrite} onChange={e => setForm({ ...form, window_start: e.target.value })} />
            </label>
            <label className={field}>
              Calling window end (IST)
              <input type="time" className={fieldInputCls} value={form.window_end} disabled={!canWrite} onChange={e => setForm({ ...form, window_end: e.target.value })} />
            </label>
          </div>
          {windowError && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{windowError}</p>}
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              className={btnPrimary}
              disabled={!canWrite || saving || !!windowError}
              onClick={() => patch({ daily_cap: form.daily_cap, concurrency: form.concurrency, window_start: form.window_start, window_end: form.window_end }, 'Settings saved')}
            >
              Save settings
            </button>
          </div>
        </div>

        <div>
          <label className={`${field} block`}>
            Numbers that may be reached while live outreach is off (one per line, E.164)
            <textarea aria-label="Allowed numbers" rows={3} className={fieldInputCls} value={form.numbers} disabled={!canWrite} onChange={e => setForm({ ...form, numbers: e.target.value })} />
          </label>
          {numbersError && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{numbersError}</p>}
          <div className="mt-3 flex justify-end">
            <button type="button" className={btnPrimary} disabled={!canWrite || saving || !!numbersError} onClick={() => patch({ test_numbers: numbers }, 'Numbers saved')}>
              Save numbers
            </button>
          </div>
        </div>
      </div>
    </Card>
  )
}

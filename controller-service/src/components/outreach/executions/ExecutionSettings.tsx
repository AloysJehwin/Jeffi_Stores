'use client'

import { useCallback, useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, btnPrimary } from '@/components/admin/kit/core'
import { fieldInputCls } from '@/components/admin/kit/form'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import Toggle from '@/components/ui/Toggle'
import TimeSelect from '@/components/admin/TimeSelect'
import type { OutreachProgramState } from '@controller/lib/outreach/types'
import { API, isE164 } from '@controller/app/(controller)/controller/workflows/shared'

const MAX_NUMBERS = 10
const OPEN = '10:00'
const CLOSE = '20:30'
const parseNumbers = (s: string) => s.split(/[\s,;]+/).map(x => x.trim()).filter(Boolean)

/** What the old Program tab held: live outreach on/off, the calling window, daily cap, concurrency and the numbers reachable while it is off. */
export default function ExecutionSettings({ onClose }: { onClose: () => void }) {
  const ts = useTranslations('controller.workflows.executions.settings')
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
    api<{ state: OutreachProgramState }>(`${API}/program`).then(({ ok, data }) => (ok ? apply(data.state) : setError(data.error || ts('loadFailed'))))
  }, [apply, ts])

  async function patch(body: Record<string, unknown>, done: string) {
    setSaving(true)
    const { ok, data } = await api<{ state: OutreachProgramState }>(`${API}/program`, { method: 'PATCH', json: body })
    setSaving(false)
    if (!ok) return toast.error(data.error || ts('saveFailed'))
    toast.success(done)
    apply(data.state)
  }

  const close = <IconButton icon={X} label={ts('close')} onClick={onClose} />
  if (error) return <Card title={ts('title')} action={close}><p className="text-sm text-red-600 dark:text-red-400">{error}</p></Card>
  if (!state) return <div className="h-48 animate-pulse rounded-xl border border-border-default bg-surface-elevated" />

  const numbers = parseNumbers(form.numbers)
  const badNumber = numbers.find(n => !isE164(n))
  const numbersError = badNumber ? ts('notE164', { number: badNumber }) : numbers.length > MAX_NUMBERS ? ts('atMost', { max: MAX_NUMBERS }) : null
  // A start before OPEN is saved as OPEN (the server raises it too), never refused.
  const start = form.window_start < OPEN ? OPEN : form.window_start
  const windowError = form.window_end > CLOSE || start >= form.window_end ? ts('window', { open: OPEN, close: CLOSE }) : null
  const field = 'space-y-1 text-xs text-foreground-muted'

  return (
    <Card title={ts('title')} hint={ts('hint')} action={close}>
      <div className="space-y-5" data-testid="execution-settings">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-default p-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">{ts('live')}</p>
            <p className="text-xs text-foreground-muted">{state.enabled ? ts('onHelp') : ts('offHelp')}</p>
          </div>
          <Toggle label={state.enabled ? ts('on') : ts('off')} checked={state.enabled} disabled={!canWrite || saving} onChange={on => patch({ enabled: on }, on ? ts('liveOn') : ts('liveOff'))} />
        </div>

        <div>
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className={field}>
              <span className="block">{ts('dailyCap')}</span>
              <input type="number" min={0} max={5000} className={fieldInputCls} value={form.daily_cap} disabled={!canWrite} onChange={e => setForm({ ...form, daily_cap: Number(e.target.value) })} />
            </label>
            <label className={field}>
              <span className="block">{ts('concurrency')}</span>
              <input type="number" min={1} max={20} className={fieldInputCls} value={form.concurrency} disabled={!canWrite} onChange={e => setForm({ ...form, concurrency: Number(e.target.value) })} />
            </label>
            <label className={field}>
              <span className="block">{ts('windowStart')}</span>
              <TimeSelect className="w-full" value={form.window_start} disabled={!canWrite} onChange={v => setForm({ ...form, window_start: v })} ariaLabel={ts('windowStart')} />
            </label>
            <label className={field}>
              <span className="block">{ts('windowEnd')}</span>
              <TimeSelect className="w-full" value={form.window_end} disabled={!canWrite} onChange={v => setForm({ ...form, window_end: v })} ariaLabel={ts('windowEnd')} />
            </label>
          </div>
          {start !== form.window_start && <p className="mt-1 break-words text-xs text-foreground-muted">{ts('raised', { open: OPEN, chosen: form.window_start })}</p>}
          {windowError && <p className="mt-1 break-words text-xs text-red-600 dark:text-red-400">{windowError}</p>}
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              className={btnPrimary}
              disabled={!canWrite || saving || !!windowError}
              onClick={() => patch({ daily_cap: form.daily_cap, concurrency: form.concurrency, window_start: start, window_end: form.window_end }, ts('saved'))}
            >
              {ts('save')}
            </button>
          </div>
        </div>

        <div>
          <label className={`${field} block`}>
            <span className="block">{ts('numbersLabel')}</span>
            <textarea aria-label={ts('numbersAria')} rows={3} className={fieldInputCls} value={form.numbers} disabled={!canWrite} onChange={e => setForm({ ...form, numbers: e.target.value })} />
          </label>
          {numbersError && <p className="mt-1 break-words text-xs text-red-600 dark:text-red-400">{numbersError}</p>}
          <div className="mt-3 flex justify-end">
            <button type="button" className={btnPrimary} disabled={!canWrite || saving || !!numbersError} onClick={() => patch({ test_numbers: numbers }, ts('numbersSaved'))}>
              {ts('saveNumbers')}
            </button>
          </div>
        </div>
      </div>
    </Card>
  )
}

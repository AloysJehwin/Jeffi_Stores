'use client'

import { useEffect, useId, useState, type FormEvent } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Check, Plus, X } from 'lucide-react'
import DatePicker from '@/components/ui/DatePicker'
import { api, btnGhost, btnPrimary, count } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormField, FormGrid, NumberInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { MARKS_MAX, NEW_STORES_API, SETTINGS_FAULTS, STORES_MAX, type NewStoresView, type SettingsFault } from '@controller/lib/marketing/new-stores/model'
import { dayWords } from '@controller/lib/marketing/new-stores/words'

type Fault = SettingsFault | 'numbers' | 'failed'
const NUMBERS = ['least', 'planned', 'best'] as const

const whole = (s: string) => {
  const n = Number(s)
  return s.trim() && Number.isInteger(n) && n >= 1 && n <= STORES_MAX ? n : null
}
let marks = 0
const mark = (day = '', stores = '') => ({ key: ++marks, day, stores })

function start({ goal, mail }: Pick<NewStoresView, 'goal' | 'mail'>) {
  return {
    from: goal?.from ?? '', until: goal?.until ?? '', least: String(goal?.least ?? ''), planned: String(goal?.planned ?? ''), best: String(goal?.best ?? ''),
    marks: (goal?.marks ?? []).map(m => mark(m.day, String(m.stores))), on: mail.on, to: mail.to,
  }
}

/** The goal, and who gets the evening mail. The mail is switched on here and nowhere else. */
export default function SettingsDialog({ view, onClose, onSaved }: { view: Pick<NewStoresView, 'goal' | 'mail' | 'team'>; onClose: () => void; onSaved: () => void }) {
  const t = useTranslations('controller.marketing.newStores')
  const tc = useTranslations('common')
  const locale = useLocale()
  const id = useId()
  const [v, setV] = useState(() => start(view))
  const [fault, setFault] = useState<Fault | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (change: Partial<typeof v>) => {
    setV(old => ({ ...old, ...change }))
    setFault(null)
  }
  const setMark = (key: number, change: { day?: string; stores?: string }) => set({ marks: v.marks.map(m => (m.key === key ? { ...m, ...change } : m)) })
  const noGoal = !v.from && !v.until && NUMBERS.every(k => !v[k].trim()) && !v.marks.length

  // A phone shows only a part of the form: the answer has to come into view.
  useEffect(() => {
    if (fault) document.getElementById(`${id}-${fault}`)?.scrollIntoView?.({ block: 'center' })
  }, [fault, id])

  function wrong(): Fault | null {
    if (noGoal) return null
    if (!v.from || !v.until) return 'days'
    if (NUMBERS.some(k => !whole(v[k]))) return 'numbers'
    return v.marks.some(m => !m.day || !whole(m.stores)) ? 'marks' : null
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const now = wrong()
    if (now) return setFault(now)
    setBusy(true)
    const goal = noGoal ? null : {
      from: v.from, until: v.until, least: whole(v.least), planned: whole(v.planned), best: whole(v.best), marks: v.marks.map(m => ({ day: m.day, stores: whole(m.stores) })),
    }
    const { ok, data } = await api<{ code?: string }>(NEW_STORES_API, { method: 'PATCH', json: { goal, mail: { on: v.on, to: v.to } } }).catch(() => ({ ok: false, data: null }))
    setBusy(false)
    if (!ok) return setFault(SETTINGS_FAULTS.find(f => f === data?.code) ?? 'failed')
    onSaved()
    onClose()
  }

  // i18n-keys: controller.marketing.newStores.settings.errors.*
  const say = (f: Fault) => (fault === f ? t(`settings.errors.${f}`) : undefined)
  const range = (value: string) => (fault === 'numbers' && !whole(value) ? t('settings.range', { max: count(STORES_MAX) }) : undefined)
  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!busy}
      title={t('settings.title')}
      footer={
        <>
          <button type="button" className={btnGhost} disabled={busy} onClick={onClose}>{tc('actions.cancel')}</button>
          <button type="submit" form={id} className={btnPrimary} disabled={busy}>{busy ? tc('status.saving') : tc('actions.save')}</button>
        </>
      }
    >
      <form id={id} onSubmit={save} noValidate className="space-y-4">
        <div id={`${id}-days`}>
          <FormGrid>
            <FormField label={t('settings.from')}>
              <DatePicker value={v.from} onChange={from => set({ from })} disabled={busy} className="w-full" aria-label={t('settings.from')} />
            </FormField>
            <FormField label={t('settings.until')} error={say('days')}>
              <DatePicker value={v.until} onChange={until => set({ until })} min={v.from || undefined} disabled={busy} className="w-full" aria-label={t('settings.until')} />
            </FormField>
          </FormGrid>
        </div>
        <div id={`${id}-numbers`}>
          <div id={`${id}-order`} className="grid grid-cols-3 gap-3">
            {/* i18n-keys: controller.marketing.newStores.settings.least, controller.marketing.newStores.settings.planned, controller.marketing.newStores.settings.best */}
            {NUMBERS.map(k => (
              <FormField key={k} label={t(`settings.${k}`)} htmlFor={`${id}-${k}`} error={range(v[k])}>
                <NumberInput id={`${id}-${k}`} inputMode="numeric" min={1} max={STORES_MAX} value={v[k]} disabled={busy} onChange={e => set({ [k]: e.target.value })} />
              </FormField>
            ))}
          </div>
          {fault === 'order' && <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{say('order')}</p>}
        </div>
        <div id={`${id}-marks`}>
          <FormField label={t('settings.marks')} hint={t('settings.marksHint')} error={say('marks')}>
            <div className="space-y-2">
              {v.marks.map(m => (
                <div key={m.key} className="flex items-center gap-2">
                  <DatePicker value={m.day} onChange={day => setMark(m.key, { day })} min={v.from || undefined} max={v.until || undefined} disabled={busy} className="min-w-0 flex-1" aria-label={t('settings.markDay')} />
                  <div className="w-24 shrink-0">
                    <NumberInput inputMode="numeric" min={1} max={STORES_MAX} value={m.stores} placeholder={t('settings.markStores')} disabled={busy} aria-label={t('settings.markStores')} onChange={e => setMark(m.key, { stores: e.target.value })} />
                  </div>
                  <button type="button" disabled={busy} onClick={() => set({ marks: v.marks.filter(x => x.key !== m.key) })} aria-label={m.day ? t('settings.removeMark', { day: dayWords(m.day, locale) }) : t('settings.removeThis')} className={`${btnGhost} size-control shrink-0 px-0`}>
                    <X aria-hidden className="h-4 w-4" />
                  </button>
                </div>
              ))}
              <button type="button" className={btnGhost} disabled={busy || v.marks.length >= MARKS_MAX} onClick={() => set({ marks: [...v.marks, mark()] })}>
                <Plus aria-hidden className="h-4 w-4" />
                {t('settings.addMark')}
              </button>
            </div>
          </FormField>
        </div>
        {view.goal && !noGoal && <button type="button" className={btnGhost} disabled={busy} onClick={() => set({ from: '', until: '', least: '', planned: '', best: '', marks: [] })}>{t('settings.remove')}</button>}
        <FormField label={t('settings.mail')} hint={t('settings.mailHint')}>
          <SegmentedControl ariaLabel={t('settings.mail')} value={v.on ? 'on' : 'off'} disabled={busy} onChange={on => set({ on: on === 'on' })} options={[{ value: 'off', label: t('settings.mailOff') }, { value: 'on', label: t('settings.mailOn') }]} />
        </FormField>
        {v.on && (
          <div id={`${id}-nobody`}>
            <FormField label={t('settings.to')} error={say('nobody')}>
              <div role="group" aria-label={t('settings.to')}>
                {view.team.map(m => {
                  const on = v.to.includes(m.id)
                  return (
                    <button key={m.id} type="button" role="checkbox" aria-checked={on} disabled={busy} onClick={() => set({ to: on ? v.to.filter(x => x !== m.id) : [...v.to, m.id] })} className="flex min-h-control w-full items-center gap-2.5 rounded-lg px-2 text-start text-sm text-foreground hover:bg-surface-secondary">
                      <span aria-hidden className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${on ? 'border-primary-600 bg-primary-600 text-white' : 'border-border-default'}`}>{on && <Check className="h-3 w-3" />}</span>
                      <span className="min-w-0 break-words">{m.name}</span>
                    </button>
                  )
                })}
                {!view.team.length && <p className="text-sm text-foreground-muted">{t('settings.nobody')}</p>}
              </div>
            </FormField>
          </div>
        )}
        {fault === 'failed' && <p id={`${id}-failed`} role="alert" className="text-sm text-red-600 dark:text-red-400">{say('failed')}</p>}
      </form>
    </Dialog>
  )
}

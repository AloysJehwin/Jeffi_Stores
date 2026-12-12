'use client'

import { useEffect, useRef, useState } from 'react'
import { Bot, Timer, X } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import { useActionToast } from '@/components/admin/kit/toast'
import DateTimePicker from '@/components/ui/DateTimePicker'
import type { SupportSession } from '@/lib/support/types'
import { chatPath, wa } from './api'

const PRESETS = [10, 30, 60]

/** "12:05" / "1:02:05" until `iso`, or null once it has passed. */
export function countdown(iso: string, now = Date.now()): string | null {
  const s = Math.floor((new Date(iso).getTime() - now) / 1000)
  if (!(s > 0)) return null
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

const untilLabel = (iso: string, locale: string) => formatDate(iso, locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })

interface Props {
  chat: SupportSession
  canWrite: boolean
  /** The store and chat AI switches are both on. */
  aiOn: boolean
  onChange: (chat: SupportSession) => void
  /** Which edge of the button the dialog lines up with. */
  align?: 'left' | 'right'
}

/** "AI replies if nobody answers in N min": a chip that counts down while an answer is pending, with an inline menu to set or cancel it. */
export default function TimerMenu({ chat, canWrite, aiOn, onChange, align = 'right' }: Props) {
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const toast = useActionToast()
  const timer = chat.aiTimer
  const [open, setOpen] = useState(false)
  const [minutes, setMinutes] = useState(30)
  const [until, setUntil] = useState('')
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!timer?.dueAt) return
    const i = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(i)
  }, [timer?.dueAt])
  useEffect(() => {
    if (!open) return
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && !(e.target as Element).closest?.('[data-datepicker-popup]') && setOpen(false)
    document.addEventListener('mousedown', off)
    return () => document.removeEventListener('mousedown', off)
  }, [open])

  const put = async (body: { minutes: number | null; until?: string | null }) => {
    setBusy(true)
    const r = await wa.api<{ chat: SupportSession }>(chatPath(chat.id, 'ai-timer'), 'PUT', body)
    setBusy(false)
    if (r.ok && r.data.chat) {
      onChange(r.data.chat)
      setOpen(false)
      setUntil('')
    } else toast.error(r.error ?? t('waThread.timer.saveFailed'))
  }

  if (timer) {
    const left = timer.dueAt ? countdown(timer.dueAt, now) : null
    const status = timer.dueAt ? (left ? t('waThread.timer.repliesIn', { left }) : t('waThread.timer.replying')) : t('waThread.timer.covering', { n: String(timer.minutes) })
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 dark:bg-violet-900/20 text-violet-700 dark:text-violet-300 pl-2 pr-1 py-0.5 text-[11px] font-medium">
        <Bot className="w-3 h-3" />
        <span data-testid="timer-chip">{timer.until ? t('waThread.timer.until', { status, time: untilLabel(timer.until, locale) }) : status}</span>
        {canWrite && (
          <button type="button" disabled={busy} onClick={() => put({ minutes: null })} aria-label={t('waThread.timer.cancel')} title={t('waThread.timer.cancelTitle')} className="h-4 w-4 rounded-full flex items-center justify-center hover:bg-violet-100 dark:hover:bg-violet-900/40">
            <X className="w-3 h-3" />
          </button>
        )}
      </span>
    )
  }
  if (!canWrite) return null
  return (
    <div ref={box} className="relative max-md:static">
      <button type="button" disabled={!aiOn} onClick={() => setOpen(v => !v)} aria-expanded={open} title={aiOn ? t('waThread.timer.title') : t('waThread.timer.titleOff')} className="inline-flex items-center gap-1 rounded-full border border-border-default px-2 py-0.5 text-[11px] font-medium text-foreground-secondary hover:bg-surface-secondary disabled:opacity-50">
        <Timer className="w-3 h-3" /> {t('waThread.timer.button')}
      </button>
      {open && (
        <div role="dialog" aria-label={t('waThread.timer.dialog')} className={`absolute ${align === 'left' ? 'left-0' : 'right-0'} top-full mt-1 z-30 w-72 max-md:left-2 max-md:right-2 max-md:w-auto rounded-xl border border-border-default bg-surface-elevated shadow-xl p-3 space-y-2.5`}>
          <p className="text-xs text-foreground">{t('waThread.timer.intro')}</p>
          <div role="radiogroup" aria-label={t('waThread.timer.minutes')} className="flex gap-1.5">
            {PRESETS.map(p => (
              <button key={p} type="button" role="radio" aria-checked={minutes === p} onClick={() => setMinutes(p)} className={`flex-1 h-8 rounded-lg text-xs font-medium ${minutes === p ? 'bg-primary-500 text-white' : 'bg-surface-secondary text-foreground-secondary'}`}>
                {t('waThread.timer.min', { n: String(p) })}
              </button>
            ))}
          </div>
          <div className="block text-[11px] text-foreground-muted">
            {t('waThread.timer.untilOptional')}
            <DateTimePicker size="xs" value={until} onChange={setUntil} placeholder={t('waThread.timer.noEnd')} className="mt-0.5 block w-full" />
          </div>
          <button type="button" disabled={busy} onClick={() => put({ minutes, until: until ? new Date(until).toISOString() : null })} className="w-full h-8 rounded-lg bg-primary-500 hover:bg-primary-600 text-white text-xs font-semibold disabled:opacity-50">
            {t('waThread.timer.set')}
          </button>
        </div>
      )}
    </div>
  )
}

'use client'

import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { motion, useReducedMotion } from 'motion/react'
import { Loader2 } from 'lucide-react'
import type { ItemStatus, KybService } from '@controller/lib/kyb/requirements'
import type { KybView } from '@controller/lib/kyb/view'
import { Badge, fieldInput, fieldLabel, primaryBtn } from '../../onboard/ui'
import { kybCall } from './api'
import { ITEM_TONE } from './KybChecklist'

// The Business verification page's sections and fields (India's and a store abroad's), and the KYB view it keeps fresh.

export const errCls = 'mt-1 text-xs org-burgundy-text [overflow-wrap:anywhere]'
const lockedInput = 'w-full cursor-not-allowed rounded-xl border border-border-default bg-surface-secondary px-3.5 py-2.5 max-md:h-control text-[16px] text-foreground-secondary focus:outline-none sm:text-sm'
const POLL_MS = 3000
const MAX_POLLS = 60

const readyKey = (v: KybView) => (Object.keys(v.services) as KybService[]).map(s => `${s}:${v.services[s].ready}`).join(',')

// i18n-keys: controller.ecom.business.badge.*
export function Block({ id, order, title, item, description, children }: { id: string; order: number; title: string; item?: ItemStatus; description?: ReactNode; children: ReactNode }) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  const tone = item ? ITEM_TONE[item.state] : null
  // Only a problem to fix: what is still to do is the section itself.
  const fix = item?.problem && (item.state === 'invalid' || item.state === 'rejected')
  return (
    <motion.section id={id} data-card="" aria-labelledby={`${id}-title`} className="scroll-mt-24 rounded-2xl border border-border-default bg-surface-elevated p-5 max-md:p-4 sm:p-6"
      initial={reduce ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: order * 0.07, ease: [0.2, 0.7, 0.2, 1] }}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 id={`${id}-title`} className="text-xs font-semibold uppercase tracking-widest text-foreground-muted">
          {title}
        </h2>
        {tone && <Badge tone={tone}>{t(`business.badge.${item!.state}`)}</Badge>}
      </div>
      {description && <p className="mt-2 max-w-2xl text-sm text-foreground-secondary">{description}</p>}
      {fix && <p className="mt-2 text-sm org-burgundy-text [overflow-wrap:anywhere]">{item!.problem}</p>}
      <div className="mt-5">{children}</div>
    </motion.section>
  )
}

export function Field({ id, label, optional, hint, error, className = '', children }: { id: string; label: string; optional?: boolean; hint?: ReactNode; error?: string; className?: string; children: ReactNode }) {
  const t = useTranslations('controller.ecom')
  return (
    <div className={className}>
      <label htmlFor={id} className={fieldLabel}>
        {label}
        {optional && <span className="font-normal text-foreground-muted"> {t('business.optional')}</span>}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className={errCls}>
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1 text-xs text-foreground-muted">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

/** aria props for an input whose Field shows an error or a hint. */
export const described = (id: string, error?: string, hint?: unknown) => ({
  'aria-invalid': error ? true : undefined,
  'aria-describedby': error ? `${id}-error` : hint ? `${id}-hint` : undefined,
})

export function TextField({ id, label, value, onChange, error, hint, locked, optional, className, input }: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  error?: string
  hint?: ReactNode
  locked?: boolean
  optional?: boolean
  className?: string
  input?: InputHTMLAttributes<HTMLInputElement>
}) {
  const t = useTranslations('controller.ecom')
  const note = locked ? t('business.locked') : hint
  return (
    <Field id={id} label={label} optional={optional} hint={note} error={error} className={className}>
      <input
        id={id}
        className={locked ? lockedInput : fieldInput}
        value={value}
        readOnly={locked}
        onChange={e => onChange(e.target.value)}
        {...described(id, error, note)}
        {...input}
      />
    </Field>
  )
}

export function SaveRow({ dirty, busy, onSave, error, label }: { dirty: boolean; busy: boolean; onSave: () => void; error?: string; label?: string }) {
  const t = useTranslations('controller.ecom')
  return (
    <div className="mt-5 flex flex-wrap items-center gap-3">
      <button type="button" className={primaryBtn} disabled={!dirty || busy} onClick={onSave}>
        {busy && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
        {busy ? t('business.saving') : (label ?? t('business.save'))}
      </button>
      {dirty && !busy && <span className="text-xs text-foreground-muted">{t('business.unsaved')}</span>}
      {error && <p className="w-full text-sm org-burgundy-text [overflow-wrap:anywhere]">{error}</p>}
    </div>
  )
}


/** The KYB view, polled while a document's check runs; a service becoming ready refreshes the console. */
export function useLiveKyb(initial: KybView) {
  const router = useRouter()
  const [kyb, setKyb] = useState(initial)
  const [polls, setPolls] = useState(0)
  // Bumped by every answer a write brings, so a poll that started before it can't put older data back.
  const gen = useRef(0)
  const lastReady = useRef(readyKey(initial))

  const apply = (next: KybView) => {
    gen.current++
    setKyb(next)
    setPolls(0)
  }

  const pending = kyb.docs.some(d => d.analysisStatus === 'pending')
  useEffect(() => {
    if (!pending || polls >= MAX_POLLS) return
    const timer = setTimeout(async () => {
      const g = gen.current
      const r = await kybCall('/api/ecom/kyb')
      if (r.ok && g === gen.current) {
        gen.current++
        setKyb(r.kyb)
      }
      setPolls(n => n + 1)
    }, POLL_MS)
    return () => clearTimeout(timer)
  }, [pending, polls])

  // A service becoming ready (or not) changes the console's banner and the Services page.
  useEffect(() => {
    const k = readyKey(kyb)
    if (k === lastReady.current) return
    lastReady.current = k
    router.refresh()
  }, [kyb, router])

  return { kyb, apply, stalled: pending && polls >= MAX_POLLS }
}

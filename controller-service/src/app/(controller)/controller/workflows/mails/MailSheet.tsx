'use client'

import { useCallback, useEffect, useId, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { ExternalLink } from 'lucide-react'
import { countryName } from '@jeffi/i18n'
import { api, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormField, TextArea, TextInput } from '@/components/admin/kit/form'
import { Field, Fields } from '@/components/admin/kit/layout'
import { nextField } from '@/components/admin/kit/next-field'
import { useActionToast } from '@/components/admin/kit/toast'
import Ltr from '@/components/ui/Ltr'
import { useConfirm } from '@/contexts/ConfirmContext'
import { dateIN } from '@controller/components/admin/ecom/cells'
import { BODY_MAX, MAILS_API, OPEN_STATES, SUBJECT_MAX, TEXT_DAYS, type MailDetail, type MailRow, type MailText } from '@controller/lib/outreach/mail/model'
import { STAFF_VISIT } from '@controller/lib/store-preview/model'
import { BASE } from '../shared'
import { MailStatus, refusalOf } from './mail-text'

const linkCls = 'inline-flex min-h-11 items-center gap-1.5 text-sm text-accent-600 dark:text-accent-400'

/** The mails of one business, word for word: read, change a draft, release or stop it, and what came back. */
export default function MailSheet({ mail, canWrite, onClose, onAct, onGone }: {
  mail: MailRow | null
  canWrite: boolean
  onClose: () => void
  onAct: (action: 'release' | 'stop', m: MailRow) => void | Promise<void>
  /** Their data was deleted. */
  onGone: () => void
}) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const locale = useLocale()
  const toast = useActionToast()
  const confirm = useConfirm()
  const id = useId()
  const [d, setD] = useState<MailDetail | null>(null)
  const [failed, setFailed] = useState(false)
  const [words, setWords] = useState<{ subject: string; bodies: string[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const mailId = mail?.id

  const load = useCallback(async () => {
    if (!mailId) return
    setFailed(false)
    const { ok, data } = await api<MailDetail>(`${MAILS_API}/${mailId}`).catch(() => ({ ok: false, data: null }))
    if (ok && data) setD(data)
    else setFailed(true)
  }, [mailId])
  useEffect(() => void load(), [load])

  const writable = canWrite && d?.state === 'draft'
  const full = words && words.subject.trim() && words.bodies.every(b => b.trim())

  // i18n-keys: controller.console.outreach.mails.errors.*
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!d || !words || !full || busy) return
    setBusy(true)
    // One subject keeps them in one conversation.
    const mails = d.mails.map((m, i) => ({ step: m.step, subject: words.subject, body: words.bodies[i] }))
    const { ok, data } = await api<MailDetail & { code?: string }>(`${MAILS_API}/${d.id}`, { method: 'PATCH', json: { mails } }).catch(() => ({ ok: false, data: null }))
    setBusy(false)
    if (!ok || !data) return toast.error(t(`outreach.mails.errors.${refusalOf(data?.code) ?? 'failed'}`))
    setD(data)
    setWords(null)
  }

  // One window at a time: this one closes before the question opens.
  async function erase(m: MailRow) {
    onClose()
    if (!(await confirm({ title: t('outreach.mails.erase'), message: t('outreach.mails.eraseBody', { name: m.name }), confirmLabel: tc('actions.delete'), variant: 'danger' }))) return
    const { ok } = await api(`${MAILS_API}/${m.id}`, { method: 'DELETE' }).catch(() => ({ ok: false }))
    if (!ok) return toast.error(t('outreach.mails.errors.failed'))
    toast.success(t('outreach.mails.erased'))
    onGone()
  }

  const heading = (m: MailText) => (m.step ? t('outreach.mails.followUp', { n: String(m.step) }) : t('outreach.mails.first'))
  const time = (m: MailText) =>
    m.sentAt ? t('outreach.mails.sentOn', { date: dateIN(m.sentAt, locale) })
      : m.step ? t('outreach.mails.after', { days: m.afterDays })
        : d?.state === 'queued' ? t('outreach.mails.next') : null

  const footer = !d ? undefined : words ? (
    <>
      <button type="button" className={btnGhost} disabled={busy} onClick={() => setWords(null)}>{tc('actions.cancel')}</button>
      <button type="submit" form={id} className={btnPrimary} disabled={busy || !full}>{tc(busy ? 'status.saving' : 'actions.save')}</button>
    </>
  ) : canWrite && OPEN_STATES.includes(d.state) ? (
    <>
      <button type="button" className={btnGhost} onClick={() => onAct('stop', d)}>{t('outreach.mails.stop')}</button>
      {writable && (
        <>
          <button type="button" className={btnGhost} onClick={() => setWords({ subject: d.mails[0]?.subject ?? '', bodies: d.mails.map(m => m.body) })}>{tc('actions.edit')}</button>
          <button type="button" className={btnPrimary} onClick={() => onAct('release', d)}>{t('outreach.mails.release')}</button>
        </>
      )}
    </>
  ) : undefined

  return (
    <Dialog open={!!mail} onClose={onClose} dismissible={!words} size="lg" title={mail?.name} description={mail && <><Ltr>{mail.address}</Ltr> · {countryName(mail.country, locale)}</>} footer={footer}>
      {failed ? (
        <div className="space-y-3 py-6 text-center text-sm text-foreground-muted">
          <p>{t('outreach.mails.errors.failed')}</p>
          <button type="button" className={btnGhost} onClick={load}>{tc('actions.retry')}</button>
        </div>
      ) : !d ? (
        <div className="h-48 animate-pulse rounded-lg bg-surface-secondary" aria-busy="true" />
      ) : words ? (
        <form id={id} onSubmit={save} noValidate className="space-y-4">
          <FormField label={t('outreach.mails.subject')} htmlFor={`${id}-subject`} required>
            <TextInput id={`${id}-subject`} value={words.subject} maxLength={SUBJECT_MAX} disabled={busy} autoComplete="off" {...nextField(`${id}-0`)} onChange={e => setWords({ ...words, subject: e.target.value })} />
          </FormField>
          {d.mails.map((m, i) => (
            <FormField key={m.step} label={heading(m)} htmlFor={`${id}-${m.step}`} hint={m.step ? time(m) : undefined} required>
              <TextArea id={`${id}-${m.step}`} rows={9} value={words.bodies[i]} maxLength={BODY_MAX} disabled={busy} onChange={e => setWords({ ...words, bodies: words.bodies.map((b, n) => (n === i ? e.target.value : b)) })} />
            </FormField>
          ))}
        </form>
      ) : (
        <div className="space-y-5 max-md:space-y-4">
          <MailStatus mail={d} />
          {d.answer && (
            <section className="rounded-lg border border-border-default bg-surface-secondary p-3">
              <h3 className="text-xs text-foreground-muted">{t('outreach.mails.answer', { date: d.repliedAt ? dateIN(d.repliedAt, locale) : '-' })}</h3>
              <p dir="auto" className="mt-1 whitespace-pre-wrap text-sm text-foreground [overflow-wrap:anywhere]">{d.answer}</p>
              {d.conversationId && <Link href={`/support?c=${d.conversationId}`} className={linkCls}>{t('outreach.mails.openSupport')}</Link>}
            </section>
          )}
          {d.mails.map(m => (
            <section key={m.step}>
              <h3 className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-foreground">
                {heading(m)}
                {time(m) && <span className="text-xs font-normal text-foreground-muted">{time(m)}</span>}
              </h3>
              {m.error && <p className="text-xs text-red-600 [overflow-wrap:anywhere] dark:text-red-400">{m.error === 'unconfirmed' ? t('outreach.mails.unconfirmed') : m.error}</p>}
              {!m.step && m.subject && <p dir="auto" className="mt-1 text-sm font-medium text-foreground [overflow-wrap:anywhere]">{m.subject}</p>}
              <p dir="auto" className="mt-1 whitespace-pre-wrap text-sm text-foreground-secondary [overflow-wrap:anywhere]">{m.body || t('outreach.mails.wordsGone', { days: String(TEXT_DAYS) })}</p>
            </section>
          ))}
          <section>
            <h3 className="text-xs text-foreground-muted">{t('outreach.mails.foot')}</h3>
            <p dir="ltr" className="mt-1 whitespace-pre-wrap text-xs text-foreground-muted [overflow-wrap:anywhere]">{d.foot}</p>
          </section>
          <Fields>
            <Field label={t('outreach.mails.check')} value={d.check && t(d.check.free ? 'outreach.mails.checkFree' : d.check.role ? 'outreach.mails.checkRole' : 'outreach.mails.checkOk', { date: dateIN(d.check.checkedAt, locale) })} />
            <Field label={t('outreach.mails.foundOn')} value={d.foundOn} />
            {d.seenOn && <Field span={2} label={t('outreach.mails.seenOn')} value={d.seenOn} />}
          </Fields>
          <div className="flex flex-wrap gap-x-5">
            {d.previewUrl && <a href={`${d.previewUrl}${STAFF_VISIT}`} target="_blank" rel="noopener noreferrer" className={linkCls}>{t('outreach.mails.openPreview')}<ExternalLink aria-hidden className="h-4 w-4 shrink-0" /></a>}
            {d.runId && <Link href={`${BASE}/runs/${d.runId}`} className={linkCls}>{t('outreach.mails.run')}</Link>}
            {canWrite && <button type="button" onClick={() => erase(d)} className="flex min-h-11 items-center text-sm font-medium text-red-600 dark:text-red-400">{t('outreach.mails.erase')}</button>}
          </div>
        </div>
      )}
    </Dialog>
  )
}

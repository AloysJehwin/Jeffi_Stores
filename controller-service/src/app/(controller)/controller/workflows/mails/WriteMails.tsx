'use client'

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ExternalLink } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { api, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormField, TextArea } from '@/components/admin/kit/form'
import { MAIL_WORKFLOWS_API, mayWrite, SEEN_MIN, unwritten, WRITE_MAX, type MailWorkflow } from '@controller/lib/outreach/mail/model'
import { SHOPS_API, type ShopRow } from '@controller/lib/outreach/shops/model'
import { BASE } from '../shared'
import { siteHost } from '../shops/shop-text'
import { refusalOf, type Refusal } from './mail-text'

/** Has a workflow write the mails to listed shops. They become drafts: nothing is sent from here. */
export default function WriteMails({ shops, onClose, onStarted }: { shops: ShopRow[]; onClose: () => void; onStarted: () => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const id = useId()
  const [flows, setFlows] = useState<MailWorkflow[] | null>(null)
  const [flow, setFlow] = useState('')
  const [seen, setSeen] = useState('')
  const [busy, setBusy] = useState(false)
  const [fault, setFault] = useState<Refusal | 'failed' | 'load' | null>(null)
  const [done, setDone] = useState<{ started: number; left: number } | null>(null)
  const note = useRef<HTMLParagraphElement>(null)

  const load = useCallback(async () => {
    setFault(null)
    const { ok, data } = await api<{ workflows: MailWorkflow[] }>(MAIL_WORKFLOWS_API).catch(() => ({ ok: false, data: null }))
    if (!ok || !data) return setFault('load')
    setFlows(data.workflows)
    setFlow(old => old || data.workflows[0]?.id || '')
  }, [])
  useEffect(() => void load(), [load])
  // The answer may stand below what a phone shows of the form.
  useEffect(() => {
    if (fault) note.current?.scrollIntoView?.({ block: 'nearest' })
  }, [fault])

  const ready = shops.filter(mayWrite)
  const unseen = shops.filter(s => unwritten(s) && !mayWrite(s))
  // Its page is looked at here only when the window is about this one shop.
  const look = shops.length === 1 ? unseen[0] : undefined
  const ids = [...ready, ...(look ? [look] : [])].map(s => s.id)
  const site = look && (look.website ?? look.social)
  const full = !!flow && ids.length > 0 && ids.length <= WRITE_MAX && (!look || seen.trim().length >= SEEN_MIN)

  // i18n-keys: controller.console.outreach.mails.errors.*
  async function write(e: FormEvent) {
    e.preventDefault()
    if (!full || busy) return
    setBusy(true)
    setFault(null)
    const fail = { ok: false, data: null }
    const noted = look ? await api<{ changed: number }>(SHOPS_API, { method: 'PATCH', json: { id: look.id, seen: seen.trim() } }).catch(() => fail) : { ok: true }
    const { ok, data } = noted.ok
      ? await api<{ started: number; left: number; code?: string }>(MAIL_WORKFLOWS_API, { method: 'POST', json: { workflowId: flow, shopIds: ids } }).catch(() => fail)
      : fail
    setBusy(false)
    if (!ok || !data) return setFault(refusalOf(data?.code) ?? 'failed')
    setDone(data)
    onStarted()
  }

  if (done)
    return (
      <Dialog
        open
        onClose={onClose}
        title={t('outreach.mails.written', { count: done.started })}
        footer={
          <>
            <button type="button" className={btnGhost} onClick={onClose}>{tc('actions.close')}</button>
            <Link href={`${BASE}/mails`} className={btnPrimary}>{t('outreach.mails.openMails')}</Link>
          </>
        }
      >
        <div role="status" className="space-y-2 text-sm text-foreground">
          <p>{t('outreach.mails.writtenNote')}</p>
          {done.left > 0 && <p className="text-foreground-muted">{t('outreach.mails.leftOut', { count: done.left })}</p>}
        </div>
      </Dialog>
    )

  const none = flows?.length === 0
  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!busy}
      title={t(shops.length === 1 ? 'outreach.mails.write' : 'outreach.mails.writeMany')}
      description={shops.length === 1 ? shops[0].name : t('outreach.mails.shops', { count: ids.length })}
      footer={
        <>
          <button type="button" className={btnGhost} disabled={busy} onClick={onClose}>{tc('actions.cancel')}</button>
          {none
            ? <Link href={BASE} className={btnPrimary}>{t('outreach.mails.openWorkflows')}</Link>
            : <button type="submit" form={id} className={btnPrimary} disabled={busy || !full}>{t(busy ? 'outreach.mails.writing' : 'outreach.mails.writeDrafts')}</button>}
        </>
      }
    >
      {fault === 'load' ? (
        <div className="space-y-3 py-6 text-center text-sm text-foreground-muted">
          <p>{t('outreach.mails.errors.failed')}</p>
          <button type="button" className={btnGhost} onClick={load}>{tc('actions.retry')}</button>
        </div>
      ) : !flows ? (
        <div className="h-24 animate-pulse rounded-lg bg-surface-secondary" aria-busy="true" />
      ) : none ? (
        <p className="text-sm text-foreground">{t('outreach.mails.noWorkflow')}</p>
      ) : (
        <form id={id} onSubmit={write} noValidate className="space-y-4">
          <p className="text-sm text-foreground-secondary">{t('outreach.mails.writeNote')}</p>
          {look && (
            <>
              <p className="text-sm text-foreground">
                {t(site ? 'outreach.mails.look' : 'outreach.mails.lookFor')}{' '}
                {site && <a href={site} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 break-all text-accent-600 max-md:relative max-md:hit-44 dark:text-accent-400">{siteHost(site)}<ExternalLink aria-hidden className="h-3.5 w-3.5 shrink-0" /></a>}
              </p>
              <FormField label={t('outreach.mails.seen')} htmlFor={`${id}-seen`} hint={t('outreach.mails.seenHint', { min: String(SEEN_MIN) })} required>
                <TextArea id={`${id}-seen`} rows={3} value={seen} maxLength={500} disabled={busy} placeholder={t('outreach.mails.seenExample')} onChange={e => setSeen(e.target.value)} />
              </FormField>
            </>
          )}
          {!look && unseen.length > 0 && <p className="text-sm text-foreground">{t('outreach.mails.needLook', { count: unseen.length })}</p>}
          {ids.length > WRITE_MAX && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{t('outreach.mails.tooMany', { max: String(WRITE_MAX) })}</p>}
          {flows.length > 1 && (
            <FormField label={t('outreach.mails.workflow')} htmlFor={`${id}-flow`}>
              <AdminSelect id={`${id}-flow`} className="w-full" value={flow} disabled={busy} options={flows.map(w => ({ value: w.id, label: w.name }))} onChange={setFlow} />
            </FormField>
          )}
          {fault && <p ref={note} role="alert" className="text-sm text-red-600 dark:text-red-400">{t(`outreach.mails.errors.${fault}`)}</p>}
        </form>
      )}
    </Dialog>
  )
}

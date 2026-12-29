'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { LifeBuoy, Paperclip, X } from 'lucide-react'
import { fileSize } from '@/components/chat/format'
import MediaPreview from '@controller/components/controller/support/incidents/MediaPreview'
import { useStoreZone } from '@controller/components/ecom/StoreRegion'
import {
  FILE_ACCEPT,
  MAX_MEDIA,
  MEDIA_MAX_BYTES,
  mediaKind,
  OWNER_FILES_URL,
  type IncidentStatus,
  type OwnerIncident,
  type OwnerIncidentsResponse,
} from '@controller/lib/owner-support/incidents/types'
import { Card } from '../_components/Card'
import { EmptyState } from '../_components/EmptyState'
import { fmtDate } from '../_components/finance'
import { Badge, errorCls, fieldInput, ghostBtn, primaryBtn, secondaryBtn } from '../../onboard/ui'

const TONE: Record<IncidentStatus, 'sage' | 'peach' | 'muted'> = { new: 'peach', investigating: 'peach', fixing: 'peach', fixed: 'sage', closed: 'muted' }
const MAX = 2000
const API = '/api/ecom/support/incidents'

// i18n-keys: controller.ecom.problems.status.*
// i18n-keys: controller.ecom.problems.media.*

/** The owner's reported problems, newest first; open ones take more details and files, which reach the team and the Help chat. */
export default function ProblemsClient({ initial }: { initial: OwnerIncident[] | null }) {
  const t = useTranslations('controller.ecom')
  const tc = useTranslations('common')
  const [list, setList] = useState(initial)
  const [loading, setLoading] = useState(false)

  const reload = async () => {
    setLoading(true)
    const r = await fetch(API).catch(() => null)
    const d = r?.ok ? ((await r.json().catch(() => null)) as OwnerIncidentsResponse | null) : null
    setLoading(false)
    if (d) setList(d.incidents)
  }

  if (!list)
    return (
      <Card>
        <p role="alert" className={`text-sm ${errorCls}`}>
          {t('problems.loadError')}
        </p>
        <button type="button" onClick={() => void reload()} disabled={loading} className={`${secondaryBtn} mt-3`}>
          {tc('actions.retry')}
        </button>
      </Card>
    )
  if (!list.length)
    return (
      <EmptyState icon={LifeBuoy} title={t('problems.emptyTitle')}>
        {t('problems.emptyBody')}
      </EmptyState>
    )
  return (
    <ul className="space-y-4">
      {list.map(i => (
        <li key={i.id}>
          <Problem incident={i} onChanged={setList} />
        </li>
      ))}
    </ul>
  )
}

const fileUrl = (incidentId: string, eventId: string) => `${OWNER_FILES_URL}?incident=${encodeURIComponent(incidentId)}&event=${encodeURIComponent(eventId)}`

function Problem({ incident: i, onChanged }: { incident: OwnerIncident; onChanged: (list: OwnerIncident[]) => void }) {
  const t = useTranslations('controller.ecom')
  const tc = useTranslations('common')
  const locale = useLocale()
  const zone = useStoreZone()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const when = (s: string) => fmtDate(s, locale, zone)
  const kindText = (mime: string) => t(`problems.media.${mediaKind(mime) ?? 'document'}`)

  /** Stages the picked files that fit; the first one that does not says why. */
  const pick = (picked: File[]) => {
    const next = [...files]
    let problem: string | null = null
    for (const f of picked) {
      const kind = mediaKind(f.type)
      if (!kind) problem ??= t('problems.fileUnsupported', { name: f.name })
      else if (f.size > MEDIA_MAX_BYTES[kind]) problem ??= t('problems.fileTooLarge', { name: f.name })
      else if (next.length >= MAX_MEDIA) problem ??= t('problems.tooManyFiles', { count: MAX_MEDIA })
      else next.push(f)
    }
    setFiles(next)
    setError(problem)
  }

  const failed = async (r: Response | null, fallback: string) => {
    const e = r ? ((await r.json().catch(() => null)) as { error?: string } | null) : null
    setError(e?.error ?? fallback)
    setSending(false)
  }

  // Files go one per request, in the order picked, then the words. What went through leaves the list, so trying
  // again sends only the rest.
  const send = async () => {
    setSending(true)
    setError(null)
    let latest: OwnerIncident[] | null = null
    const left = [...files]
    while (left.length) {
      const form = new FormData()
      form.append('file', left[0])
      const r = await fetch(`${OWNER_FILES_URL}?incident=${encodeURIComponent(i.id)}`, { method: 'POST', body: form }).catch(() => null)
      const d = r?.ok ? ((await r.json().catch(() => null)) as OwnerIncidentsResponse | null) : null
      if (!d) {
        setFiles(left)
        if (latest) onChanged(latest)
        return failed(r, t('problems.uploadError', { name: left[0].name }))
      }
      latest = d.incidents
      left.shift()
    }
    setFiles([])
    if (text.trim()) {
      const r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ incidentId: i.id, text: text.trim() }) }).catch(() => null)
      const d = r?.ok ? ((await r.json().catch(() => null)) as OwnerIncidentsResponse | null) : null
      if (!d) {
        if (latest) onChanged(latest)
        return failed(r, t('problems.sendError'))
      }
      latest = d.incidents
    }
    setSending(false)
    setText('')
    setOpen(false)
    setSent(true)
    if (latest) onChanged(latest)
  }

  const fieldId = `problem-add-${i.id}`
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="min-w-0 break-words text-base font-semibold text-foreground" dir="auto">
          <span className="text-foreground-muted">#{i.number}</span> {i.title}
        </h2>
        <Badge tone={TONE[i.status]}>{t(`problems.status.${i.status}`)}</Badge>
      </div>
      <p className="mt-1 text-xs text-foreground-muted">
        {t('problems.reportedOn', { date: when(i.reportedAt) })}
        {i.fixedAt && ` · ${t('problems.fixedOn', { date: when(i.fixedAt) })}`}
      </p>
      <p className="mt-3 text-sm text-foreground-secondary">{t(`problems.meaning.${i.status}`)}</p>
      {i.excerpt && (
        <figure className="mt-4">
          <figcaption className="mb-1 text-xs font-medium text-foreground-muted">{t('problems.youWrote')}</figcaption>
          <blockquote dir="auto" className="whitespace-pre-wrap break-words rounded-xl bg-surface-secondary px-4 py-3 text-sm text-foreground">
            {i.excerpt}
          </blockquote>
        </figure>
      )}
      {i.additions.length > 0 && (
        <ul className="mt-3 space-y-2" aria-label={t('problems.additions')}>
          {i.additions.map(a => (
            <li key={a.id} className="space-y-1.5 rounded-xl border border-border-default px-4 py-3 text-sm">
              <p className="text-xs text-foreground-muted">{t('problems.addedOn', { date: when(a.at) })}</p>
              {a.file && <MediaPreview url={fileUrl(i.id, a.id)} name={a.file.name} mime={a.file.mime} size={a.file.size} label={kindText(a.file.mime)} openLabel={t('problems.openFile', { name: a.file.name })} />}
              {a.body && (
                <p dir="auto" className="whitespace-pre-wrap break-words text-foreground">
                  {a.body}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {sent && (
        <p role="status" className="mt-3 text-sm text-foreground-secondary">
          {t('problems.sent')}
        </p>
      )}
      {i.status !== 'closed' &&
        (open ? (
          <div className="mt-4">
            <label htmlFor={fieldId} className="mb-1.5 block text-sm font-medium text-foreground-secondary">
              {t('problems.addLabel')}
            </label>
            <textarea id={fieldId} dir="auto" rows={3} maxLength={MAX} value={text} onChange={e => setText(e.target.value)} placeholder={t('problems.addPlaceholder')} className={fieldInput} />
            {files.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-2" aria-label={t('problems.filesToSend')}>
                {files.map((f, n) => (
                  <li key={`${n}-${f.name}`} className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-border-default bg-surface-secondary py-0.5 pe-0.5 ps-3 text-xs text-foreground">
                    <span className="truncate" dir="auto">
                      {f.name}
                    </span>
                    <span className="shrink-0 text-foreground-muted">{fileSize(f.size)}</span>
                    <button
                      type="button"
                      onClick={() => setFiles(files.filter((_, k) => k !== n))}
                      disabled={sending}
                      aria-label={t('problems.removeFile', { name: f.name })}
                      className="ecom-focus ecom-hover inline-flex h-7 max-md:h-control w-7 max-md:w-control shrink-0 items-center justify-center rounded-full text-foreground-muted hover:text-foreground disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {error && (
              <p role="alert" className={`mt-1.5 text-xs ${errorCls}`}>
                {error}
              </p>
            )}
            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
              <label className={`${ghostBtn} me-auto cursor-pointer focus-within:ring-2 focus-within:ring-accent-400 ${sending ? 'pointer-events-none opacity-50' : ''}`}>
                <Paperclip className="h-4 w-4" aria-hidden />
                {t('problems.attach')}
                <input
                  type="file"
                  multiple
                  accept={FILE_ACCEPT}
                  className="sr-only"
                  disabled={sending}
                  onChange={e => {
                    const picked = Array.from(e.target.files ?? [])
                    e.target.value = ''
                    pick(picked)
                  }}
                />
              </label>
              <button type="button" onClick={() => (setOpen(false), setError(null), setFiles([]))} disabled={sending} className={ghostBtn}>
                {tc('actions.cancel')}
              </button>
              <button type="button" onClick={() => void send()} disabled={sending || (!text.trim() && !files.length)} className={primaryBtn}>
                {sending ? t('problems.sending') : t('problems.send')}
              </button>
            </div>
            <p className="mt-2 text-xs text-foreground-muted">{t('problems.attachHint')}</p>
          </div>
        ) : (
          <button type="button" onClick={() => (setOpen(true), setSent(false))} className={`${secondaryBtn} mt-4`}>
            {t('problems.add')}
          </button>
        ))}
    </Card>
  )
}

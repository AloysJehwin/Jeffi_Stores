'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import { motion, useReducedMotion } from 'motion/react'
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, MinusCircle, RotateCcw, Trash2, Upload, XCircle } from 'lucide-react'
import DatePicker from '@/components/ui/DatePicker'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useToast } from '@/contexts/ToastContext'
import type { CheckStatus } from '@controller/lib/kyb/extract'
import { KYB_DOCS, docNumberProblem, formatDocNumber } from '@controller/lib/kyb/requirements'
import type { KybDocView, KybView } from '@controller/lib/kyb/view'
import { useStoreZone } from '@controller/components/ecom/StoreRegion'
import { Badge, fieldInput, fieldLabel, ghostBtn, primaryBtn, secondaryBtn } from '../../onboard/ui'
import { kybCall } from './api'
import Ltr from '@/components/ui/Ltr'

// One KYB document: the file on record and what its automatic check found, with upload, view, explain and remove.

const MAX_BYTES = 5 * 1024 * 1024
const TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp'
const errCls = 'mt-1 text-xs org-burgundy-text [overflow-wrap:anywhere]'
const noteBox = 'mt-3 rounded-xl px-3.5 py-2.5 text-sm [overflow-wrap:anywhere]'

type Tone = 'sage' | 'peach' | 'red' | 'muted'

const CHECK: Record<CheckStatus, { Icon: typeof CheckCircle2; cls: string }> = {
  pass: { Icon: CheckCircle2, cls: 'org-sage-text' },
  warn: { Icon: AlertTriangle, cls: 'org-brown' },
  fail: { Icon: XCircle, cls: 'org-burgundy-text' },
  missing: { Icon: MinusCircle, cls: 'text-foreground-muted' },
}

const DAY: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }

/** `id` names the label: `business.docCard.pill.<id>`. */
export function docPill(d: KybDocView): { id: string; tone: Tone; busy?: boolean } {
  if (d.status === 'approved') return { id: 'approved', tone: 'sage' }
  if (d.status === 'rejected') return { id: 'rejected', tone: 'red' }
  if (d.status === 'expired') return { id: 'expired', tone: 'red' }
  if (d.analysisStatus === 'pending') return { id: 'checking', tone: 'muted', busy: true }
  if (d.analysisStatus === 'failed') return { id: 'failed', tone: 'peach' }
  const v = d.analysis?.verdict
  if (!v) return { id: 'waiting', tone: 'peach' }
  return { id: v, tone: v === 'verified' ? 'sage' : v === 'review' ? 'peach' : 'red' }
}

// i18n-keys: controller.ecom.business.docs.*, controller.ecom.business.docCard.pill.*, controller.ecom.business.docCard.check.*, controller.ecom.business.apiError.*
export default function DocCard({
  docType,
  doc,
  blocked,
  removable = false,
  note,
  today,
  stalled = false,
  onKyb,
}: {
  docType: string
  doc?: KybDocView
  /** Why it can't be uploaded yet. */
  blocked?: string | null
  removable?: boolean
  /** Context from the section, such as a proof that doesn't suit the business type. */
  note?: string | null
  today: string
  /** Polling stopped while the check was still running. */
  stalled?: boolean
  onKyb: (kyb: KybView) => void
}) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const zone = useStoreZone()
  const confirm = useConfirm()
  const { showToast } = useToast()
  const reduce = useReducedMotion()
  const [replacing, setReplacing] = useState(false)
  const [explaining, setExplaining] = useState(false)
  const [ownerNote, setOwnerNote] = useState('')
  const [busy, setBusy] = useState<'upload' | 'note' | 'remove' | 'recheck' | null>(null)
  const [number, setNumber] = useState(doc?.number ?? '')
  const [numberLeft, setNumberLeft] = useState(false)
  const [expiresOn, setExpiresOn] = useState(doc?.expiresOn ?? '')
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})
  const spec = KYB_DOCS[docType]
  if (!spec) return null

  const id = `kyb-doc-${docType}`
  const label = t(`business.docs.${docType}.label`)
  const name = label.replace(/\s*\([^)]*\)$/, '')
  // The PAN card and GST certificate are checked against the PAN and GSTIN saved above; proofs carry their own number.
  const withNumber = docType !== 'pan_card' && docType !== 'gst_cert' && !!spec.numberLabel
  const numberLabel = withNumber ? t(`business.docs.${docType}.numberLabel`) : ''
  const numberProblem = !withNumber
    ? null
    : !number.trim()
      ? docType === 'partnership_deed'
        ? null
        : t(`business.docs.${docType}.enterNumber`)
      : number.trim().length < 3
        ? t('business.docCard.checkNumber', { label: numberLabel })
        : docNumberProblem(docType, number)
  const numberError = errors.number || (numberLeft ? numberProblem : null)
  const showForm = !doc || replacing
  const pill = doc ? docPill(doc) : null
  const verdict = doc?.analysis?.verdict
  const settled = !!doc && doc.status !== 'approved' && doc.analysisStatus !== 'pending'
  const urgent = !!doc && (doc.status === 'rejected' || doc.status === 'expired' || ((verdict === 'mismatch' || verdict === 'unreadable') && !doc.ownerNote && doc.analysisStatus !== 'pending'))
  const canExplain = !!doc && doc.status === 'pending' && doc.analysisStatus !== 'pending' && (verdict === 'mismatch' || verdict === 'unreadable') && !doc.ownerNote
  const canRecheck = !!doc && doc.status !== 'approved' && (doc.analysisStatus === 'failed' || (settled && !!doc.analysis && !doc.current) || (stalled && doc.analysisStatus === 'pending'))

  const said = (r: { error: string; fallback?: 'network' | 'generic' }) => (r.fallback ? t(`business.apiError.${r.fallback}`) : r.error)

  async function startReplace() {
    if (doc?.status === 'approved') {
      const ok = await confirm({ title: t('business.docCard.replaceTitle', { name }), message: t('business.docCard.replaceMessage'), confirmLabel: t('business.docCard.replace') })
      if (!ok) return
    }
    setNumber(doc?.number ?? '')
    setExpiresOn(doc?.expiresOn ?? '')
    setErrors({})
    setReplacing(true)
  }

  async function upload(file: File) {
    setNumberLeft(true)
    if (numberProblem) return setErrors({ number: numberProblem })
    if (file.size > MAX_BYTES) return setErrors({ file: t('business.docCard.tooBig') })
    if (!TYPES.includes(file.type)) return setErrors({ file: t('business.docCard.wrongType') })
    setBusy('upload')
    setErrors({})
    const fd = new FormData()
    fd.append('file', file)
    fd.append('docType', docType)
    if (withNumber && number.trim()) fd.append('number', number.trim())
    if (spec.expires && expiresOn) fd.append('expiresOn', expiresOn)
    const r = await kybCall('/api/ecom/kyb/documents', { method: 'POST', body: fd })
    setBusy(null)
    if (!r.ok) {
      const { number: n, expiresOn: e } = r.fields
      return setErrors({ number: n, expiresOn: e, file: n || e ? undefined : said(r) })
    }
    setReplacing(false)
    setNumberLeft(false)
    onKyb(r.kyb)
    showToast(t('business.docCard.uploadedToast', { name }), 'success')
  }

  async function sendNote() {
    if (ownerNote.trim().length < 10) return setErrors({ ownerNote: t('business.docCard.explainShort') })
    setBusy('note')
    const r = await kybCall(`/api/ecom/kyb/documents/${docType}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ownerNote: ownerNote.trim() }) })
    setBusy(null)
    if (!r.ok) return setErrors({ ownerNote: r.fields.ownerNote ?? said(r) })
    setExplaining(false)
    setOwnerNote('')
    setErrors({})
    onKyb(r.kyb)
    showToast(t('business.docCard.noteSent', { name }), 'success')
  }

  async function remove() {
    const ok = await confirm({ title: t('business.docCard.removeTitle', { name }), message: t('business.docCard.removeMessage'), confirmLabel: t('business.docCard.remove'), variant: 'danger' })
    if (!ok) return
    setBusy('remove')
    const r = await kybCall(`/api/ecom/kyb/documents/${docType}`, { method: 'DELETE' })
    setBusy(null)
    if (!r.ok) return showToast(said(r), 'error')
    onKyb(r.kyb)
    showToast(t('business.docCard.removedToast', { name }), 'success')
  }

  async function recheck() {
    setBusy('recheck')
    const r = await kybCall('/api/ecom/kyb/recheck', { method: 'POST' })
    setBusy(null)
    if (!r.ok) return showToast(said(r), 'error')
    onKyb(r.kyb)
  }

  return (
    // Only a file on record lifts: a transform would move the date picker of a card being filled in.
    <motion.div id={id} data-card="" className={`rounded-xl border border-border-default bg-surface p-4 ${showForm || explaining ? '' : 'ecom-lift'}`}
      initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5 }}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{label}</h3>
          {doc ? (
            <p className="mt-0.5 text-xs text-foreground-muted [overflow-wrap:anywhere]">
              {doc.fileName || t('business.docCard.fileOnRecord')} · {t('business.docCard.uploadedOn', { date: formatDate(doc.uploadedAt, locale, DAY, zone) })}
              {withNumber && doc.number && (
                <>
                  {' · '}
                  {numberLabel.split(',')[0]} <span className="font-mono text-foreground-secondary"><Ltr>{doc.number}</Ltr></span>
                </>
              )}
              {doc.expiresOn && <> · {t('business.docCard.validUntilDate', { date: formatDate(`${doc.expiresOn}T00:00:00Z`, locale, DAY, 'UTC') })}</>}
            </p>
          ) : (
            <p className="mt-0.5 text-xs text-foreground-muted">{t(`business.docs.${docType}.hint`)}</p>
          )}
        </div>
        <div aria-live="polite" className="flex flex-wrap items-center gap-1.5">
          {pill && (
            <Badge tone={pill.tone}>
              {pill.busy && <Loader2 aria-hidden className="me-1 h-3 w-3 animate-spin" />}
              {t(`business.docCard.pill.${pill.id}`)}
            </Badge>
          )}
          {doc?.ownerNote && doc.status === 'pending' && <Badge tone="muted">{t('business.docCard.sentForReview')}</Badge>}
        </div>
      </div>

      {note && <p className="mt-2 text-sm org-burgundy-text">{note}</p>}

      {settled && doc?.analysis && doc.analysis.checks.length > 0 && (
        <ul className="mt-3 space-y-1.5" aria-label={t('business.docCard.checksAria')}>
          {doc.analysis.checks.map((c, i) => {
            const status = CHECK[c.status] ? c.status : 'missing'
            const k = CHECK[status]
            return (
              <li key={`${c.field}-${i}`} className="flex items-start gap-2 text-sm">
                <k.Icon aria-hidden className={`mt-0.5 h-4 w-4 shrink-0 ${k.cls}`} />
                <span className="min-w-0 text-foreground-secondary [overflow-wrap:anywhere]">
                  <span className="sr-only">{t(`business.docCard.check.${status}`)}: </span>
                  {c.message}
                </span>
              </li>
            )
          })}
        </ul>
      )}
      {settled && doc?.analysis && !doc.current && <p className="mt-2 text-xs text-foreground-muted">{t('business.docCard.detailsChanged')}</p>}
      {stalled && doc?.analysisStatus === 'pending' && <p className="mt-2 text-xs text-foreground-muted">{t('business.docCard.slow')}</p>}

      {doc?.status === 'rejected' && (
        <div className={`${noteBox} org-rose org-burgundy-text`}>
          <span className="font-semibold">{t('business.docCard.whyRejected')} </span>
          {doc.reviewNote || t('business.docCard.uploadClear')}
        </div>
      )}
      {doc && doc.status !== 'rejected' && doc.reviewNote && (
        <div className={`${noteBox} bg-surface-secondary text-foreground-secondary`}>
          <span className="font-semibold">{t('business.reviewNote')} </span>
          {doc.reviewNote}
        </div>
      )}
      {doc?.ownerNote && (
        <div className={`${noteBox} bg-surface-secondary text-foreground-secondary`}>
          <span className="font-semibold">{t('business.docCard.yourNote')} </span>
          {doc.ownerNote}
        </div>
      )}

      {explaining && (
        <div className="mt-4 space-y-2">
          <label htmlFor={`${id}-note`} className={fieldLabel}>
            {t('business.docCard.whyRight')}
          </label>
          <textarea
            id={`${id}-note`}
            rows={3}
            maxLength={1000}
            className={fieldInput}
            value={ownerNote}
            placeholder={t('business.docCard.notePlaceholder')}
            aria-invalid={!!errors.ownerNote || undefined}
            aria-describedby={errors.ownerNote ? `${id}-note-error` : `${id}-note-hint`}
            onChange={e => {
              setOwnerNote(e.target.value)
              setErrors(v => ({ ...v, ownerNote: undefined }))
            }}
          />
          {errors.ownerNote ? (
            <p id={`${id}-note-error`} className={errCls}>
              {errors.ownerNote}
            </p>
          ) : (
            <p id={`${id}-note-hint`} className="text-xs text-foreground-muted">
              {t('business.docCard.noteHint')}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primaryBtn} disabled={busy === 'note'} onClick={sendNote}>
              {busy === 'note' && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
              {busy === 'note' ? t('business.docCard.sending') : t('business.docCard.sendForReview')}
            </button>
            <button
              type="button"
              className={ghostBtn}
              disabled={busy === 'note'}
              onClick={() => {
                setExplaining(false)
                setErrors({})
              }}
            >
              {t('business.docCard.cancel')}
            </button>
          </div>
        </div>
      )}

      {showForm &&
        (blocked ? (
          <p className="mt-3 rounded-xl bg-surface-secondary px-3.5 py-2.5 text-sm text-foreground-secondary [overflow-wrap:anywhere]">{blocked}</p>
        ) : (
          <div className="mt-4 space-y-3">
            {doc && <p className="text-xs text-foreground-muted">{t(`business.docs.${docType}.hint`)}</p>}
            {(withNumber || spec.expires) && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {withNumber && (
                  <div>
                    <label htmlFor={`${id}-number`} className={fieldLabel}>
                      {numberLabel}
                    </label>
                    <input
                      id={`${id}-number`}
                      className={fieldInput}
                      value={number}
                      maxLength={64}
                      autoCapitalize="characters"
                      autoComplete="off"
                      spellCheck={false}
                      aria-invalid={!!numberError || undefined}
                      aria-describedby={numberError ? `${id}-number-error` : undefined}
                      onChange={e => {
                        setNumber(e.target.value.toUpperCase())
                        setErrors(v => ({ ...v, number: undefined }))
                      }}
                      onBlur={e => {
                        setNumberLeft(true)
                        if (e.target.value.trim()) setNumber(formatDocNumber(docType, e.target.value))
                      }}
                    />
                    {numberError && (
                      <p id={`${id}-number-error`} className={errCls}>
                        {numberError}
                      </p>
                    )}
                  </div>
                )}
                {spec.expires && (
                  <div>
                    <span className={fieldLabel}>
                      {t('business.docCard.validUntil')} <span className="font-normal text-foreground-muted">{t('business.docCard.ifExpiry')}</span>
                    </span>
                    <DatePicker
                      aria-label={t('business.docCard.validUntil')}
                      className="w-full"
                      triggerClassName={fieldInput}
                      placeholder={t('business.docCard.pickDate')}
                      min={today}
                      value={expiresOn}
                      clearable
                      onChange={v => {
                        setExpiresOn(v)
                        setErrors(e => ({ ...e, expiresOn: undefined }))
                      }}
                    />
                    {errors.expiresOn && <p className={errCls}>{errors.expiresOn}</p>}
                  </div>
                )}
              </div>
            )}
            <div>
              <label
                className={`ecom-field flex min-h-11 max-md:min-h-control items-center justify-center gap-2 rounded-xl border-dashed bg-surface px-3 py-2 text-sm text-foreground-secondary transition-colors ${busy === 'upload' ? 'cursor-wait' : 'cursor-pointer hover:text-foreground'}`}
              >
                {busy === 'upload' ? <Loader2 aria-hidden className="h-4 w-4 shrink-0 animate-spin" /> : <Upload aria-hidden className="h-4 w-4 shrink-0" />}
                <span className="min-w-0 text-center [overflow-wrap:anywhere]">{busy === 'upload' ? t('business.docCard.uploading') : doc ? t('business.docCard.chooseNew') : t('business.docCard.uploadThe', { name })}</span>
                <input
                  type="file"
                  className="sr-only"
                  accept={ACCEPT}
                  disabled={busy === 'upload'}
                  aria-describedby={`${id}-file-hint${errors.file ? ` ${id}-file-error` : ''}`}
                  onChange={e => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    if (f) upload(f)
                  }}
                />
              </label>
              {errors.file && (
                <p id={`${id}-file-error`} className={errCls}>
                  {errors.file}
                </p>
              )}
              <p id={`${id}-file-hint`} className="mt-1 text-xs text-foreground-muted">
                {t('business.docCard.fileHint')}
              </p>
            </div>
            {replacing && (
              <button type="button" className={ghostBtn} disabled={busy === 'upload'} onClick={() => setReplacing(false)}>
                {t('business.docCard.cancel')}
              </button>
            )}
          </div>
        ))}

      {doc && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <a href={`/api/ecom/compliance/${doc.id}`} target="_blank" rel="noopener noreferrer" className={ghostBtn}>
            {t('business.docCard.view')} <ExternalLink aria-hidden className="h-3.5 w-3.5" />
          </a>
          {!replacing && !blocked && (
            <button type="button" className={urgent ? primaryBtn : secondaryBtn} disabled={!!busy} onClick={startReplace}>
              {t('business.docCard.uploadAgain')}
            </button>
          )}
          {canExplain && !explaining && (
            <button type="button" className={secondaryBtn} disabled={!!busy} onClick={() => setExplaining(true)}>
              {t('business.docCard.explain')}
            </button>
          )}
          {canRecheck && (
            <button type="button" className={ghostBtn} disabled={!!busy} onClick={recheck}>
              {busy === 'recheck' ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <RotateCcw aria-hidden className="h-4 w-4" />}
              {t('business.docCard.checkAgain')}
            </button>
          )}
          {removable && doc.status !== 'approved' && (
            <button type="button" className={ghostBtn} disabled={!!busy} onClick={remove}>
              {busy === 'remove' ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <Trash2 aria-hidden className="h-4 w-4" />}
              {t('business.docCard.remove')}
            </button>
          )}
        </div>
      )}
    </motion.div>
  )
}

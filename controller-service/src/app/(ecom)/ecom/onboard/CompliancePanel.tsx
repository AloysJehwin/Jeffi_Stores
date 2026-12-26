'use client'

import { useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { Loader2, Upload } from 'lucide-react'
import { useTranslations } from 'next-intl'
import DatePicker from '@/components/ui/DatePicker'
import { MERCHANT_AGREEMENT, MERCHANT_AGREEMENT_INTL } from '@/lib/legals/merchant-agreement'
import { ChoiceChips } from '../_ui'
import { PopCheck } from './fx'
import { alertCls, errorCls, fieldInput, fieldLabel, fieldRow, noteCls } from './ui'
import { camel, numberLabelText, type Say } from './kyb'
import {
  CATEGORY_RULES,
  DOCS,
  RESTRICTED_ASK,
  RESTRICTED_MESSAGE,
  RESTRICTED_QUESTION,
  cleanDocNumber,
  compliancePlan,
  docProblem,
  todayIst,
  type ComplianceState,
  type ComplianceUpload,
} from '@controller/lib/catalog/compliance'

// The Store step's "Licences & certificates": what Indian law asks of stores selling the categories picked
// (lib/catalog/compliance.ts). Required documents and yes-answers each need a file, the number and, for licences that
// lapse, the expiry date; the wizard won't continue until they do, and submit checks again.

const MAX_BYTES = 5 * 1024 * 1024
const TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp'
const errCls = `text-xs break-words ${errorCls}`

// The catalogue (lib/catalog/compliance) and uploadKyc write English; these put what the owner reads in their language.
// Document names, authorities and number formats stay as the catalogue has them, as on the Licences page.
const UPLOAD_ERRORS: Record<string, string> = {
  'That file is over 5 MB.': 'tooBig',
  'Upload a PDF, JPG, PNG or WebP file.': 'badType',
  'Upload failed. Try again.': 'failed',
}

// i18n-keys: controller.ecom.onboard.upload.*
export const uploadErrorText = (message: string, t: Say) => (UPLOAD_ERRORS[message] ? t(`onboard.upload.${UPLOAD_ERRORS[message]}`) : message)

const QUESTION_KEYS: Record<string, string> = {
  'Do you import goods?': 'importGoods',
  'Do you pack or import packaged food?': 'packFood',
  'Do you label products as organic?': 'organic',
  'Do you import products?': 'importProducts',
  'Do you sell supplements, protein or nutrition products?': 'supplements',
  'Do you sell medicines?': 'medicines',
  'Do you make Ayurvedic, Siddha or Unani products?': 'ayush',
  'Do you sell medical devices (BP monitors, glucometers, thermometers…)?': 'medicalDevices',
  'Do you import or make cosmetics?': 'cosmetics',
  'Do you pack or import packaged goods?': 'packGoods',
  'Do you make Ayurvedic beauty products?': 'ayurvedicBeauty',
  'Do you sell wireless devices (Bluetooth, Wi-Fi)?': 'wireless',
  'Do you sell star-labelled appliances?': 'starAppliances',
  'Are you the maker, importer or brand owner?': 'brandOwner',
  'Do you sell pressure cookers, steel utensils or electrical appliances?': 'cookers',
  'Do you sell baby food?': 'babyFood',
  'Do you sell footwear?': 'footwear',
  'Do you resell other brands?': 'resell',
  'Do you sell two-wheeler helmets?': 'helmets',
  'Do you sell sports nutrition?': 'sportsNutrition',
  'Are any of your products under a BIS Quality Control Order?': 'bisQco',
  'Do you sell seeds?': 'seeds',
  'Do you sell fertilisers?': 'fertilisers',
  'Do you sell pesticides?': 'pesticides',
  'Do you sell veterinary medicines?': 'veterinary',
  'Do you sell tyres or other QCO-covered parts?': 'tyres',
}

// i18n-keys: controller.ecom.onboard.compliance.*
function askText(ask: string, t: Say): string {
  if (ask === RESTRICTED_ASK) return t('onboard.compliance.restrictedAsk')
  return QUESTION_KEYS[ask] ? t(`onboard.compliance.q.${QUESTION_KEYS[ask]}`) : ask
}

const NOTE_KEYS: Record<string, string> = {
  'Narcotic, psychotropic and Schedule X drugs can’t be sold online.': 'health',
  'Alcohol, tobacco and e-cigarettes, firearms, fireworks and explosives can’t be sold on Jeffi Stores.': 'restricted',
}

// i18n-keys: controller.ecom.onboard.compliance.*
const noteText = (note: string, t: Say) => (NOTE_KEYS[note] ? t(`onboard.compliance.note.${NOTE_KEYS[note]}`) : note)

/** A selling category as the owner reads it; the English label stays the value everywhere. */
// i18n-keys: controller.ecom.onboard.compliance.category.*
export const categoryLabel = (category: string, t: Say) =>
  Object.prototype.hasOwnProperty.call(CATEGORY_RULES, category) ? t(`onboard.compliance.category.${camel(CATEGORY_RULES[category][0] ?? 'other')}`) : category

/** What docProblem and complianceProblem say, in the owner's language. */
export function complianceText(text: string, t: Say): string {
  if (text === RESTRICTED_MESSAGE) return t('onboard.compliance.restrictedMessage')
  const asked = text.match(/^Answer “(.+)”$/)
  if (asked) return t('onboard.compliance.answer', { question: askText(asked[1], t) })
  for (const { name, numberLabel } of Object.values(DOCS)) {
    if (text === `Upload your ${name}.`) return t('onboard.checks.uploadDoc', { label: name })
    if (numberLabel && text === `Enter the ${numberLabel} of your ${name}.`)
      return t('onboard.compliance.enterNumberOf', { number: numberLabelText(numberLabel, t), name })
    if (text === `Enter the expiry date of your ${name}.`) return t('onboard.compliance.enterExpiry', { name })
    if (text === `Your ${name} has expired. Upload the renewed one.`) return t('onboard.checks.docExpired', { label: name })
  }
  const m = text.match(/^Check the (.+?)(?:: it is (.+))?\.$/)
  if (!m) return text
  const number = numberLabelText(m[1], t)
  return m[2] ? t('onboard.compliance.checkNumberHint', { number, hint: m[2] }) : t('onboard.checks.checkNumber', { label: number })
}

// Also the wizard's KYB documents and the console's Licences & certificates page (dashboard/licences), so all upload the same way.
export async function uploadKyc(file: File, docType?: string): Promise<string> {
  if (file.size > MAX_BYTES) throw new Error('That file is over 5 MB.')
  if (!TYPES.includes(file.type)) throw new Error('Upload a PDF, JPG, PNG or WebP file.')
  const fd = new FormData()
  fd.append('file', file)
  if (docType) fd.append('docType', docType)
  const res = await fetch('/api/ecom/onboard/kyc-upload', { method: 'POST', body: fd })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.s3Key) throw new Error(data.error || 'Upload failed. Try again.')
  return data.s3Key as string
}

export function FileField({ id, label, fileName, onFile, onRemove }: { id: string; label: string; fileName: string | null; onFile: (f: File) => Promise<void>; onRemove: () => void }) {
  const t = useTranslations('controller.ecom')
  const tc = useTranslations('common')
  const [busy, setBusy] = useState(false)
  if (fileName)
    return (
      <div className="min-w-0">
        <span className={fieldLabel}>{label}</span>
        <div className={`flex items-center gap-2 rounded-xl border border-[var(--org-sage-deep)] org-sage px-3 motion-safe:animate-fade-in ${fieldRow}`}>
          <PopCheck className="h-4 w-4 bg-[var(--org-sage-deep)] text-white" iconClassName="h-2.5 w-2.5" />
          <span className="min-w-0 flex-1 truncate text-sm org-sage-text" title={fileName}>{fileName}</span>
          <button type="button" onClick={onRemove} className="shrink-0 text-xs text-foreground-muted hover:text-foreground max-md:relative max-md:hit-44">
            {tc('actions.remove')}
          </button>
        </div>
      </div>
    )
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={fieldLabel}>
        {label}
      </label>
      <label className={`ecom-focus flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border-default bg-surface px-3 text-sm text-foreground-secondary transition-colors hover:border-accent-400 ${busy ? 'ecom-shimmer' : ''} ${fieldRow}`}>
        {busy ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <Upload className="h-4 w-4 shrink-0" />}
        <span className="min-w-0 truncate">{busy ? t('onboard.upload.uploading') : t('onboard.upload.pdfOrImage')}</span>
        <input
          id={id}
          type="file"
          className="sr-only"
          accept={ACCEPT}
          disabled={busy}
          onChange={async e => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            setBusy(true)
            await onFile(f).finally(() => setBusy(false))
          }}
        />
      </label>
    </div>
  )
}

/** A licence's expiry: from today on. Also the console's Licences & certificates page. */
export function ExpiryField({ today, value, onChange }: { today: string; value: string; onChange: (ymd: string) => void }) {
  const t = useTranslations('controller.ecom')
  return (
    <div>
      <span className={fieldLabel}>{t('onboard.field.validUntil')}</span>
      <DatePicker aria-label={t('onboard.field.validUntil')} className="w-full" triggerClassName={fieldInput} placeholder={t('onboard.upload.pickDate')} min={today} value={value} onChange={onChange} />
    </div>
  )
}

function YesNo({ ask, value, onChange }: { ask: string; value: boolean | undefined; onChange: (yes: boolean) => void }) {
  const t = useTranslations('controller.ecom')
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <p className="text-sm text-foreground">{ask}</p>
      <ChoiceChips
        ariaLabel={ask}
        size="md"
        className="shrink-0"
        value={value === undefined ? null : value ? 'yes' : 'no'}
        onChange={v => onChange(v === 'yes')}
        options={[
          { value: 'yes', label: t('onboard.compliance.yes') },
          { value: 'no', label: t('onboard.compliance.no') },
        ]}
      />
    </div>
  )
}

function DocCard({ docId, value, onPatch }: { docId: string; value: ComplianceUpload | undefined; onPatch: (patch: Partial<ComplianceUpload> | null) => void }) {
  const doc = DOCS[docId]
  const t = useTranslations('controller.ecom')
  const [err, setErr] = useState<string | null>(null)
  if (!doc) return null
  const today = todayIst()
  const started = !!(value?.s3Key || value?.number || value?.expiresOn)
  const found = started ? docProblem(doc, value, today) : null
  const problem = found && complianceText(found, t)
  return (
    <div className="space-y-3 rounded-xl border border-border-default bg-surface p-4 motion-safe:animate-fade-in-up">
      <div className="break-words">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-sm font-semibold text-foreground">{doc.name}</span>
          <span className="text-xs font-medium org-brown">{t('onboard.compliance.required')}</span>
        </div>
        <p className="mt-0.5 text-xs text-foreground-muted">
          {doc.authority} · {doc.who}
          {doc.link && (
            <>
              {' · '}
              <a href={doc.link} target="_blank" rel="noopener noreferrer" className="underline hover:text-foreground">
                {t('onboard.compliance.officialSite')}
              </a>
            </>
          )}
        </p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <FileField
          id={`doc-${docId}-file`}
          label={t('onboard.compliance.document')}
          fileName={value?.s3Key ? value.fileName || t('onboard.upload.uploaded') : null}
          onRemove={() => onPatch({ s3Key: '', fileName: '' })}
          onFile={async f => {
            setErr(null)
            try {
              const s3Key = await uploadKyc(f, docId)
              onPatch({ s3Key, fileName: f.name })
            } catch (e) {
              setErr(uploadErrorText((e as Error).message, t))
            }
          }}
        />
        {doc.numberLabel && (
          <div>
            <label htmlFor={`doc-${docId}-number`} className={fieldLabel}>
              {numberLabelText(doc.numberLabel, t)}
            </label>
            <input
              id={`doc-${docId}-number`}
              className={fieldInput}
              value={value?.number ?? ''}
              maxLength={64}
              autoCapitalize="characters"
              placeholder={doc.numberHint}
              onChange={e => onPatch({ number: e.target.value.toUpperCase() })}
              onBlur={e => onPatch({ number: cleanDocNumber(e.target.value) })}
            />
          </div>
        )}
        {doc.expires && <ExpiryField today={today} value={value?.expiresOn ?? ''} onChange={expiresOn => onPatch({ expiresOn })} />}
      </div>
      {(err || problem) && <p className={errCls}>{err ?? problem}</p>}
    </div>
  )
}

export default function CompliancePanel({
  categories,
  value,
  onChange,
  restrictedOnly = false,
}: {
  categories: string[]
  value: ComplianceState
  onChange: Dispatch<SetStateAction<ComplianceState>>
  /** A store outside India: only the restricted-goods question, the licence catalogue being India's. */
  restrictedOnly?: boolean
}) {
  const t = useTranslations('controller.ecom')
  const plan = compliancePlan(categories)
  const answers = value.answers ?? {}
  const answer = (id: string, yes: boolean) => onChange(v => ({ ...v, answers: { ...v.answers, [id]: yes } }))
  const patchDoc = (doc: string) => (patch: Partial<ComplianceUpload> | null) =>
    onChange(v => {
      const docs = { ...v.docs }
      if (patch) docs[doc] = { ...(docs[doc] ?? { s3Key: '' }), ...patch }
      else delete docs[doc]
      return { ...v, docs }
    })
  // Each document is asked for once: where it is required, or under the first yes that needs it.
  const shown = new Set<string>()
  const take = (ids: string[]) => ids.filter(d => DOCS[d] && !shown.has(d) && !!shown.add(d))
  const card = (d: string) => <DocCard key={d} docId={d} value={value.docs?.[d]} onPatch={patchDoc(d)} />

  const quiet = plan.sections.filter(s => !s.required.length && !s.questions.length && !s.notes.length).map(s => s.category)
  const agreementLink = (chunks: ReactNode) => (
    <a href={`/legal/${restrictedOnly ? MERCHANT_AGREEMENT_INTL : MERCHANT_AGREEMENT}#6-restricted-categories-licences-certificates-required`} target="_blank" rel="noopener noreferrer" className="underline">
      {chunks}
    </a>
  )

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-foreground">{t('onboard.compliance.title')}</h3>
        <p className="mt-1 text-xs text-foreground-muted">
          {restrictedOnly ? t.rich('onboard.intl.licencesIntro', { a: agreementLink }) : t.rich('onboard.compliance.intro', { a: agreementLink })}
        </p>
      </div>

      <section className="space-y-3 rounded-xl org-chrome p-4">
        <h4 className="text-xs font-semibold uppercase tracking-widest text-foreground-muted">{t('onboard.compliance.everyStore')}</h4>
        {!restrictedOnly && plan.general.map(q => (
          <div key={q.id} className="space-y-3">
            <YesNo ask={askText(q.ask, t)} value={answers[q.id]} onChange={yes => answer(q.id, yes)} />
            {answers[q.id] === true && take(q.docs).map(card)}
          </div>
        ))}
        <YesNo ask={askText(RESTRICTED_ASK, t)} value={answers[RESTRICTED_QUESTION]} onChange={yes => answer(RESTRICTED_QUESTION, yes)} />
        {answers[RESTRICTED_QUESTION] === true && (
          <div role="alert" className={`${noteCls} ${alertCls}`}>
            {t('onboard.compliance.restrictedMessage')}
          </div>
        )}
      </section>

      {!restrictedOnly && plan.sections
        .filter(s => !quiet.includes(s.category))
        .map(s => (
          <section key={s.category} className="space-y-3 border-t border-border-default pt-4">
            <h4 className="text-sm font-semibold text-foreground">{categoryLabel(s.category, t)}</h4>
            {take(s.required).map(card)}
            {s.questions.map(q => (
              <div key={q.id} className="space-y-3">
                <YesNo ask={askText(q.ask, t)} value={answers[q.id]} onChange={yes => answer(q.id, yes)} />
                {answers[q.id] === true && take(q.docs).map(card)}
              </div>
            ))}
            {s.notes.map(n => (
              <p key={n} className="text-xs text-foreground-muted">
                {noteText(n, t)}
              </p>
            ))}
          </section>
        ))}
      {!restrictedOnly && quiet.length > 0 && <p className="text-xs text-foreground-muted">{t('onboard.compliance.nothingMore', { list: quiet.map(c => categoryLabel(c, t)).join(', ') })}</p>}
    </div>
  )
}

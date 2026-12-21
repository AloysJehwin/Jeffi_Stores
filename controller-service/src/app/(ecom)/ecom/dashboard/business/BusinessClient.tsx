'use client'

import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import { motion, useReducedMotion } from 'motion/react'
import { Loader2 } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import AIEnrichButton, { ECOM_ENRICH_ENDPOINT } from '@/components/admin/AIEnrichButton'
import { useToast } from '@/contexts/ToastContext'
import { stateFromPincode } from '@/lib/shipping/india-pincode-state'
import { ENTITY_TYPES, checkGstin, checkPan, gstinParts, idChars, isEntityType } from '@controller/lib/kyb/ids'
import {
  GST_EXEMPT_REASONS,
  INDIAN_STATES,
  MESSAGING_POLICY_VERSION,
  MESSAGING_PURPOSES,
  MESSAGING_VOLUMES,
  REGISTRATION_DOCS,
  SIGNATORY_TITLE,
  canonicalState,
  registrationDocsFor,
  websiteProblem,
  type ItemStatus,
  type KybService,
} from '@controller/lib/kyb/requirements'
import type { KybView } from '@controller/lib/kyb/view'
import { ChoiceCards, ChoiceChips } from '../../_ui'
import { PhoneInput, isValidPhone } from '../../_ui/phone'
import { Badge, fieldInput, fieldLabel, noteCls, primaryBtn } from '../../onboard/ui'
import { putKyb, kybCall } from './api'
import DocCard from './DocCard'
import { ITEM_TONE, VerificationChecklist } from './KybChecklist'
import BusinessStats from './BusinessStats'

// The console's Business verification: one checklist of what each service needs, then every section of the KYB
// answers with its documents and their automatic checks. Checks still running are polled until they finish.

type Profile = KybView['profile']
type Section = 'details' | 'pan' | 'gst' | 'website' | 'messaging'

const errCls = 'mt-1 text-xs org-burgundy-text [overflow-wrap:anywhere]'
const lockedInput = 'w-full cursor-not-allowed rounded-xl border border-border-default bg-surface-secondary px-3.5 py-2.5 text-[16px] text-foreground-secondary focus:outline-none sm:text-sm'
const POLL_MS = 3000
const MAX_POLLS = 60

const stateOption = (v: string) => canonicalState(v) || v.trim()

const POLICY = ['consent', 'offers', 'honest', 'pause'] as const

type DetailKey = 'legalName' | 'tradeName' | 'entityType' | 'addressLine' | 'city' | 'state' | 'pincode' | 'authorizedName' | 'authorizedDesignation' | 'mobile'
type Details = Record<DetailKey, string>
const DETAIL_KEYS: DetailKey[] = ['legalName', 'tradeName', 'entityType', 'addressLine', 'city', 'state', 'pincode', 'authorizedName', 'authorizedDesignation', 'mobile']
// A failed rule's message is `business.errors.<field>`.
const DETAIL_RULES: Partial<Record<DetailKey, (v: string) => boolean>> = {
  legalName: v => v.trim().length >= 2,
  entityType: v => isEntityType(v),
  addressLine: v => v.trim().length >= 3,
  city: v => v.trim().length >= 2,
  state: v => v.trim().length >= 2,
  pincode: v => /^[1-9][0-9]{5}$/.test(v.trim()),
  authorizedName: v => v.trim().length >= 2,
  mobile: v => !v || isValidPhone(v),
}

const str = (v: string | null | undefined) => v ?? ''
const detailsFrom = (p: Profile): Details => ({
  legalName: str(p.legalName),
  tradeName: str(p.tradeName),
  entityType: isEntityType(p.entityType) ? p.entityType : '',
  addressLine: str(p.addressLine),
  city: str(p.city),
  state: stateOption(str(p.state)),
  pincode: str(p.pincode),
  authorizedName: str(p.authorizedName),
  authorizedDesignation: str(p.authorizedDesignation),
  mobile: str(p.mobile),
})

type Gst = { registered: boolean | null; gstin: string; reason: string; note: string }
const gstFrom = (p: Profile): Gst => ({ registered: p.gstRegistered, gstin: str(p.gstin), reason: str(p.gstExemptReason), note: str(p.gstExemptNote) })

type Usage = { purposes: string[]; volume: string; optIn: string; sample: string; accept: boolean }
const usageFrom = (p: Profile): Usage => {
  const m = p.messagingUse ?? {}
  return { purposes: m.purposes ?? [], volume: m.volume ?? '', optIn: m.optIn ?? '', sample: m.sample ?? '', accept: m.policyVersion === MESSAGING_POLICY_VERSION && !!m.acceptedAt }
}
const usageKey = (u: Usage) => JSON.stringify([[...u.purposes].sort(), u.volume, u.optIn.trim(), u.sample.trim(), u.accept])
const readyKey = (v: KybView) => (Object.keys(v.services) as KybService[]).map(s => `${s}:${v.services[s].ready}`).join(',')

// i18n-keys: controller.ecom.business.badge.*
function Block({ id, order, title, item, description, children }: { id: string; order: number; title: string; item?: ItemStatus; description?: ReactNode; children: ReactNode }) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  const tone = item ? ITEM_TONE[item.state] : null
  // Only a problem to fix: what is still to do is the section itself.
  const fix = item?.problem && (item.state === 'invalid' || item.state === 'rejected')
  return (
    <motion.section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-24 rounded-2xl border border-border-default bg-surface-elevated p-5 sm:p-6"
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

function Field({ id, label, optional, hint, error, className = '', children }: { id: string; label: string; optional?: boolean; hint?: ReactNode; error?: string; className?: string; children: ReactNode }) {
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
const described = (id: string, error?: string, hint?: unknown) => ({
  'aria-invalid': error ? true : undefined,
  'aria-describedby': error ? `${id}-error` : hint ? `${id}-hint` : undefined,
})

function TextField({ id, label, value, onChange, error, hint, locked, optional, className, input }: {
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

function SaveRow({ dirty, busy, onSave, error, label }: { dirty: boolean; busy: boolean; onSave: () => void; error?: string; label?: string }) {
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

// i18n-keys: controller.ecom.business.errors.*, controller.ecom.business.gstExempt.*, controller.ecom.business.entity.*, controller.ecom.business.purposes.*, controller.ecom.business.volumes.*
// i18n-keys: controller.ecom.business.docs.*, controller.ecom.business.pan.issuedTo.*, controller.ecom.business.messaging.policy.*, controller.ecom.business.apiError.*, controller.ecom.business.badge.*
export default function BusinessClient({ initial, focus, slug, hasStore, today }: { initial: KybView; focus: KybService | null; slug: string; hasStore: boolean; today: string }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const router = useRouter()
  const { showToast } = useToast()
  const [kyb, setKyb] = useState(initial)
  const [details, setDetails] = useState(() => detailsFrom(initial.profile))
  const [pan, setPan] = useState(str(initial.profile.pan))
  const [panLeft, setPanLeft] = useState(false)
  const [gst, setGst] = useState(() => gstFrom(initial.profile))
  const [gstinLeft, setGstinLeft] = useState(false)
  const [regPick, setRegPick] = useState<string | null>(null)
  const [website, setWebsite] = useState(str(initial.profile.website))
  const [usage, setUsage] = useState(() => usageFrom(initial.profile))
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState<Section | null>(null)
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

  const locked = new Set(kyb.locked)
  const p = kyb.profile
  const saved = detailsFrom(p)
  const clear = (...keys: string[]) => setErrs(e => Object.fromEntries(Object.entries(e).filter(([k]) => !keys.some(x => k === x || k.startsWith(`${x}.`)))))

  async function save(section: Section, body: Record<string, unknown>, keys: string[], done: string): Promise<KybView | null> {
    setSaving(section)
    const r = await putKyb(body)
    setSaving(null)
    clear(...keys)
    if (!r.ok) {
      const mine = Object.keys(r.fields).some(k => keys.some(x => k === x || k.startsWith(`${x}.`)))
      setErrs(e => ({ ...e, ...r.fields }))
      if (!mine) showToast(r.fallback ? t(`business.apiError.${r.fallback}`) : r.error, 'error')
      return null
    }
    apply(r.kyb)
    showToast(done, 'success')
    return r.kyb
  }

  // ── Business details ──
  const changedDetails = DETAIL_KEYS.filter(k => !locked.has(k) && details[k].trim() !== saved[k].trim())
  const setDetail = (k: DetailKey, v: string) => {
    setDetails(d => ({ ...d, [k]: v }))
    clear(k)
  }
  // The usual title follows the business type until the owner types their own, as in the wizard.
  const setEntity = (v: string) => {
    setDetails(d => {
      const usual = isEntityType(d.entityType) ? SIGNATORY_TITLE[d.entityType] : ''
      const follows = isEntityType(v) && (!d.authorizedDesignation.trim() || d.authorizedDesignation === usual)
      return { ...d, entityType: v, ...(follows ? { authorizedDesignation: SIGNATORY_TITLE[v] } : {}) }
    })
    clear('entityType', 'authorizedDesignation')
  }
  async function saveDetails() {
    const bad = Object.fromEntries(changedDetails.flatMap(k => (DETAIL_RULES[k] && !DETAIL_RULES[k]!(details[k]) ? [[k, t(`business.errors.${k}`)]] : [])))
    if (Object.keys(bad).length) return setErrs(e => ({ ...e, ...bad }))
    // Every filled-in field goes, not only the changed ones: answers carried over from an older application (an
    // address read off the one-line address) are only derived until saved.
    const sent = DETAIL_KEYS.filter(k => !locked.has(k) && (details[k].trim() || changedDetails.includes(k)))
    const body = Object.fromEntries(sent.map(k => [k, details[k].trim() || null]))
    const next = await save('details', body, DETAIL_KEYS, t('business.saved.details'))
    if (next) setDetails(detailsFrom(next.profile))
  }

  // ── PAN ── (checked against the saved business type, as the server does)
  const savedEntity = isEntityType(p.entityType) ? p.entityType : null
  const draftEntity = isEntityType(details.entityType) ? details.entityType : null
  const panEntity = savedEntity ?? draftEntity
  const panValue = idChars(pan, 10)
  const panCheck = checkPan(panValue, panEntity)
  const panLocked = locked.has('pan')
  const panError = errs.pan || (!panLocked && panValue && (panLeft || panValue.length >= 10) && !panCheck.ok ? panCheck.problem : undefined)
  const panDirty = !panLocked && panValue !== str(p.pan)
  async function savePan() {
    setPanLeft(true)
    if (!panCheck.ok) return
    const next = await save('pan', { pan: panValue }, ['pan'], t('business.saved.pan'))
    if (next) setPan(str(next.profile.pan))
  }

  // ── GST ── (the GSTIN must carry the saved PAN and the saved state's code)
  const savedGst = gstFrom(p)
  const gstinValue = idChars(gst.gstin, 15)
  const expectPan = p.pan ?? (checkPan(panValue).ok ? panValue : null)
  const expectState = p.state || details.state || null
  const gstinCheck = checkGstin(gstinValue, { pan: expectPan, state: expectState })
  const gstinLocked = locked.has('gstin')
  const registeredLocked = locked.has('gstRegistered')
  const gstinError = errs.gstin || (!gstinLocked && gstinValue && (gstinLeft || gstinValue.length >= 15) && !gstinCheck.ok ? gstinCheck.problem : undefined)
  const gstDirty =
    (!registeredLocked && gst.registered !== savedGst.registered) ||
    (gst.registered === true && !gstinLocked && gstinValue !== savedGst.gstin) ||
    (gst.registered === false && (gst.reason !== savedGst.reason || gst.note.trim() !== savedGst.note.trim()))
  const setG = (patch: Partial<Gst>, ...keys: string[]) => {
    setGst(g => ({ ...g, ...patch }))
    clear(...keys)
  }
  async function saveGst() {
    if (gst.registered === null) return setErrs(e => ({ ...e, gstRegistered: t('business.errors.gstRegistered') }))
    const body: Record<string, unknown> = {}
    if (!registeredLocked) body.gstRegistered = gst.registered
    if (gst.registered) {
      if (!gstinLocked) {
        setGstinLeft(true)
        if (!gstinValue) return setErrs(e => ({ ...e, gstin: t('business.errors.gstin') }))
        if (!gstinCheck.ok) return
        body.gstin = gstinValue
      }
    } else {
      if (!gst.reason) return setErrs(e => ({ ...e, gstExemptReason: t('business.errors.gstExemptReason') }))
      body.gstExemptReason = gst.reason
      body.gstExemptNote = gst.note.trim() || null
    }
    const next = await save('gst', body, ['gstRegistered', 'gstin', 'gstExemptReason', 'gstExemptNote'], t('business.saved.gst'))
    if (next) setGst(gstFrom(next.profile))
  }

  // ── Website and messaging ──
  const suggested = hasStore ? `https://${slug}.jeffistores.in` : null
  const websiteDirty = website.trim() !== str(p.website)
  async function saveWebsite() {
    const w = website.trim()
    const problem = websiteProblem(w)
    if (problem) return setErrs(e => ({ ...e, website: t(w ? 'business.website.invalid' : 'business.website.missing') }))
    const next = await save('website', { website: w }, ['website'], t('business.saved.website'))
    if (next) setWebsite(str(next.profile.website))
  }
  const savedUsage = usageFrom(p)
  const usageDirty = usageKey(usage) !== usageKey(savedUsage)
  const setU = <K extends keyof Usage>(k: K, v: Usage[K]) => {
    setUsage(u => ({ ...u, [k]: v }))
    clear(`messagingUse.${k}`, 'messagingUse')
  }
  async function saveUsage() {
    const bad: Record<string, string> = {}
    if (!usage.purposes.length) bad['messagingUse.purposes'] = t('business.errors.purposes')
    if (!usage.volume) bad['messagingUse.volume'] = t('business.errors.volume')
    if (usage.optIn.trim().length < 15) bad['messagingUse.optIn'] = t('business.errors.optIn')
    if (usage.sample.trim().length < 10) bad['messagingUse.sample'] = t('business.errors.sample')
    if (!usage.accept) bad['messagingUse.accept'] = t('business.errors.accept')
    if (Object.keys(bad).length) return setErrs(e => ({ ...e, ...bad }))
    const next = await save('messaging', { messagingUse: { ...usage, optIn: usage.optIn.trim(), sample: usage.sample.trim() } }, ['messagingUse'], t('business.saved.messaging'))
    if (next) setUsage(usageFrom(next.profile))
  }

  // ── Documents ──
  const docOf = (type: string) => kyb.docs.find(d => d.docType === type)
  const stalled = pending && polls >= MAX_POLLS
  const nameBlock = !p.legalName ? t('business.nameBlock') : null
  const docProps = { today, stalled, onKyb: apply }
  const regOptions = registrationDocsFor(savedEntity)
  const regDocs = kyb.docs.filter(d => REGISTRATION_DOCS.includes(d.docType))
  const regUsed = regOptions.some(o => regDocs.some(d => d.docType === o))
  const regChoice = regPick && regOptions.includes(regPick) ? regPick : regOptions.length === 1 ? regOptions[0] : null
  // English reads the type mid-sentence in lower case.
  const entityName = savedEntity ? t(`business.entity.${savedEntity}`) : ''
  const entityLabel = locale === 'en' ? entityName.toLowerCase() : entityName
  const regCards = regDocs.map(d => (
    <DocCard
      key={d.docType}
      docType={d.docType}
      doc={d}
      removable
      note={savedEntity && !regOptions.includes(d.docType) ? t('business.registration.unsuited', { entity: entityLabel }) : null}
      blocked={nameBlock}
      {...docProps}
    />
  ))

  // Every API service, and the store when there is one; the one a link asked about (?for=) first.
  const ORDER: KybService[] = ['messaging', 'documents', 'store']
  const shown = ORDER.filter(s => s !== 'store' || kyb.services.store?.active).sort((a, b) => Number(b === focus) - Number(a === focus))
  const regItem = kyb.items.registration
  const regTone = regItem ? ITEM_TONE[regItem.state] : null
  const gstReasons = GST_EXEMPT_REASONS.map(r => ({ value: r.id, label: t(`business.gstExempt.${r.id}`) }))

  return (
    <div className="space-y-6">
      {kyb.reviewerNote && (
        <div className={`${noteCls} [overflow-wrap:anywhere] ${kyb.status === 'rejected' ? 'org-rose org-burgundy-text' : 'org-peach text-foreground'}`}>
          <span className="font-semibold">{t('business.reviewNote')} </span>
          <span className="whitespace-pre-line">{kyb.reviewerNote}</span>
        </div>
      )}

      <BusinessStats kyb={kyb} services={shown} />

      <VerificationChecklist kyb={kyb} services={shown} showcase={!!kyb.services.showcase?.active} />

      <Block id="kyb-profile" order={1} title={t('business.items.profile')} item={kyb.items.profile} description={t('business.details.description')}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            id="kyb-legal-name"
            label={t('business.fields.legalName')}
            value={details.legalName}
            onChange={v => setDetail('legalName', v)}
            error={errs.legalName}
            locked={locked.has('legalName')}
            hint={t('business.fields.legalNameHint')}
            input={{ maxLength: 200, autoComplete: 'organization' }}
          />
          <TextField
            id="kyb-trade-name"
            label={t('business.fields.tradeName')}
            optional
            value={details.tradeName}
            onChange={v => setDetail('tradeName', v)}
            error={errs.tradeName}
            hint={t('business.fields.tradeNameHint')}
            input={{ maxLength: 200 }}
          />
          <Field id="kyb-entity" label={t('business.fields.entityType')} error={errs.entityType} hint={locked.has('entityType') ? t('business.locked') : undefined}>
            <AdminSelect
              id="kyb-entity"
              value={details.entityType}
              disabled={locked.has('entityType')}
              placeholder={t('business.fields.entityPlaceholder')}
              options={ENTITY_TYPES.map(e => ({ value: e.id, label: t(`business.entity.${e.id}`) }))}
              onChange={setEntity}
            />
          </Field>
          <Field id="kyb-mobile" label={t('business.fields.mobile')} optional error={errs.mobile} hint={t('business.fields.mobileHint')}>
            <PhoneInput id="kyb-mobile" value={details.mobile} onChange={v => setDetail('mobile', v)} inputClassName={`${fieldInput} min-w-0 flex-1`} />
          </Field>
          <TextField
            id="kyb-address"
            className="sm:col-span-2"
            label={t('business.fields.address')}
            value={details.addressLine}
            onChange={v => setDetail('addressLine', v)}
            error={errs.addressLine}
            hint={t('business.fields.addressHint')}
            input={{ maxLength: 300, autoComplete: 'street-address' }}
          />
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <TextField id="kyb-city" label={t('business.fields.city')} value={details.city} onChange={v => setDetail('city', v)} error={errs.city} input={{ maxLength: 100, autoComplete: 'address-level2' }} />
          <Field id="kyb-state" label={t('business.fields.state')} error={errs.state}>
            <AdminSelect
              id="kyb-state"
              value={details.state}
              placeholder={t('business.fields.statePlaceholder')}
              options={[...(details.state && !INDIAN_STATES.includes(details.state) ? [details.state] : []), ...INDIAN_STATES].map(s => ({ value: s, label: s }))}
              onChange={v => setDetail('state', v)}
            />
          </Field>
          <TextField
            id="kyb-pincode"
            label={t('business.fields.pincode')}
            value={details.pincode}
            error={errs.pincode}
            input={{ inputMode: 'numeric', autoComplete: 'postal-code', maxLength: 6 }}
            onChange={v => {
              const pin = v.replace(/\D/g, '').slice(0, 6)
              setDetail('pincode', pin)
              const st = pin.length === 6 ? stateFromPincode(pin) : null
              if (st && !details.state) setDetail('state', stateOption(st))
            }}
          />
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            id="kyb-signatory"
            label={t('business.fields.signatory')}
            value={details.authorizedName}
            onChange={v => setDetail('authorizedName', v)}
            error={errs.authorizedName}
            hint={t('business.fields.signatoryHint')}
            input={{ maxLength: 120, autoComplete: 'name' }}
          />
          <TextField
            id="kyb-designation"
            label={t('business.fields.designation')}
            optional
            value={details.authorizedDesignation}
            onChange={v => setDetail('authorizedDesignation', v)}
            error={errs.authorizedDesignation}
            hint={t('business.fields.designationHint')}
            input={{ maxLength: 80 }}
          />
        </div>
        <SaveRow dirty={changedDetails.length > 0} busy={saving === 'details'} onSave={saveDetails} />
      </Block>

      <Block id="kyb-pan" order={2} title={t('business.items.pan')} item={kyb.items.pan} description={t('business.pan.description')}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            id="kyb-pan-number"
            label={t('business.items.pan')}
            value={panValue}
            locked={panLocked}
            error={panError}
            hint={
              savedEntity && draftEntity && savedEntity !== draftEntity
                ? t('business.pan.changedType')
                : panCheck.ok
                  ? t(`business.pan.issuedTo.${panValue[3]}`)
                  : t('business.pan.example')
            }
            input={{ autoCapitalize: 'characters', autoComplete: 'off', spellCheck: false, maxLength: 14, onBlur: () => setPanLeft(true) }}
            onChange={v => {
              setPan(idChars(v, 10))
              clear('pan')
            }}
          />
        </div>
        {!panLocked && <SaveRow dirty={panDirty} busy={saving === 'pan'} onSave={savePan} />}
        <div className="mt-5">
          <DocCard docType="pan_card" doc={docOf('pan_card')} blocked={nameBlock ?? (!p.pan ? t('business.pan.saveFirst') : null)} {...docProps} />
        </div>
      </Block>

      <Block
        id="kyb-gst"
        order={3}
        title={t('business.items.gst')}
        item={kyb.items.gst}
        description={t('business.gst.description')}
      >
        <div>
          <p className={fieldLabel} id="kyb-gst-q">
            {t('business.gst.question')}
          </p>
          <ChoiceChips
            ariaLabel={t('business.gst.question')}
            size="md"
            value={gst.registered === null ? null : gst.registered ? 'yes' : 'no'}
            onChange={v => setG({ registered: v === 'yes' }, 'gstRegistered', 'gstin', 'gstExemptReason')}
            options={[
              { value: 'yes', label: t('business.yes'), disabled: registeredLocked },
              { value: 'no', label: t('business.no'), disabled: registeredLocked },
            ]}
          />
          {registeredLocked && <p className="mt-1 text-xs text-foreground-muted">{t('business.locked')}</p>}
          {errs.gstRegistered && <p className={errCls}>{errs.gstRegistered}</p>}
        </div>

        {gst.registered === true && (
          <>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextField
                id="kyb-gstin"
                label="GSTIN"
                value={gstinValue}
                locked={gstinLocked}
                error={gstinError}
                hint={gstinValue && gstinCheck.ok ? t('business.gst.registeredIn', { state: gstinParts(gstinValue).state }) : t('business.gst.gstinHint')}
                input={{ autoCapitalize: 'characters', autoComplete: 'off', spellCheck: false, maxLength: 20, onBlur: () => setGstinLeft(true) }}
                onChange={v => setG({ gstin: idChars(v, 15) }, 'gstin')}
              />
            </div>
            {!(registeredLocked && gstinLocked) && <SaveRow dirty={gstDirty} busy={saving === 'gst'} onSave={saveGst} />}
            <div className="mt-5 space-y-3">
              <DocCard
                docType="gst_cert"
                doc={docOf('gst_cert')}
                blocked={nameBlock ?? (!(p.gstRegistered && p.gstin) ? t('business.gst.saveFirst') : null)}
                {...docProps}
              />
              {regCards.length > 0 && (
                <>
                  <p className="pt-2 text-sm text-foreground-secondary">{t('business.gst.noProofNeeded')}</p>
                  {regCards}
                </>
              )}
            </div>
          </>
        )}

        {gst.registered === false && (
          <>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field id="kyb-gst-reason" label={t('business.gst.whyNot')} error={errs.gstExemptReason}>
                <AdminSelect id="kyb-gst-reason" value={gst.reason} placeholder={t('business.gst.reasonPlaceholder')} options={gstReasons} onChange={v => setG({ reason: v }, 'gstExemptReason')} />
              </Field>
              <Field id="kyb-gst-note" label={t('business.gst.anythingToAdd')} optional error={errs.gstExemptNote} className="sm:col-span-2">
                <textarea
                  id="kyb-gst-note"
                  rows={2}
                  maxLength={500}
                  className={fieldInput}
                  value={gst.note}
                  onChange={e => setG({ note: e.target.value }, 'gstExemptNote')}
                  {...described('kyb-gst-note', errs.gstExemptNote)}
                />
              </Field>
            </div>
            <SaveRow dirty={gstDirty} busy={saving === 'gst'} onSave={saveGst} />

            <div id="kyb-registration" className="mt-6 scroll-mt-24 border-t border-border-default/60 pt-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">{t('business.items.registration')}</h3>
                {regTone && <Badge tone={regTone}>{t(`business.badge.${regItem!.state}`)}</Badge>}
              </div>
              <p className="mt-1 text-sm text-foreground-secondary">
                {t('business.registration.intro')}
                {!savedEntity && <> {t('business.registration.saveType')}</>}
              </p>
              {regItem?.problem && (regItem.state === 'invalid' || regItem.state === 'rejected') && <p className="mt-1 text-sm org-burgundy-text [overflow-wrap:anywhere]">{regItem.problem}</p>}
              <div className="mt-4 space-y-3">
                {regCards}
                {!regUsed && (
                  <>
                    {regOptions.length > 1 && (
                      <ChoiceCards
                        ariaLabel={t('business.items.registration')}
                        columns="grid-cols-1 sm:grid-cols-2"
                        value={regChoice}
                        onChange={setRegPick}
                        options={regOptions.map(o => ({ value: o, label: t(`business.docs.${o}.label`), description: t(`business.docs.${o}.hint`) }))}
                      />
                    )}
                    {regChoice && <DocCard key={regChoice} docType={regChoice} blocked={nameBlock} {...docProps} />}
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </Block>

      <Block id="kyb-website" order={4} title={t('business.items.website')} item={kyb.items.website} description={t('business.website.description')}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            id="kyb-website-url"
            label={t('business.website.label')}
            value={website}
            error={errs.website}
            hint={t('business.website.hint')}
            input={{ type: 'url', inputMode: 'url', autoComplete: 'url', placeholder: 'https://yourbusiness.in', maxLength: 255 }}
            onChange={v => {
              setWebsite(v)
              clear('website')
            }}
          />
        </div>
        {suggested && !website.trim() && (
          <button
            type="button"
            className="mt-2 min-h-11 max-w-full rounded-full text-left text-sm font-semibold ecom-accent-text [overflow-wrap:anywhere] hover:underline ecom-focus"
            onClick={() => {
              setWebsite(suggested)
              clear('website')
            }}
          >
            {t('business.website.useStore', { host: suggested.replace('https://', '') })}
          </button>
        )}
        <SaveRow dirty={websiteDirty} busy={saving === 'website'} onSave={saveWebsite} />
      </Block>

      <Block id="kyb-messaging" order={5} title={t('business.items.messaging_use')} item={kyb.items.messaging_use} description={t('business.messaging.description')}>
        <div className="space-y-5">
          <div>
            <p className={fieldLabel}>{t('business.messaging.whatSend')}</p>
            <ChoiceChips<string>
              multiple
              ariaLabel={t('business.messaging.whatSend')}
              size="md"
              value={usage.purposes}
              onChange={v => setU('purposes', v)}
              options={MESSAGING_PURPOSES.map(o => ({ value: o.id, label: t(`business.purposes.${o.id}`) }))}
            />
            {errs['messagingUse.purposes'] && <p className={errCls}>{errs['messagingUse.purposes']}</p>}
          </div>
          <div>
            <p className={fieldLabel}>{t('business.messaging.perMonth')}</p>
            <ChoiceChips<string>
              ariaLabel={t('business.messaging.perMonth')}
              size="md"
              value={usage.volume || null}
              onChange={v => setU('volume', v)}
              options={MESSAGING_VOLUMES.map(o => ({ value: o.id, label: t(`business.volumes.${o.id}`) }))}
            />
            {errs['messagingUse.volume'] && <p className={errCls}>{errs['messagingUse.volume']}</p>}
          </div>
          <Field id="kyb-optin" label={t('business.messaging.optInLabel')} error={errs['messagingUse.optIn']} hint={t('business.messaging.optInHint')}>
            {/* Improve only: how customers opt in is the owner's fact to state. */}
            <AIEnrichButton fieldLabel={t('business.messaging.optInLabel')} value={usage.optIn} onChange={v => setU('optIn', v)} scope="mailer:write" endpoint={ECOM_ENRICH_ENDPOINT} format="plain" literal multiline maxLength={1000} context="For the business's WhatsApp/SMS sender registration (Meta, DLT): how its customers agree to receive its messages. Keep every fact the owner gave; make it clear and specific.">
              <textarea
                id="kyb-optin"
                rows={3}
                maxLength={1000}
                className={`${fieldInput} pr-8`}
                value={usage.optIn}
                onChange={e => setU('optIn', e.target.value)}
                {...described('kyb-optin', errs['messagingUse.optIn'], true)}
              />
            </AIEnrichButton>
          </Field>
          <Field id="kyb-sample" label={t('business.messaging.sampleLabel')} error={errs['messagingUse.sample']} hint={t('business.messaging.sampleHint')}>
            <AIEnrichButton fieldLabel={t('business.messaging.sampleLabel')} value={usage.sample} onChange={v => setU('sample', v)} scope="mailer:write" endpoint={ECOM_ENRICH_ENDPOINT} format="plain" multiline write maxLength={1000} context={`A sample of a message the business will send its customers, for its WhatsApp/SMS sender registration (Meta, DLT).${usage.purposes.length ? ` Purposes: ${usage.purposes.join(', ')}.` : ''}`}>
              <textarea
                id="kyb-sample"
                rows={3}
                maxLength={1000}
                className={`${fieldInput} pr-8`}
                value={usage.sample}
                placeholder={t('business.messaging.samplePlaceholder')}
                onChange={e => setU('sample', e.target.value)}
                {...described('kyb-sample', errs['messagingUse.sample'], true)}
              />
            </AIEnrichButton>
          </Field>
          <div className="rounded-xl bg-surface-secondary p-4">
            <label className="flex items-start gap-3 text-sm text-foreground">
              <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={usage.accept} onChange={e => setU('accept', e.target.checked)} aria-describedby="kyb-policy" />
              <span>
                <span className="font-semibold">{t('business.messaging.accept')}</span>
                {savedUsage.accept && p.messagingUse?.acceptedAt && (
                  <span className="text-foreground-muted">
                    {' '}
                    {t('business.messaging.acceptedOn', { date: formatDate(p.messagingUse.acceptedAt, locale, { day: 'numeric', month: 'short', year: 'numeric' }) })}
                  </span>
                )}
              </span>
            </label>
            <ul id="kyb-policy" className="ml-7 mt-2 list-disc space-y-1 pl-4 text-xs text-foreground-secondary">
              {POLICY.map(line => (
                <li key={line}>{t(`business.messaging.policy.${line}`)}</li>
              ))}
            </ul>
            {errs['messagingUse.accept'] && <p className={`${errCls} ml-7`}>{errs['messagingUse.accept']}</p>}
          </div>
        </div>
        <SaveRow dirty={usageDirty} busy={saving === 'messaging'} onSave={saveUsage} error={errs.messagingUse} />
      </Block>
    </div>
  )
}

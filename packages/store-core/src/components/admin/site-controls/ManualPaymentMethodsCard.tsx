'use client'

import { useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, Lock, Plus, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import Toggle from '@/components/ui/Toggle'
import AdminSelect from '@/components/admin/AdminSelect'
import ImageUrlInput from '@/components/admin/ImageUrlInput'
import { FormButton, FormField, TextArea, TextInput, fieldInputCls } from '@/components/admin/kit/form'
import { SectionCard, ToggleControl } from '@/components/admin/site-controls/controls'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import {
  MANUAL_LIMITS,
  MANUAL_METHODS_KEY,
  MANUAL_PAYMENTS_SWITCH,
  MAX_MANUAL_METHODS,
  METHOD_FIELDS,
  methodNotes,
  methodProblem,
  missingFields,
  newMethodId,
  normalizeMethod,
  offeredMethodTypes,
  payeeLabelKey,
  type ManualMethod,
  type ManualMethodType,
  type PayeeField,
} from '@/lib/payments/manual-methods/catalog'
import { payeeErrors, payeeHints } from '@/lib/payments/manual-methods/payee-checks'

// Site Controls › Payments: the store's own ways to be paid (PayPal, Wise, Zelle…). Shoppers pay outside the
// store and record the payment; an admin approves it. Adding a method or changing where money goes is owner-only.

const blank = (): ManualMethod => ({
  id: newMethodId(),
  type: 'paypal',
  name: '',
  payee: {},
  link: '',
  qrUrl: '',
  instructions: '',
  requireReference: true,
  requireScreenshot: false,
  enabled: true,
})

export default function ManualPaymentMethodsCard({ initial, switchOn, hiddenTypes }: { initial: ManualMethod[]; switchOn: boolean; hiddenTypes?: readonly ManualMethodType[] }) {
  const t = useTranslations('admin.core')
  const tp = useTranslations('checkout.manualPay')
  const tpp = useTranslations('admin.core.integrations.paypal')
  const { showToast } = useToast()
  const canWrite = useCanWrite('settings:write')
  const isOwner = useCanWrite('credentials:write')
  const region = useStoreConfig().region
  const [methods, setMethods] = useState<ManualMethod[]>(initial)
  const [saved, setSaved] = useState(JSON.stringify(initial))
  const [savedIds, setSavedIds] = useState(() => new Set(initial.map(m => m.id)))
  // A saved method's type stays in its list wherever the store is.
  const [savedTypes, setSavedTypes] = useState(() => new Map(initial.map(m => [m.id, m.type])))
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const json = JSON.stringify(methods)
  const dirty = json !== saved
  const problemOf = (m: ManualMethod) => methodProblem(normalizeMethod(m) ?? m)
  const ready = methods.filter(m => m.enabled && !problemOf(m)).length

  const set = (id: string, patch: Partial<ManualMethod>) => setMethods(list => list.map(m => (m.id === id ? { ...m, ...patch } : m)))
  const setPayee = (m: ManualMethod, f: PayeeField, v: string) => set(m.id, { payee: { ...m.payee, [f]: v } })
  const move = (i: number, by: -1 | 1) =>
    setMethods(list => {
      const j = i + by
      if (j < 0 || j >= list.length) return list
      const next = [...list]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })
  const add = () => {
    const m = blank()
    setMethods(list => [...list, m])
    setOpen(m.id)
  }

  async function save() {
    const bad = methods.find(m => m.enabled && problemOf(m))
    if (bad) {
      setOpen(bad.id)
      // i18n-keys: admin.core.manualPay.errors.*
      return showToast(t(`manualPay.errors.${problemOf(bad)}`, { max: MAX_MANUAL_METHODS }), 'error')
    }
    setBusy(true)
    const res = await fetch('/api/admin/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ key: MANUAL_METHODS_KEY, value: json }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok) return showToast(data?.error || t('manualPay.saveFailed'), 'error')
    setSaved(json)
    setSavedIds(new Set(methods.map(m => m.id)))
    setSavedTypes(new Map(methods.map(m => [m.id, m.type])))
    showToast(t('manualPay.saved'), 'success')
  }

  // i18n-keys: checkout.manualPay.fields.*, checkout.manualPay.types.*
  const fieldLabel = (type: ManualMethodType, f: PayeeField) => tp(`fields.${payeeLabelKey(type, f)}`)
  const typeLabel = (type: ManualMethodType) => tp(`types.${type}`)

  return (
    <SectionCard title={t('manualPay.title')} description={t('manualPay.intro')}>
      <ToggleControl settingKey={MANUAL_PAYMENTS_SWITCH} label={t('manualPay.switch')} hint={t('manualPay.switchHint')} initial={switchOn} />
      {switchOn && ready === 0 && <p className="text-xs text-amber-700 dark:text-amber-300">{t('manualPay.noneReady')}</p>}
      {!isOwner && (
        <p className="flex items-start gap-2 text-xs text-foreground-muted">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {t('manualPay.ownerOnly')}
        </p>
      )}

      {methods.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border-default p-4 text-center text-sm text-foreground-muted">{t('manualPay.empty')}</p>
      ) : (
        <ul className="space-y-2">
          {methods.map((m, i) => {
            const title = m.name || typeLabel(m.type)
            const problem = problemOf(m)
            const expanded = open === m.id
            // Where the money goes: only an owner changes it, or adds a method.
            const locked = !isOwner && savedIds.has(m.id)
            const fid = `mpm-${m.id}`
            // A newer type's wrong value keeps it off; in a classic one a doubtful value is a hint, abroad only.
            const errors = payeeErrors(m)
            const missing = m.enabled ? missingFields(m) : []
            const hints = region && !region.isIndia ? payeeHints(m, region.country) : {}
            return (
              <li key={m.id} className="rounded-lg border border-border-default">
                <div className="flex flex-wrap items-center gap-2 p-3 max-md:gap-y-0">
                  <button
                    type="button"
                    onClick={() => setOpen(expanded ? null : m.id)}
                    aria-expanded={expanded}
                    aria-controls={fid}
                    className="flex min-h-8 min-w-0 flex-1 items-center gap-2 text-start max-md:min-h-11 max-md:basis-full"
                  >
                    <ChevronDown className={`h-4 w-4 shrink-0 text-foreground-muted transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden />
                    {/* On phones the tags go below a name that leaves them no room. */}
                    <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 md:contents">
                      <span className="min-w-0 truncate text-sm font-medium text-foreground" title={title}>{title}</span>
                      <span className="shrink-0 rounded-full bg-surface-secondary px-2 py-0.5 text-xs text-foreground-secondary max-md:shrink">{typeLabel(m.type)}</span>
                      {hiddenTypes?.includes(m.type) && (
                        <span className="shrink-0 rounded-full bg-surface-secondary px-2 py-0.5 text-xs text-foreground-muted max-md:shrink" data-testid="manual-hidden-by-paypal">{tpp('manualHidden')}</span>
                      )}
                      {problem && m.enabled && <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">{t('manualPay.incomplete')}</span>}
                    </span>
                  </button>
                  <Toggle size="sm" checked={m.enabled} onChange={v => set(m.id, { enabled: v })} disabled={!canWrite} ariaLabel={t('manualPay.enabledLabel', { name: title })} />
                  <div className="flex shrink-0 gap-1 max-md:ms-auto">
                    <button type="button" onClick={() => move(i, -1)} disabled={!canWrite || i === 0} className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-surface-secondary disabled:opacity-30 max-md:h-11 max-md:w-11" aria-label={t('manualPay.moveUp', { name: title })}>
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" onClick={() => move(i, 1)} disabled={!canWrite || i === methods.length - 1} className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-surface-secondary disabled:opacity-30 max-md:h-11 max-md:w-11" aria-label={t('manualPay.moveDown', { name: title })}>
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" onClick={() => setMethods(list => list.filter(x => x.id !== m.id))} disabled={!canWrite} className="inline-flex h-8 w-8 items-center justify-center rounded-md text-red-600 hover:bg-surface-secondary disabled:opacity-30 dark:text-red-400 max-md:h-11 max-md:w-11" aria-label={t('manualPay.remove', { name: title })}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div id={fid} className="grid grid-cols-1 gap-4 border-t border-border-default p-3 md:grid-cols-2">
                    {problem && m.enabled && (
                      <p className="text-xs text-amber-700 dark:text-amber-300 md:col-span-2">{t(`manualPay.errors.${problem}`, { max: MAX_MANUAL_METHODS })}</p>
                    )}
                    <AdminSelect
                      sm
                      label={t('manualPay.type')}
                      value={m.type}
                      onChange={v => set(m.id, { type: v as ManualMethodType })}
                      options={offeredMethodTypes(region, [savedTypes.get(m.id) ?? m.type, m.type]).map(v => ({ value: v, label: typeLabel(v) }))}
                      disabled={!canWrite || locked}
                    />
                    <FormField label={t('manualPay.name')} htmlFor={`${fid}-name`} hint={t('manualPay.nameHint')}>
                      <TextInput id={`${fid}-name`} value={m.name} maxLength={MANUAL_LIMITS.name} placeholder={typeLabel(m.type)} onChange={e => set(m.id, { name: e.target.value })} disabled={!canWrite} />
                    </FormField>
                    {region && !region.isIndia && methodNotes(m.type).map(n => (
                      // i18n-keys: admin.core.manualPay.notes.*
                      <p key={n} className="text-xs text-foreground-muted md:col-span-2">{t(`manualPay.notes.${n}`)}</p>
                    ))}
                    {METHOD_FIELDS[m.type].map(f => (
                      // i18n-keys: admin.core.manualPay.check.*
                      <FormField
                        key={f}
                        label={fieldLabel(m.type, f)}
                        htmlFor={`${fid}-${f}`}
                        span={f === 'bankAddress' ? 2 : undefined}
                        error={errors[f] ? t(`manualPay.check.${errors[f]}`) : missing.includes(f) ? t('manualPay.check.missing') : undefined}
                        hint={hints[f] ? t(`manualPay.check.${hints[f]}`) : undefined}
                      >
                        <TextInput id={`${fid}-${f}`} value={m.payee[f] ?? ''} maxLength={MANUAL_LIMITS.field} autoComplete="off" onChange={e => setPayee(m, f, e.target.value)} disabled={!canWrite || locked} />
                      </FormField>
                    ))}
                    <FormField label={t('manualPay.link')} htmlFor={`${fid}-link`} hint={t('manualPay.linkHint')}>
                      <TextInput id={`${fid}-link`} type="url" inputMode="url" value={m.link} maxLength={MANUAL_LIMITS.link} onChange={e => set(m.id, { link: e.target.value })} disabled={!canWrite || locked} />
                    </FormField>
                    <FormField label={t('manualPay.qr')} hint={t('manualPay.qrHint')}>
                      {locked || !canWrite ? (
                        m.qrUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element -- owner-uploaded QR, any host
                          <img src={m.qrUrl} alt={t('manualPay.qrAlt', { name: title })} className="h-24 w-24 rounded-md border border-border-default bg-white object-contain p-1" />
                        ) : (
                          <p className="text-sm text-foreground-muted">{t('manualPay.noQr')}</p>
                        )
                      ) : (
                        <ImageUrlInput value={m.qrUrl} onChange={url => set(m.id, { qrUrl: url })} className={fieldInputCls} gallery={false} />
                      )}
                    </FormField>
                    <FormField label={t('manualPay.instructions')} htmlFor={`${fid}-instructions`} hint={t('manualPay.instructionsHint')} span={2}>
                      <TextArea id={`${fid}-instructions`} value={m.instructions} maxLength={MANUAL_LIMITS.instructions} rows={3} onChange={e => set(m.id, { instructions: e.target.value })} disabled={!canWrite || locked} />
                    </FormField>
                    <div className="flex flex-wrap gap-x-6 gap-y-2 md:col-span-2">
                      <label className="inline-flex items-center gap-2 text-sm text-foreground max-md:min-h-11">
                        <input type="checkbox" className="h-4 w-4 accent-accent-500" checked={m.requireReference} disabled={!canWrite} onChange={e => set(m.id, { requireReference: e.target.checked })} />
                        {t('manualPay.requireReference')}
                      </label>
                      <label className="inline-flex items-center gap-2 text-sm text-foreground max-md:min-h-11">
                        <input type="checkbox" className="h-4 w-4 accent-accent-500" checked={m.requireScreenshot} disabled={!canWrite} onChange={e => set(m.id, { requireScreenshot: e.target.checked })} />
                        {t('manualPay.requireScreenshot')}
                      </label>
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <FormButton type="button" variant="secondary" icon={Plus} onClick={add} disabled={!canWrite || !isOwner || methods.length >= MAX_MANUAL_METHODS}>
          {t('manualPay.add')}
        </FormButton>
        <FormButton type="button" onClick={save} pending={busy} pendingLabel={t('manualPay.saving')} disabled={!canWrite || !dirty || busy}>
          {t('manualPay.save')}
        </FormButton>
      </div>
      {methods.length >= MAX_MANUAL_METHODS && <p className="text-xs text-foreground-muted">{t('manualPay.max', { max: MAX_MANUAL_METHODS })}</p>}
    </SectionCard>
  )
}

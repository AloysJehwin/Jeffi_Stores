'use client'

import { useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { formatDate } from '@jeffi/i18n'
import { Pencil, Plus, Save, ShieldCheck, Trash2, X } from 'lucide-react'
import { ActionButton, Badge, FormField, FormGrid, TextInput, useActionToast } from '@/components/admin/kit'
import AdminSelect from '@/components/admin/AdminSelect'
import { AUDIENCE_LABEL, CHANNEL_LABEL } from '@/lib/messaging/audiences'
import type { SenderAudience, TenantSenderMeta } from '@/lib/messaging/tenant-senders'
import { DLT_ENTITY_RE, DLT_HEADER_RE, INDIA_DLT_COST_HINT, IN_DLT_REGION, isIndiaDltConfig } from '@/lib/messaging/dlt-sender'

// One sender (channel + audience): its number and non-secret ids, assigned, replaced or removed with a confirm.
// Twilio and AWS keys are the platform's, from its secrets, so there is no field for them. Used by the platform admin for a store
// (ecom → store → Numbers) and in the controller for the flagship's own numbers (Numbers).
// The endpoint answers PUT / DELETE with `{ sender, ...extra }`.

export type Channel = 'sms' | 'whatsapp'
type Provider = 'twilio' | 'aws'
// The form's provider choice: `in_dlt` is an AWS sender on the platform's own account in ap-south-1 (India DLT).
type FormProvider = Provider | 'in_dlt'
// A number the store connected itself (Settings › WhatsApp, Meta Cloud API): shown here, never entered here.
// Labels and hints come from the catalog by key.
// i18n-keys: admin.customers.senders.field.*
// i18n-keys: admin.customers.senders.fieldHint.*
const META_FIELDS: FieldDef[] = [{ key: 'phone_number_id' }, { key: 'waba_id' }, { key: 'verified_name' }]
const OWN_HEADER = '__own__'
interface FieldDef {
  key: string
  required?: boolean
  hint?: boolean
  only?: Channel
}

export { AUDIENCE_LABEL, CHANNEL_LABEL }
const PROVIDERS = [
  { value: 'twilio', label: 'Twilio' },
  { value: 'aws', label: 'AWS' },
]
const FIELDS: Record<Provider, FieldDef[]> = {
  twilio: [{ key: 'messaging_service_sid' }],
  aws: [
    { key: 'region', required: true, hint: true },
    { key: 'whatsapp_phone_number_id', required: true, only: 'whatsapp' },
    { key: 'waba_id', only: 'whatsapp' },
    { key: 'sms_origination', only: 'sms' },
    { key: 'dlt_entity_id', only: 'sms' },
    { key: 'configuration_set', only: 'sms' },
    { key: 'countries', only: 'sms', hint: true },
  ],
}
const fieldsFor = (provider: FormProvider, channel: Channel) => (provider === 'in_dlt' ? [] : FIELDS[provider].filter(f => !f.only || f.only === channel))

export const day = (iso: string, locale = 'en', timeZone?: string) => formatDate(iso, locale, { day: 'numeric', month: 'short', year: 'numeric' }, timeZone)

function stored(meta: Record<string, unknown>, f: FieldDef): string | null {
  const v = meta[`${f.key}_last4`] ?? meta[f.key]
  return v == null || v === '' ? null : String(v)
}

export interface SenderBadge {
  tone: 'green' | 'amber' | 'muted'
  label: string
}

const formProviderOf = (s: TenantSenderMeta | null): FormProvider =>
  s && isIndiaDltConfig(s.meta) ? 'in_dlt' : s?.provider === 'aws' ? 'aws' : 'twilio'

export default function SenderCard({
  url,
  channel,
  audience,
  initial,
  badge,
  empty,
  note,
  onChange,
  dltHeaders = [],
  checkUrl,
  readOnly,
}: {
  /** PUT / DELETE target for this channel and audience. */
  url: string
  channel: Channel
  audience: SenderAudience
  initial: TenantSenderMeta | null
  badge: (sender: TenantSenderMeta | null, data: Record<string, unknown>) => SenderBadge
  /** Shown when nothing is assigned. */
  empty: string
  note?: (sender: TenantSenderMeta | null, data: Record<string, unknown>) => ReactNode
  onChange?: (data: Record<string, unknown>) => void
  /** The platform's registered DLT headers (Settings → Providers), offered for an India SMS sender. */
  dltHeaders?: string[]
  /** GET ?header= → { registered }: the read-only "Check sender ID" on AWS. */
  checkUrl?: string
  /** Show the sender without Assign / Replace / Remove (only the controller edits). */
  readOnly?: boolean
}) {
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const timeZone = useStoreConfig().region?.timeZone
  const router = useRouter()
  const toast = useActionToast()
  const [sender, setSender] = useState(initial)
  const [data, setData] = useState<Record<string, unknown>>({})
  const [editing, setEditing] = useState(false)
  const [provider, setProvider] = useState<FormProvider>(formProviderOf(initial))
  const [pick, setPick] = useState(dltHeaders[0] ?? OWN_HEADER)
  const [entity, setEntity] = useState('')
  const [check, setCheck] = useState<{ registered: boolean; header: string } | null>(null)
  const [from, setFrom] = useState('')
  const [config, setConfig] = useState<Record<string, string>>({})
  const inDlt = provider === 'in_dlt'
  const ownHeader = pick === OWN_HEADER
  const header = inDlt && !ownHeader ? pick : from.trim()
  const fields = fieldsFor(provider, channel)
  const valid = inDlt
    ? DLT_HEADER_RE.test(header) && (!ownHeader || DLT_ENTITY_RE.test(entity.trim()))
    : !!from.trim() && fields.every(f => !f.required || !!config[f.key]?.trim())
  const who = { audience, channel: CHANNEL_LABEL[channel] }

  function open() {
    setProvider(formProviderOf(sender))
    setFrom(sender?.sender ?? '')
    setPick(sender && isIndiaDltConfig(sender.meta) ? (!sender.meta.dlt_entity_id && dltHeaders.includes(sender.sender) ? sender.sender : OWN_HEADER) : (dltHeaders[0] ?? OWN_HEADER))
    setEntity('')
    setCheck(null)
    setConfig({})
    setEditing(true)
  }

  async function call(method: 'PUT' | 'DELETE', body?: unknown) {
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).catch(() => null)
    const json = await res?.json().catch(() => ({}))
    if (!res?.ok) {
      toast.error(json?.error || t('senders.updateFailed'))
      return false
    }
    setSender(json.sender ?? null)
    setData(json)
    onChange?.(json)
    setEditing(false)
    router.refresh()
    return true
  }

  async function save() {
    if (inDlt) {
      const body = { provider: 'aws', sender: header, config: { credentials: 'platform', ...(ownHeader ? { dlt_entity_id: entity.trim() } : {}) } }
      if (await call('PUT', body)) toast.success(t('senders.senderSaved', who))
      return
    }
    const clean = Object.fromEntries(fields.map(f => [f.key, config[f.key]?.trim() ?? '']).filter(([, v]) => v))
    if (await call('PUT', { provider, sender: from.trim(), config: clean })) toast.success(t('senders.numberSaved', who))
  }
  async function checkHeader(h: string) {
    const res = await fetch(`${checkUrl}?header=${encodeURIComponent(h)}`).catch(() => null)
    const json = await res?.json().catch(() => ({}))
    if (!res?.ok) return void toast.error(json?.error || t('senders.checkFailed'))
    setCheck({ registered: !!json.registered, header: h })
  }
  async function remove() {
    if (await call('DELETE')) toast.success(t('senders.numberRemoved', who))
  }

  const senderLabel = channel === 'sms' ? t('senders.dltHeaderOrId') : t('senders.waNumber')
  const b = badge(sender, data)

  // Always inside a card (Numbers, a store's Numbers tab): a row on phones.
  return (
    <div data-list-card="" className="rounded-lg border border-border-default p-4 min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h3 className="text-sm font-semibold text-foreground">{CHANNEL_LABEL[channel]}</h3>
          <Badge tone={b.tone}>{b.label}</Badge>
        </div>
        {!editing && !readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <ActionButton action={{ label: sender ? t('senders.replace') : t('senders.assign'), icon: sender ? Pencil : Plus, onClick: open }} />
            {sender && (
              <ActionButton
                action={{
                  label: t('senders.remove'),
                  icon: Trash2,
                  danger: true,
                  onClick: remove,
                  confirm: { title: t('senders.removeTitle', who), message: t('senders.removeMessage') },
                }}
              />
            )}
          </div>
        )}
      </div>

      {note?.(sender, data)}

      {!editing &&
        (sender ? (
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-sm min-w-0">
            <div className="min-w-0">
              <dt className="text-xs text-foreground-muted">{t('senders.provider')}</dt>
              <dd className="font-medium text-foreground">{isIndiaDltConfig(sender.meta) ? t('senders.indiaDlt') : sender.provider === 'meta' ? t('senders.metaByStore') : sender.provider === 'aws' ? 'AWS' : 'Twilio'}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-foreground-muted">{senderLabel}</dt>
              <dd className="font-medium text-foreground break-all">{sender.sender}</dd>
            </div>
            {(sender.provider === 'twilio' || (sender.provider === 'aws' && !isIndiaDltConfig(sender.meta))) && (
              <div className="min-w-0">
                <dt className="text-xs text-foreground-muted">{t('senders.account')}</dt>
                <dd className="text-foreground">{t('senders.platformProviderAccount', { provider: sender.provider === 'aws' ? 'AWS' : 'Twilio' })}</dd>
              </div>
            )}
            {(sender.provider === 'meta' ? META_FIELDS : fieldsFor(sender.provider, channel)).map(f => {
              const v = stored(sender.meta, f)
              return v ? (
                <div key={f.key} className="min-w-0">
                  <dt className="text-xs text-foreground-muted">{t(`senders.field.${f.key}`)}</dt>
                  <dd className="text-foreground break-all">{v}</dd>
                </div>
              ) : null
            })}
            {isIndiaDltConfig(sender.meta) && (
              <>
                <div className="min-w-0">
                  <dt className="text-xs text-foreground-muted">{t('senders.account')}</dt>
                  <dd className="text-foreground">{t('senders.platformAwsRegion', { region: IN_DLT_REGION })}</dd>
                </div>
                {!sender.meta.dlt_entity_id && (
                  <div className="min-w-0">
                    <dt className="text-xs text-foreground-muted">{t('senders.dltEntity')}</dt>
                    <dd className="text-foreground">{t('senders.platformShared')}</dd>
                  </div>
                )}
                <div className="min-w-0 sm:col-span-2 flex flex-wrap items-center gap-2">
                  {checkUrl && <ActionButton action={{ label: t('senders.checkSenderId'), icon: ShieldCheck, onClick: () => checkHeader(sender.sender) }} />}
                  {check && check.header === sender.sender && <Badge tone={check.registered ? 'green' : 'amber'}>{check.registered ? t('senders.registered') : t('senders.notRegistered')}</Badge>}
                </div>
                <p className="sm:col-span-2 text-xs text-foreground-muted">{INDIA_DLT_COST_HINT}</p>
              </>
            )}
            <div className="min-w-0 sm:col-span-2 text-xs text-foreground-muted">{t('senders.updated', { date: day(sender.updatedAt, locale, timeZone) })}</div>
          </dl>
        ) : (
          <p className="text-sm text-foreground-muted">{empty}</p>
        ))}

      {editing && (
        <div className="space-y-3">
          {sender && <p className="text-xs text-foreground-muted">{t('senders.replaceOverwrites')}</p>}
          {!inDlt && <p className="text-xs text-foreground-muted">{t('senders.mustBeIn', { provider: provider === 'aws' ? 'AWS' : 'Twilio' })}</p>}
          <FormGrid cols={2}>
            <FormField label={t('senders.provider')}>
              <AdminSelect
                value={provider}
                options={channel === 'sms' ? [...PROVIDERS, { value: 'in_dlt', label: t('senders.indiaDlt') }] : PROVIDERS}
                onChange={v => setProvider(v === 'aws' ? 'aws' : v === 'in_dlt' ? 'in_dlt' : 'twilio')}
              />
            </FormField>
            {inDlt ? (
              <>
                <FormField label={t('senders.dltHeader')} required hint={t('senders.dltHeaderHint')}>
                  <AdminSelect
                    value={pick}
                    options={[...dltHeaders.map(h => ({ value: h, label: t('senders.platformHeader', { header: h }) })), { value: OWN_HEADER, label: t('senders.ownHeader') }]}
                    onChange={v => setPick(v)}
                  />
                </FormField>
                {ownHeader && (
                  <>
                    <FormField label={t('senders.yourDltHeader')} required hint={t('senders.yourDltHeaderHint')}>
                      <TextInput value={from} onChange={e => setFrom(e.target.value)} maxLength={11} autoComplete="off" />
                    </FormField>
                    <FormField label={t('senders.yourDltEntity')} required hint={t('senders.yourDltEntityHint')}>
                      <TextInput value={entity} onChange={e => setEntity(e.target.value)} maxLength={25} inputMode="numeric" autoComplete="off" />
                    </FormField>
                  </>
                )}
                <FormField label={t('senders.field.region')} hint={t('senders.regionFixedHint')}>
                  <TextInput value={IN_DLT_REGION} disabled readOnly />
                </FormField>
                <FormField label={t('senders.awsAccount')} hint={t('senders.awsAccountHint')}>
                  <TextInput value={t('senders.platformAccount')} disabled readOnly />
                </FormField>
              </>
            ) : (
            <FormField label={senderLabel} required hint={channel === 'sms' ? t('senders.smsSenderHint') : t('senders.waSenderHint')}>
              <TextInput value={from} onChange={e => setFrom(e.target.value)} maxLength={120} autoComplete="off" />
            </FormField>
            )}
            {fields.map(f => (
              <FormField key={f.key} label={t(`senders.field.${f.key}`)} required={f.required} hint={f.hint ? t(`senders.fieldHint.${f.key}`) : undefined}>
                <TextInput value={config[f.key] ?? ''} onChange={e => setConfig(c => ({ ...c, [f.key]: e.target.value }))} autoComplete="off" />
              </FormField>
            ))}
          </FormGrid>
          {inDlt && (
            <div className="flex flex-wrap items-center gap-2">
              {checkUrl && <ActionButton action={{ label: t('senders.checkSenderId'), icon: ShieldCheck, onClick: () => checkHeader(header), disabled: !DLT_HEADER_RE.test(header) }} />}
              {check && check.header === header && <Badge tone={check.registered ? 'green' : 'amber'}>{check.registered ? t('senders.registered') : t('senders.notRegistered')}</Badge>}
              <p className="text-xs text-foreground-muted w-full">{INDIA_DLT_COST_HINT}</p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <ActionButton
              variant="primary"
              action={{
                label: sender ? t('senders.replaceNumber') : t('senders.saveNumber'),
                icon: Save,
                onClick: save,
                disabled: !valid,
                confirm: sender ? { title: t('senders.replaceTitle', who), message: t('senders.replaceMessage') } : undefined,
              }}
            />
            <ActionButton action={{ label: t('senders.cancel'), icon: X, onClick: () => setEditing(false) }} />
          </div>
        </div>
      )}
    </div>
  )
}

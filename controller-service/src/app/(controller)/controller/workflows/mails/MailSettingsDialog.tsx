'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import { api, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormField, FormGrid, NumberInput, TextArea, TextInput } from '@/components/admin/kit/form'
import { nextField } from '@/components/admin/kit/next-field'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import {
  DAILY_LIMIT_MAX, GAP_MINUTES_MAX, MAIL_MODES, MAIL_SETTINGS_API, TEST_ADDRESSES_MAX,
  type MailMode, type MailNeed, type MailSettingsView,
} from '@controller/lib/outreach/mail/model'
import { refusalOf, type Refusal } from './mail-text'

const lines = (s: string) => s.split(/[\n,;]/).map(x => x.trim()).filter(Boolean)
const whole = (s: string, max: number) => {
  const n = Number(s)
  return Number.isInteger(n) && n >= 1 && n <= max ? n : null
}

/** How mails to businesses go out. Live sending is switched on here and nowhere else. */
export default function MailSettingsDialog({ settings, canWrite, onClose, onSaved }: {
  settings: MailSettingsView
  canWrite: boolean
  onClose: () => void
  onSaved: (s: MailSettingsView) => void
}) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const id = useId()
  const [v, setV] = useState({
    mode: settings.mode as MailMode, fromName: settings.fromName, fromAddress: settings.fromAddress, postalAddress: settings.postalAddress,
    tests: settings.testAddresses.join('\n'), limit: String(settings.dailyLimit), gap: String(settings.gapMinutes),
  })
  const [needs, setNeeds] = useState<MailNeed[]>(settings.needs)
  const [fault, setFault] = useState<Refusal | 'failed' | null>(null)
  const [busy, setBusy] = useState(false)
  const note = useRef<HTMLParagraphElement>(null)
  const set = (change: Partial<typeof v>) => {
    setV(old => ({ ...old, ...change }))
    setFault(null)
  }
  const limit = whole(v.limit, DAILY_LIMIT_MAX)
  const gap = whole(v.gap, GAP_MINUTES_MAX)
  const goesLive = v.mode === 'live' && settings.mode !== 'live'
  const off = busy || !canWrite

  // The answer may stand above or below what a phone shows of the form.
  useEffect(() => {
    if (fault === 'test_addresses') document.getElementById(`${id}-tests`)?.focus()
    else if (fault) note.current?.scrollIntoView?.({ block: 'nearest' })
  }, [fault, id])

  async function save(e: FormEvent) {
    e.preventDefault()
    if (off || !limit || !gap) return
    setBusy(true)
    setFault(null)
    const { ok, data } = await api<MailSettingsView & { code?: string }>(MAIL_SETTINGS_API, {
      method: 'PATCH',
      json: { mode: v.mode, fromName: v.fromName, fromAddress: v.fromAddress, postalAddress: v.postalAddress, testAddresses: lines(v.tests), dailyLimit: limit, gapMinutes: gap },
    }).catch(() => ({ ok: false, data: null }))
    setBusy(false)
    if (!ok || !data) {
      if (data?.needs) setNeeds(data.needs)
      return setFault(refusalOf(data?.code) ?? 'failed')
    }
    onSaved(data)
    onClose()
  }

  // i18n-keys: controller.console.outreach.mails.modes.*, controller.console.outreach.mails.modeHints.*, controller.console.outreach.mails.needs.*, controller.console.outreach.mails.errors.*
  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!busy}
      title={t('outreach.mails.settingsTitle')}
      footer={canWrite && (
        <>
          <button type="button" className={btnGhost} disabled={busy} onClick={onClose}>{tc('actions.cancel')}</button>
          <button type="submit" form={id} className={btnPrimary} disabled={busy || !limit || !gap}>{busy ? tc('status.saving') : goesLive ? t('outreach.mails.goLive') : tc('actions.save')}</button>
        </>
      )}
    >
      <form id={id} onSubmit={save} noValidate className="space-y-4">
        <FormField label={t('outreach.mails.mode')} hint={t(`outreach.mails.modeHints.${v.mode}`)}>
          <SegmentedControl ariaLabel={t('outreach.mails.mode')} value={v.mode} disabled={off} onChange={mode => set({ mode })} options={MAIL_MODES.map(m => ({ value: m, label: t(`outreach.mails.modes.${m}`) }))} />
        </FormField>
        {v.mode === 'live' && needs.length > 0 && (
          <div className="text-sm text-foreground">
            <p className="font-medium">{t('outreach.mails.needsTitle')}</p>
            <ul className="mt-1 list-disc space-y-0.5 ps-5 text-foreground-secondary">{needs.map(n => <li key={n}>{t(`outreach.mails.needs.${n}`)}</li>)}</ul>
          </div>
        )}
        <FormGrid>
          <FormField label={t('outreach.mails.fromName')} htmlFor={`${id}-name`}>
            <TextInput id={`${id}-name`} value={v.fromName} maxLength={80} disabled={off} autoComplete="off" {...nextField(`${id}-from`)} onChange={e => set({ fromName: e.target.value })} />
          </FormField>
          <FormField label={t('outreach.mails.fromAddress')} htmlFor={`${id}-from`} hint={t('outreach.mails.fromAddressHint')}>
            <TextInput id={`${id}-from`} type="email" dir="ltr" value={v.fromAddress} maxLength={200} disabled={off} autoComplete="off" {...nextField(`${id}-postal`)} onChange={e => set({ fromAddress: e.target.value })} />
          </FormField>
        </FormGrid>
        <FormField label={t('outreach.mails.postalAddress')} htmlFor={`${id}-postal`} hint={t('outreach.mails.postalAddressHint')}>
          <TextArea id={`${id}-postal`} rows={3} value={v.postalAddress} maxLength={300} disabled={off} onChange={e => set({ postalAddress: e.target.value })} />
        </FormField>
        <FormField label={t('outreach.mails.testAddresses')} htmlFor={`${id}-tests`} hint={t('outreach.mails.testAddressesHint', { max: String(TEST_ADDRESSES_MAX) })} error={fault === 'test_addresses' ? t('outreach.mails.errors.test_addresses') : undefined}>
          <TextArea id={`${id}-tests`} rows={2} dir="ltr" inputMode="email" value={v.tests} maxLength={2000} disabled={off} autoCapitalize="none" spellCheck={false} onChange={e => set({ tests: e.target.value })} />
        </FormField>
        <FormGrid>
          <FormField label={t('outreach.mails.dailyLimit')} htmlFor={`${id}-limit`} error={limit ? undefined : t('outreach.mails.range', { max: String(DAILY_LIMIT_MAX) })}>
            <NumberInput id={`${id}-limit`} inputMode="numeric" min={1} max={DAILY_LIMIT_MAX} value={v.limit} disabled={off} {...nextField(`${id}-gap`)} onChange={e => set({ limit: e.target.value })} />
          </FormField>
          <FormField label={t('outreach.mails.gapMinutes')} htmlFor={`${id}-gap`} error={gap ? undefined : t('outreach.mails.range', { max: String(GAP_MINUTES_MAX) })}>
            <NumberInput id={`${id}-gap`} inputMode="numeric" min={1} max={GAP_MINUTES_MAX} value={v.gap} disabled={off} {...nextField()} onChange={e => set({ gap: e.target.value })} />
          </FormField>
        </FormGrid>
        {goesLive && limit && <p className="text-sm font-medium text-foreground">{t('outreach.mails.goLiveNote', { limit: String(limit) })}</p>}
        {fault && fault !== 'test_addresses' && <p ref={note} role="alert" className="text-sm text-red-600 dark:text-red-400">{t(`outreach.mails.errors.${fault}`)}</p>}
      </form>
    </Dialog>
  )
}

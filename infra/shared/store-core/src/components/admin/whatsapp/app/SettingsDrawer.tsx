'use client'

import { useState } from 'react'
import { ArrowLeft, Loader2, RefreshCw } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { formatDate, formatNumber, ltrText } from '@jeffi/i18n'
import AdminSelect from '@/components/admin/AdminSelect'
import { Badge, btnGhost, btnPrimary, inputCls, useActionToast, type Tone } from '@/components/admin/kit'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { DEFAULT_INBOX_SETTINGS, type InboxSettings } from '@/lib/support/inbox-types'
import { waApi } from './api'
import AutoMessagesSettings from './AutoMessagesSettings'
import { metaWord, type T } from './BusinessHeader'
import { BusinessProfileBlock, CatalogBlock } from './BusinessSections'
import { useWaApp } from './context'
import QuickRepliesManager from './QuickRepliesManager'
import Ltr from '@/components/ui/Ltr'

const TIME_SLOTS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)
const timeOptions = (v: string) => (v && !TIME_SLOTS.includes(v) ? [...TIME_SLOTS, v].sort() : TIME_SLOTS).map(t => ({ value: t, label: t }))
// i18n-keys: admin.customers.waApp.days.*
const DAYS: Array<[number, string]> = [[1, 'mon'], [2, 'tue'], [3, 'wed'], [4, 'thu'], [5, 'fri'], [6, 'sat'], [0, 'sun']]
const qualityTone = (q: string | null): Tone => (q === 'GREEN' ? 'green' : q === 'YELLOW' ? 'amber' : q === 'RED' ? 'red' : 'muted')
const syncText = (t: T, v: string | null, sending: string) => {
  if (!v) return t('waApp.settings.sync.notRequested')
  if (v === 'done') return t('waApp.settings.sync.imported')
  if (v === 'requested') return sending
  if (!v.startsWith('failed')) return v
  const reason = v.slice(7).trim()
  return reason ? t('waApp.settings.sync.failed', { reason }) : t('waApp.settings.sync.failedUnknown')
}
const fmtDate = (iso: string, locale: string, timeZone?: string) => formatDate(iso, locale, { day: 'numeric', month: 'short', year: 'numeric' }, timeZone)

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 text-sm">
      <span className="text-foreground-muted">{label}</span>
      <span className="min-w-0 break-words text-end text-foreground">{children}</span>
    </div>
  )
}

function Block({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-border-default px-4 py-4">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {hint && <p className="mt-0.5 text-xs text-foreground-muted">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  )
}

/** Slide-in settings panel over the chat list (not a modal): the connection, templates and the store's AI settings. */
export default function SettingsDrawer({ onClose }: { onClose: () => void }) {
  const { connection, settings, me, refresh } = useWaApp()
  const toast = useActionToast()
  const canWrite = useCanWrite('whatsapp')
  const owner = canWrite && me.isOwner
  const c = connection.connected
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const timeZone = useStoreConfig().region?.timeZone
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState<null | 'disconnect' | 'templates' | 'profile'>(null)

  const run = async (kind: 'disconnect' | 'templates' | 'profile') => {
    setBusy(kind)
    const r = await (kind === 'disconnect' ? waApi('connect', 'DELETE') : waApi(kind, 'POST'))
    setBusy(null)
    setConfirming(false)
    if (!r.ok) return void toast.error(r.error ?? t('waApp.somethingWrong'))
    toast.success(kind === 'disconnect' ? t('waApp.settings.unlinked') : kind === 'templates' ? t('waApp.settings.templatesSubmitted') : t('waApp.settings.profileRefreshed'))
    await refresh()
  }

  return (
    <div role="region" aria-label={t('waApp.header.settings')} className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex items-center gap-2 border-b border-border-default bg-surface-secondary px-2 py-2.5">
        <button type="button" onClick={onClose} aria-label={t('waApp.settings.close')} className="flex h-9 max-md:h-control w-9 max-md:w-control items-center justify-center rounded-full text-foreground-secondary hover:bg-surface-elevated">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h2 className="text-base font-semibold text-foreground">{t('waApp.settings.title')}</h2>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {c && (
          <Block title={t('waApp.settings.linkedNumber')} hint={t('waApp.settings.linkedNumberHint')}>
            <div>
              <Row label={t('waApp.settings.number')}><Ltr>{c.number}</Ltr></Row>
              <Row label={t('waApp.settings.verifiedName')}>{c.verifiedName ?? '-'}</Row>
              <Row label={t('waApp.settings.quality')}>{c.quality ? <Badge tone={qualityTone(c.quality)}>{metaWord(t, 'quality', c.quality)}</Badge> : '-'}</Row>
              <Row label={t('waApp.settings.status')}>{c.status ? metaWord(t, 'numberStatus', c.status) : '-'}</Row>
              <Row label={t('waApp.settings.mode')}>{c.mode === 'coexistence' ? t('waApp.settings.modeCoexistence') : t('waApp.settings.modeCloud')}</Row>
              <Row label={t('waApp.settings.linkedOn')}>{fmtDate(c.connectedAt, locale, timeZone)}</Row>
              {c.mode === 'coexistence' && (
                <>
                  <Row label={t('waApp.settings.contacts')}>{syncText(t, c.sync.contacts, t('waApp.settings.sync.sendingContacts'))}</Row>
                  <Row label={t('waApp.settings.history')}>{syncText(t, c.sync.history, t('waApp.settings.sync.sendingChats'))}</Row>
                </>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={btnGhost} disabled={!canWrite || !!busy} onClick={() => run('profile')}>
                {busy === 'profile' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} {t('waApp.settings.refreshProfile')}
              </button>
              {owner && !confirming && (
                <button type="button" className={`${btnGhost} !border-red-500/40 !text-red-600 dark:!text-red-400`} disabled={!!busy} onClick={() => setConfirming(true)}>
                  {t('waApp.settings.disconnect')}
                </button>
              )}
            </div>
            {confirming && (
              <div className="mt-3 rounded-lg border border-red-500/40 bg-red-500/5 px-3 py-3 text-sm">
                <p className="text-foreground">{t('waApp.settings.disconnectConfirm', { number: ltrText(c.number, locale) })}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className="inline-flex h-control items-center rounded-lg bg-red-600 px-3 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50 whitespace-nowrap" disabled={!!busy} onClick={() => run('disconnect')}>
                    {busy === 'disconnect' ? t('waApp.settings.disconnecting') : t('waApp.settings.yesDisconnect')}
                  </button>
                  <button type="button" className={btnGhost} disabled={!!busy} onClick={() => setConfirming(false)}>{t('waApp.keepIt')}</button>
                </div>
              </div>
            )}
            {!owner && <p className="mt-3 text-xs text-foreground-muted">{t('waApp.settings.ownerOnlyLink')}</p>}
          </Block>
        )}

        {c && (
          <Block title={t('waApp.settings.templates')} hint={t('waApp.settings.templatesHint')}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="green">{t('waApp.settings.approved', { count: c.templates.approved, n: formatNumber(c.templates.approved) })}</Badge>
              <Badge tone="amber">{t('waApp.settings.pending', { count: c.templates.pending, n: formatNumber(c.templates.pending) })}</Badge>
              <Badge tone={c.templates.rejected ? 'red' : 'muted'}>{t('waApp.settings.rejected', { count: c.templates.rejected, n: formatNumber(c.templates.rejected) })}</Badge>
            </div>
            {owner && (
              <button type="button" className={`${btnGhost} mt-3`} disabled={!!busy} onClick={() => run('templates')}>
                {busy === 'templates' ? t('waApp.settings.submitting') : t('waApp.settings.resubmit')}
              </button>
            )}
          </Block>
        )}

        {c && <BusinessProfileBlock owner={owner} />}
        {c && <CatalogBlock owner={owner} />}

        <AiSettings key={JSON.stringify(settings)} settings={settings} owner={owner} onSaved={refresh} />
        <AutoMessagesSettings key={`auto:${JSON.stringify(settings)}`} settings={settings} owner={owner} onSaved={refresh} />
        <QuickRepliesManager />
      </div>
    </div>
  )
}

function AiSettings({ settings, owner, onSaved }: { settings: InboxSettings; owner: boolean; onSaved: () => Promise<void> }) {
  const toast = useActionToast()
  const t = useTranslations('admin.customers')
  const [draft, setDraft] = useState(settings)
  const [pct, setPct] = useState(String(Math.round(settings.threshold * 100)))
  const [saving, setSaving] = useState(false)

  const hours = draft.hours
  const setHours = (h: InboxSettings['hours']) => setDraft(d => ({ ...d, hours: h }))
  const toggleDay = (day: number) => {
    if (!hours) return
    const days = hours.days.includes(day) ? hours.days.filter(d => d !== day) : [...hours.days, day]
    setHours({ ...hours, days: days.sort() })
  }
  const pctNum = Number(pct)
  const mins = draft.autoReplyAfterMinutes
  const valid = Number.isFinite(pctNum) && pctNum >= 50 && pctNum <= 99 && mins >= 1 && mins <= 1440 && (!hours || (hours.days.length > 0 && !!hours.start && !!hours.end)) && draft.followUpHours >= 0

  const save = async () => {
    setSaving(true)
    const r = await waApi('settings', 'PUT', { ...draft, threshold: pctNum / 100 })
    setSaving(false)
    if (!r.ok) return void toast.error(r.error ?? t('waApp.couldNotSave'))
    toast.success(t('waApp.settings.ai.saved'))
    await onSaved()
  }

  return (
    <Block title={t('waApp.settings.ai.title')} hint={t('waApp.settings.ai.hint')}>
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 h-4 w-4" checked={draft.aiEnabled} disabled={!owner} onChange={e => setDraft(d => ({ ...d, aiEnabled: e.target.checked }))} />
        <span className="min-w-0">
          <span className="block font-medium text-foreground">{t('waApp.settings.ai.suggestions')}</span>
          <span className="block text-xs text-foreground-muted">{t('waApp.settings.ai.suggestionsHint')}</span>
        </span>
      </label>

      <label className="mt-4 flex items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 h-4 w-4" checked={draft.autoReply} disabled={!owner || !draft.aiEnabled} onChange={e => setDraft(d => ({ ...d, autoReply: e.target.checked }))} />
        <span className="min-w-0">
          <span className="block font-medium text-foreground">{t('waApp.settings.ai.autoReply')}</span>
          <span className="block text-xs text-foreground-muted">{t('waApp.settings.ai.autoReplyHint')}</span>
        </span>
      </label>

      <div className={`mt-4 space-y-4 ${draft.autoReply && draft.aiEnabled ? '' : 'opacity-60'}`}>
        <div className="max-w-xs">
          <label className="block text-xs text-foreground-muted" htmlFor="wa-minutes">{t('waApp.settings.ai.wait')}</label>
          <input id="wa-minutes" className={`${inputCls} mt-1 tabular-nums`} inputMode="numeric" value={mins} disabled={!owner} onChange={e => setDraft(d => ({ ...d, autoReplyAfterMinutes: Math.min(1440, Number(e.target.value.replace(/\D/g, '')) || 0) }))} />
        </div>
        <div className="max-w-xs">
          <label className="block text-xs text-foreground-muted" htmlFor="wa-threshold">{t('waApp.settings.ai.confidence')}</label>
          <input id="wa-threshold" className={`${inputCls} mt-1 tabular-nums`} inputMode="numeric" value={pct} disabled={!owner} onChange={e => setPct(e.target.value.replace(/\D/g, '').slice(0, 2))} />
          <p className="mt-1 text-xs text-foreground-muted">{t('waApp.settings.ai.confidenceHint')}</p>
        </div>
        <div>
          <label className="flex items-center gap-2 text-sm text-foreground">
            <input type="checkbox" className="h-4 w-4" checked={!!hours} disabled={!owner} onChange={e => setHours(e.target.checked ? DEFAULT_INBOX_SETTINGS.hours : null)} />
            {t('waApp.settings.ai.hours')}
          </label>
          {hours && (
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('waApp.settings.ai.days')}>
                {DAYS.map(([d, day]) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={hours.days.includes(d)}
                    disabled={!owner}
                    onClick={() => toggleDay(d)}
                    className={`h-control min-w-12 rounded-full border px-3 text-xs font-medium disabled:opacity-60 ${hours.days.includes(d) ? 'border-primary-500 bg-primary-500/10 text-foreground' : 'border-border-default text-foreground-muted hover:bg-surface-secondary'}`}
                  >
                    {t(`waApp.days.${day}`)}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm text-foreground">
                <AdminSelect sm className="w-28" ariaLabel={t('waApp.settings.ai.from')} value={hours.start} disabled={!owner} onChange={v => setHours({ ...hours, start: v })} options={timeOptions(hours.start)} />
                <span className="text-foreground-muted">{t('waApp.settings.ai.to')}</span>
                <AdminSelect sm className="w-28" ariaLabel={t('waApp.settings.ai.until')} value={hours.end} disabled={!owner} onChange={v => setHours({ ...hours, end: v })} options={timeOptions(hours.end)} />
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 max-w-xs">
        <label className="block text-xs text-foreground-muted" htmlFor="wa-followup">{t('waApp.settings.ai.followUp')}</label>
        <input id="wa-followup" className={`${inputCls} mt-1 tabular-nums`} inputMode="numeric" value={draft.followUpHours} disabled={!owner} onChange={e => setDraft(d => ({ ...d, followUpHours: Math.min(336, Number(e.target.value.replace(/\D/g, '')) || 0) }))} />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className={btnPrimary} disabled={!owner || saving || !valid} onClick={save}>{saving ? t('waApp.saving') : t('waApp.settings.ai.save')}</button>
        {!owner && <span className="text-xs text-foreground-muted">{t('waApp.ownerOnly')}</span>}
      </div>
    </Block>
  )
}

'use client'

import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Lock, Loader2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { codeLabel } from '@/lib/i18n/code-label'
import Toggle from '@/components/ui/Toggle'
import AdminSelect from '@/components/admin/AdminSelect'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import {
  OPS_ATTACHMENTS,
  OPS_EMAIL_KEY,
  OPS_SECTIONS,
  type OpsEmailConfig,
  type OpsSection,
} from '@/lib/shared/ops-email-config'

// Site Controls > Daily email: when the daily ops email goes, to whom, what it shows and attaches, with a
// live preview and a test send of the unsaved settings.

export interface OpsEmailAdmin {
  id: string
  name: string
  email: string
  role: string
}

// Width and height are added per use: `w-full`/`h-control-sm` here would beat a later `w-20` or `h-auto`.
const fieldCls =
  'px-2.5 rounded-lg border border-border-secondary bg-surface text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500'
const inputCls = `w-full h-control-sm ${fieldCls}`
const fieldLabelCls = 'block mb-2 text-sm font-medium text-foreground-secondary'
const hours = (zone: string) => Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${String(h).padStart(2, '0')}:00${zone}` }))
const HOURS = hours(' IST')
// Sent on the store's own clock, whose zone stands under the field abroad.
const HOURS_ABROAD = hours('')

export default function OpsEmailCard({
  initial,
  admins,
  lockedSections,
  lockedAttachments,
}: {
  initial: OpsEmailConfig
  admins: OpsEmailAdmin[]
  /** Sections the plan doesn't include, with the plan that does. */
  lockedSections: Partial<Record<OpsSection['id'], string>>
  lockedAttachments: Partial<Record<keyof typeof OPS_ATTACHMENTS, string>>
}) {
  const { showToast } = useToast()
  const canWrite = useCanWrite('settings:write')
  const india = useStoreIsIndia()
  const timeZone = useStoreConfig().region?.timeZone
  const t = useTranslations('admin.core')
  const tk = useTranslations('admin.kit')
  const tc = useTranslations('common')
  const [cfg, setCfg] = useState<OpsEmailConfig>(initial)
  const [extra, setExtra] = useState(initial.recipients.extra.join(', '))
  const [saved, setSaved] = useState(JSON.stringify(initial))
  const [busy, setBusy] = useState<'save' | 'test' | null>(null)
  const [preview, setPreview] = useState<{ subject: string; html: string; note: string } | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const seq = useRef(0)

  const draft: OpsEmailConfig = {
    ...cfg,
    recipients: { ...cfg.recipients, extra: extra.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean) },
  }
  const draftJson = JSON.stringify(draft)
  const dirty = draftJson !== saved
  const roles = [...new Set(admins.map(a => a.role))].sort()

  const set = (patch: Partial<OpsEmailConfig>) => setCfg(c => ({ ...c, ...patch }))
  const setSection = (id: OpsSection['id'], patch: Partial<OpsSection>) =>
    setCfg(c => ({ ...c, sections: c.sections.map(s => (s.id === id ? { ...s, ...patch } : s)) }))
  const move = (i: number, by: -1 | 1) =>
    setCfg(c => {
      const sections = [...c.sections]
      const j = i + by
      if (j < 0 || j >= sections.length) return c
      ;[sections[i], sections[j]] = [sections[j], sections[i]]
      return { ...c, sections }
    })

  // Preview of the unsaved settings, refreshed shortly after each change.
  useEffect(() => {
    const id = ++seq.current
    const timer = setTimeout(async () => {
      setLoadingPreview(true)
      const res = await fetch('/api/admin/site-controls/ops-email/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ config: JSON.parse(draftJson) }),
      }).catch(() => null)
      const data = await res?.json().catch(() => null)
      if (id !== seq.current) return
      setLoadingPreview(false)
      if (res?.ok && data) {
        setPreview(data)
        setPreviewError(null)
      } else setPreviewError(data?.error || t('siteControls.dailyEmail.previewFailed'))
    }, 700)
    return () => clearTimeout(timer)
  }, [draftJson, t])

  async function save() {
    setBusy('save')
    const res = await fetch('/api/admin/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ key: OPS_EMAIL_KEY, value: draftJson }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(null)
    if (res?.ok) {
      setSaved(draftJson)
      showToast(t('siteControls.dailyEmail.saved'), 'success')
    } else showToast(data?.error || t('siteControls.dailyEmail.saveFailed'), 'error')
  }

  async function test() {
    setBusy('test')
    const res = await fetch('/api/admin/site-controls/ops-email/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ config: draft }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    setBusy(null)
    if (res?.ok) showToast(t('siteControls.dailyEmail.testSent', { email: data.sentTo }), 'success')
    else showToast(data?.error || t('siteControls.dailyEmail.testFailed'), 'error')
  }

  const disabled = !canWrite
  return (
    <section className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5 space-y-6 max-md:space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-foreground uppercase tracking-wide">{t('siteControls.dailyEmail.heading')}</h2>
          <p className="text-xs text-foreground-muted mt-1">{t('siteControls.dailyEmail.intro')}</p>
        </div>
        <Toggle checked={cfg.enabled} onChange={v => set({ enabled: v })} disabled={disabled} label={cfg.enabled ? t('siteControls.dailyEmail.on') : t('siteControls.dailyEmail.off')} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 max-md:gap-4">
        <div className="min-w-0 space-y-5 max-md:space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <AdminSelect
              sm
              label={t('siteControls.dailyEmail.sendAt')}
              value={String(cfg.hour)}
              onChange={v => set({ hour: Number(v) })}
              options={india ? HOURS : HOURS_ABROAD}
              hint={!india && timeZone ? t('siteControls.dailyEmail.sendAtZone', { zone: timeZone.replace(/_/g, ' ') }) : undefined}
              disabled={disabled}
            />
            <AdminSelect
              sm
              label={t('siteControls.dailyEmail.sendTo')}
              value={cfg.recipients.mode}
              onChange={v => set({ recipients: { ...cfg.recipients, mode: v as OpsEmailConfig['recipients']['mode'] } })}
              options={[
                { value: 'all', label: t('siteControls.dailyEmail.recipients.all') },
                { value: 'roles', label: t('siteControls.dailyEmail.recipients.roles') },
                { value: 'admins', label: t('siteControls.dailyEmail.recipients.admins') },
              ]}
              disabled={disabled}
            />
          </div>
          {cfg.recipients.mode === 'roles' && (
            <div className="flex flex-wrap gap-2">
              {roles.map(r => (
                <label key={r} className="inline-flex items-center gap-1.5 text-sm text-foreground max-md:min-h-11">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-accent-500"
                    checked={cfg.recipients.roles.includes(r)}
                    disabled={disabled}
                    onChange={e =>
                      set({ recipients: { ...cfg.recipients, roles: e.target.checked ? [...cfg.recipients.roles, r] : cfg.recipients.roles.filter(x => x !== r) } })
                    }
                  />
                  {codeLabel(tk, 'authPolicy.roles', r)}
                </label>
              ))}
            </div>
          )}
          {cfg.recipients.mode === 'admins' && (
            <div className="max-h-48 overflow-y-auto space-y-1.5 rounded-lg border border-border-default p-2">
              {admins.map(a => (
                <label key={a.id} className="flex items-center gap-2 text-sm text-foreground max-md:min-h-11">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-accent-500"
                    checked={cfg.recipients.adminIds.includes(a.id)}
                    disabled={disabled}
                    onChange={e =>
                      set({
                        recipients: {
                          ...cfg.recipients,
                          adminIds: e.target.checked ? [...cfg.recipients.adminIds, a.id] : cfg.recipients.adminIds.filter(x => x !== a.id),
                        },
                      })
                    }
                  />
                  <span title={a.name || a.email} className="truncate">{a.name || a.email}</span>
                  <span title={a.email} className="text-xs text-foreground-muted truncate">{a.email}</span>
                </label>
              ))}
            </div>
          )}
          <label className="block">
            <span className={fieldLabelCls}>{t('siteControls.dailyEmail.alsoSendTo')}</span>
            {/* i18n-ignore */}
            <input className={inputCls} value={extra} onChange={e => setExtra(e.target.value)} placeholder="ops@yourstore.com, owner@yourstore.com" disabled={disabled} />
          </label>
          <label className="block">
            <span className={`block ${fieldLabelCls}`}>{t('siteControls.dailyEmail.subject')}</span>
            <input className={inputCls} value={cfg.subject} maxLength={150} onChange={e => set({ subject: e.target.value })} disabled={disabled} />
            <span className="mt-1 block text-xs text-foreground-muted">{t('siteControls.dailyEmail.subjectHint', { store: '{store}', date: '{date}', orders: '{orders}', revenue: '{revenue}' })}</span>
          </label>
          <label className="block">
            <span className={`block ${fieldLabelCls}`}>{t('siteControls.dailyEmail.note')}</span>
            <textarea
              className={`w-full py-2 resize-y ${fieldCls}`}
              rows={2}
              maxLength={1000}
              value={cfg.intro}
              onChange={e => set({ intro: e.target.value })}
              placeholder={t('siteControls.dailyEmail.notePlaceholder')}
              disabled={disabled}
            />
          </label>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-foreground-muted uppercase tracking-wide">{t('siteControls.dailyEmail.sectionsHeading')}</p>
            {cfg.sections.map((s, i) => {
              // i18n-keys: admin.core.siteControls.dailyEmail.sections.*
              const meta = OPS_SECTIONS[s.id] as { days?: string; limit?: string; threshold?: string }
              const label = t(`siteControls.dailyEmail.sections.${s.id}.label`)
              const lock = lockedSections[s.id]
              return (
                <div key={s.id} className={`rounded-lg border border-border-default p-3 ${lock ? 'opacity-60' : ''}`}>
                  <div className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 accent-accent-500"
                      checked={s.on && !lock}
                      disabled={disabled || !!lock}
                      onChange={e => setSection(s.id, { on: e.target.checked })}
                      aria-label={label}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-foreground">
                        {label}
                        {lock && (
                          <span className="ms-2 inline-flex items-center gap-1 text-xs font-normal text-foreground-muted">
                            <Lock className="h-3 w-3" /> {lock}
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-foreground-muted">{t(`siteControls.dailyEmail.sections.${s.id}.hint`)}</p>
                      {s.on && !lock && (meta.days || meta.limit || meta.threshold) && (
                        <div className="mt-2 flex flex-wrap gap-3">
                          {(['days', 'threshold', 'limit'] as const).map(k =>
                            meta[k] && s[k] !== undefined ? (
                              <label key={k} className="flex items-center gap-1.5 text-xs text-foreground-secondary">
                                <span className="whitespace-nowrap">{t(`siteControls.dailyEmail.sections.${s.id}.${k}`)}</span>
                                <input
                                  type="number"
                                  min={k === 'threshold' ? 0 : 1}
                                  max={k === 'days' ? 60 : k === 'limit' ? 50 : 100000}
                                  className={`w-20 h-control-sm ${fieldCls}`}
                                  value={s[k]}
                                  disabled={disabled}
                                  onChange={e => setSection(s.id, { [k]: Math.max(k === 'threshold' ? 0 : 1, Number(e.target.value) || 0) })}
                                />
                              </label>
                            ) : null
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex shrink-0 gap-1 max-md:flex-col">
                      <button type="button" onClick={() => move(i, -1)} disabled={disabled || i === 0} className="h-7 w-7 max-md:h-control max-md:w-control inline-flex items-center justify-center rounded-md hover:bg-surface-secondary disabled:opacity-30" aria-label={t('siteControls.dailyEmail.moveUp', { section: label })}>
                        <ArrowUp className="h-3.5 w-3.5 max-md:h-4 max-md:w-4" />
                      </button>
                      <button type="button" onClick={() => move(i, 1)} disabled={disabled || i === cfg.sections.length - 1} className="h-7 w-7 max-md:h-control max-md:w-control inline-flex items-center justify-center rounded-md hover:bg-surface-secondary disabled:opacity-30" aria-label={t('siteControls.dailyEmail.moveDown', { section: label })}>
                        <ArrowDown className="h-3.5 w-3.5 max-md:h-4 max-md:w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-foreground-muted uppercase tracking-wide">{t('siteControls.dailyEmail.attachHeading')}</p>
            <div className="flex flex-wrap gap-4">
              {/* The shipping labels are an Indian courier's: abroad there are none to attach. */}
              {(Object.keys(OPS_ATTACHMENTS) as Array<keyof typeof OPS_ATTACHMENTS>).filter(k => india || k !== 'labels').map(k => {
                const lock = lockedAttachments[k]
                return (
                  <label key={k} className={`inline-flex items-center gap-1.5 text-sm text-foreground max-md:min-h-11 ${lock ? 'opacity-60' : ''}`}>
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-accent-500"
                      checked={cfg.attachments[k] && !lock}
                      disabled={disabled || !!lock}
                      onChange={e => set({ attachments: { ...cfg.attachments, [k]: e.target.checked } })}
                    />
                    {/* i18n-keys: admin.core.siteControls.dailyEmail.attachments.* */}
                    {t(`siteControls.dailyEmail.attachments.${k}`)}
                    {lock && <span className="text-xs text-foreground-muted">({lock})</span>}
                  </label>
                )
              })}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {india && (
                <AdminSelect
                  sm
                  label={t('siteControls.dailyEmail.labelSize')}
                  value={cfg.attachments.labelSize}
                  onChange={v => set({ attachments: { ...cfg.attachments, labelSize: v as '4x6' | 'a4' } })}
                  options={[
                    { value: '4x6', label: t('siteControls.dailyEmail.labelThermal') },
                    { value: 'a4', label: 'A4' },
                  ]}
                  disabled={disabled || !cfg.attachments.labels}
                />
              )}
              <label className="block">
                <span className={`block ${fieldLabelCls}`}>{t('siteControls.dailyEmail.maxAttachment')}</span>
                <input
                  type="number"
                  min={1}
                  max={7}
                  className={inputCls}
                  value={cfg.attachments.maxMb}
                  disabled={disabled}
                  onChange={e => set({ attachments: { ...cfg.attachments, maxMb: Math.min(7, Math.max(1, Number(e.target.value) || 1)) } })}
                />
              </label>
            </div>
            <p className="text-xs text-foreground-muted">{t('siteControls.dailyEmail.attachNote')}</p>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={test}
              disabled={disabled || busy !== null}
              className="h-control whitespace-nowrap px-4 rounded-lg text-sm font-semibold border border-border-default text-foreground hover:bg-surface-secondary disabled:opacity-50"
            >
              {busy === 'test' ? t('siteControls.dailyEmail.sending') : t('siteControls.dailyEmail.sendTest')}
            </button>
            <button
              type="button"
              onClick={save}
              disabled={disabled || busy !== null || !dirty}
              className="h-control whitespace-nowrap px-4 rounded-lg text-sm font-semibold bg-accent-500 hover:bg-accent-600 text-white disabled:opacity-50"
            >
              {busy === 'save' ? t('siteControls.dailyEmail.saving') : dirty ? tc('actions.save') : tc('status.saved')}
            </button>
          </div>
        </div>

        <div className="min-w-0 space-y-2 xl:sticky xl:top-4 xl:self-start">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-foreground-muted uppercase tracking-wide">{t('siteControls.dailyEmail.preview')}</p>
            {loadingPreview && <Loader2 className="h-4 w-4 animate-spin text-foreground-muted" />}
          </div>
          {previewError && <p className="text-xs text-red-600 [overflow-wrap:anywhere]">{previewError}</p>}
          {preview && (
            <>
              <p className="text-sm text-foreground">
                {t.rich('siteControls.dailyEmail.previewSubject', {
                  subject: preview.subject,
                  muted: chunks => <span className="text-foreground-muted">{chunks}</span>,
                })}
              </p>
              <iframe title={t('siteControls.dailyEmail.previewFrame')} sandbox="" srcDoc={preview.html} className="w-full h-[720px] rounded-lg border border-border-default bg-white" />
            </>
          )}
        </div>
      </div>
    </section>
  )
}

'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Archive, Check, Plus, Save, Search, Send, X } from 'lucide-react'
import { ActionButton, Pager, usePagedRows } from '@/components/admin/kit'
import { Sk } from '@/components/admin/kit/skeleton'
import { badgeCls } from '@/components/admin/kit/tones'
import TemplateEditor, { toEditorTemplate, type Channel, type EditorTemplate } from '@/components/admin/messaging-templates/TemplateEditor'
import PhonePreview from '@/components/admin/messaging-templates/PhonePreview'
import { useToast } from '@/contexts/ToastContext'
import AIEnrichButton, { controllerEnrichEndpoint } from '@/components/admin/AIEnrichButton'
import { known } from './tabs-text'
import Ltr from '@/components/ui/Ltr'

// i18n-keys: controller.console.tenantTabs.messaging.channels.*
// i18n-keys: controller.console.tenantTabs.messaging.reviewStatus.*

// Jeffi's controls over one customer's Messaging API templates: which standard templates they get,
// whether they may edit, review of their changes, and editing their templates for them.

interface Settings { standard_templates: 'all' | 'selected'; allowed: Array<{ channel: string; slug: string }>; editing_enabled: boolean; review_required: boolean }
interface Item { id: string; slug: string; name: string; channel: Channel; category?: string | null; source: 'tenant' | 'platform'; review_status?: string | null; review_note?: string | null }
interface ReviewRow { id: string; channel: Channel; slug: string; name: string; review_status: string; review_note: string | null; proposed_version: number; proposed_subject: string | null; proposed_body: string; live_version: number | null; live_subject: string | null; live_body: string | null }

const CHANNELS: Channel[] = ['email', 'sms', 'whatsapp']
const box = 'rounded-xl border border-border-default bg-surface-elevated min-w-0'
const card = `${box} p-4 sm:p-5`
const title = 'text-sm font-semibold uppercase tracking-wide text-foreground'
// phone-controls: keep (an option inside the bar; rows without a bar add max-md:h-control)
const tabCls = (on: boolean) => `shrink-0 rounded-md px-3 py-1.5 max-md:min-h-segment max-md:py-0.5 text-sm font-medium ${on ? 'bg-surface-elevated text-foreground shadow-sm' : 'text-foreground-secondary hover:text-foreground'}`

// The two switches under Customer access, in this order.
function useAccess() {
  const t = useTranslations('controller.console')
  return [
    { label: t('tenantTabs.messaging.access.editLabel'), hint: t('tenantTabs.messaging.access.editHint') },
    { label: t('tenantTabs.messaging.access.reviewLabel'), hint: t('tenantTabs.messaging.access.reviewHint') },
  ]
}

function SettingsLoading() {
  const t = useTranslations('controller.console')
  const access = useAccess()
  return (
    <div className="space-y-5 sm:space-y-6 max-md:space-y-4 min-w-0" aria-busy="true">
      <div className={`${card} space-y-4`}>
        <h3 className={title}>{t('tenantTabs.messaging.customerAccess')}</h3>
        {access.map(a => (
          <div key={a.label} className="flex items-start gap-3">
            <Sk className="mt-0.5 h-5 w-9 shrink-0 rounded-full" />
            <span><span className="block text-sm font-medium text-foreground">{a.label}</span><span className="block text-xs text-foreground-muted">{a.hint}</span></span>
          </div>
        ))}
      </div>
      <div className={card}>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h3 className={title}>{t('tenantTabs.messaging.standardTemplates')}</h3>
          <Sk className="h-10 w-44 rounded-lg" />
        </div>
        <Sk className="h-3.5 w-2/3" />
      </div>
      <div className="flex justify-end"><Sk className="h-control w-32 rounded-lg" /></div>
    </div>
  )
}

function ReviewLoading() {
  const t = useTranslations('controller.console')
  return (
    <div className={card} aria-busy="true">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Sk className="h-4 w-40" />
        <Sk className="h-3 w-24" />
        <Sk className="h-5 w-16 rounded-full" />
      </div>
      <div className="flex min-w-0 flex-col gap-4 lg:flex-row">
        {[t('tenantTabs.messaging.live'), t('tenantTabs.messaging.proposed')].map(v => (
          <div key={v} className="min-w-0 flex-1">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-foreground-muted">{v}</div>
            <Sk className="h-72 w-full rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  )
}

function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)}
        className={`mt-0.5 relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? 'bg-green-600' : 'bg-border-default'}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${on ? 'start-[18px]' : 'start-0.5'}`} />
      </button>
      <span><span className="block text-sm font-medium text-foreground">{label}</span><span className="block text-xs text-foreground-muted">{hint}</span></span>
    </label>
  )
}

const htmlDoc = (body: string) => `<!doctype html><meta charset="utf-8"><body style="margin:12px;font:14px system-ui">${body}</body>`

export default function MessagingTab({ tenantId, storeName }: { tenantId: string; storeName?: string }) {
  const t = useTranslations('controller.console')
  const base = `/api/admin/ecom/customers/${tenantId}/messaging`
  const { showToast } = useToast()
  const [section, setSection] = useState<'settings' | 'review' | 'templates'>('settings')
  const [settings, setSettings] = useState<Settings | null>(null)
  const [saved, setSaved] = useState<string>('')
  const [catalog, setCatalog] = useState<Record<Channel, Item[]> | null>(null)
  const [reviews, setReviews] = useState<ReviewRow[] | null>(null)
  const [busy, setBusy] = useState(false)

  const loadReviews = useCallback(() => fetch(`${base}/v2/templates/review`).then(r => r.json()).then(d => setReviews(d.items ?? [])).catch(() => setReviews([])), [base])
  const loadCatalog = useCallback(() => Promise.all(CHANNELS.map(c => fetch(`${base}/v2/templates?channel=${c}`).then(r => r.json()).then(d => d.items ?? []).catch(() => [])))
    .then(([email, sms, whatsapp]) => setCatalog({ email, sms, whatsapp })), [base])

  useEffect(() => {
    fetch(`${base}/v2/settings`).then(r => r.json()).then(s => { setSettings(s); setSaved(JSON.stringify(s)) }).catch(() => {})
    loadCatalog(); loadReviews()
  }, [base, loadCatalog, loadReviews])

  async function saveSettings() {
    if (!settings) return
    setBusy(true)
    const r = await fetch(`${base}/v2/settings`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(settings) })
    const d = await r.json().catch(() => ({}))
    setBusy(false)
    if (!r.ok) return showToast(d.message || t('tenantTabs.messaging.couldNotSave'), 'error')
    setSettings(d); setSaved(JSON.stringify(d)); showToast(t('tenantTabs.messaging.settingsSaved'), 'success')
  }

  async function decide(row: ReviewRow, decision: 'approved' | 'rejected', note?: string) {
    const r = await fetch(`${base}/v2/templates/${row.id}/review`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision, note }) })
    if (!r.ok) return showToast(t('tenantTabs.messaging.decisionFailed'), 'error')
    showToast(decision === 'approved' ? t('tenantTabs.messaging.approvedToast') : t('tenantTabs.messaging.rejectedToast'), 'success')
    loadReviews(); loadCatalog()
  }

  const pending = (reviews ?? []).filter(r => r.review_status === 'pending').length
  return (
    <div className="space-y-5 sm:space-y-6 max-md:space-y-4 min-w-0">
      <div className="inline-flex max-w-full flex-wrap rounded-lg bg-surface-secondary p-1">
        <button className={tabCls(section === 'settings')} onClick={() => setSection('settings')}>{t('tenantTabs.messaging.settings')}</button>
        <button className={tabCls(section === 'review')} onClick={() => setSection('review')}>{t('tenantTabs.messaging.review')}{pending > 0 && <span className="ms-1.5 rounded-full bg-yellow-500 px-1.5 text-[10px] font-bold text-white">{pending}</span>}</button>
        <button className={tabCls(section === 'templates')} onClick={() => setSection('templates')}>{t('tenantTabs.messaging.templates')}</button>
      </div>

      {section === 'settings' && (!settings || !catalog ? <SettingsLoading /> : (
        <SettingsPanel settings={settings} setSettings={setSettings} catalog={catalog} dirty={saved !== JSON.stringify(settings)} busy={busy} onSave={saveSettings} />
      ))}

      {section === 'review' && (reviews === null ? <ReviewLoading /> : reviews.length === 0 ? (
        <div className={card}><p className="text-sm text-foreground-muted">{t('tenantTabs.messaging.nothingWaiting')} {settings?.review_required ? '' : t('tenantTabs.messaging.reviewOff')}</p></div>
      ) : (
        <div className="space-y-4">{reviews.map(r => <ReviewCard key={r.id} row={r} onDecide={decide} />)}</div>
      ))}

      {section === 'templates' && <TemplatesPanel base={base} storeName={storeName} onChanged={() => { loadCatalog(); loadReviews() }} />}
    </div>
  )
}

function SettingsPanel({ settings, setSettings, catalog, dirty, busy, onSave }: {
  settings: Settings; setSettings: (s: Settings) => void; catalog: Record<Channel, Item[]>; dirty: boolean; busy: boolean; onSave: () => void
}) {
  const t = useTranslations('controller.console')
  const access = useAccess()
  const [channel, setChannel] = useState<Channel>('email')
  const [q, setQ] = useState('')
  const standard = catalog[channel].filter(i => i.source === 'platform' || i.source === 'tenant')
  const slugs = useMemo(() => [...new Map(standard.map(i => [i.slug, i])).values()], [standard])
  const shown = slugs.filter(i => `${i.name} ${i.slug}`.toLowerCase().includes(q.toLowerCase()))
  const isOn = (slug: string) => settings.allowed.some(a => a.channel === channel && a.slug === slug)
  const toggle = (slug: string) => setSettings({ ...settings, allowed: isOn(slug) ? settings.allowed.filter(a => !(a.channel === channel && a.slug === slug)) : [...settings.allowed, { channel, slug }] })
  const setAll = (on: boolean) => {
    const others = settings.allowed.filter(a => a.channel !== channel)
    setSettings({ ...settings, allowed: on ? [...others, ...shown.map(i => ({ channel, slug: i.slug }))] : others.concat(settings.allowed.filter(a => a.channel === channel && !shown.some(i => i.slug === a.slug))) })
  }
  const count = (c: Channel) => settings.allowed.filter(a => a.channel === c).length

  return (
    <div className="space-y-5 sm:space-y-6 max-md:space-y-4 min-w-0">
      <div className={`${card} space-y-4`}>
        <h3 className={title}>{t('tenantTabs.messaging.customerAccess')}</h3>
        <Toggle on={settings.editing_enabled} onChange={v => setSettings({ ...settings, editing_enabled: v })} {...access[0]} />
        <Toggle on={settings.review_required} onChange={v => setSettings({ ...settings, review_required: v })} {...access[1]} />
      </div>

      <div className={card}>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h3 className={title}>{t('tenantTabs.messaging.standardTemplates')}</h3>
          <div className="inline-flex max-w-full rounded-lg bg-surface-secondary p-1">
            {(['all', 'selected'] as const).map(m => <button key={m} className={tabCls(settings.standard_templates === m)} onClick={() => setSettings({ ...settings, standard_templates: m })}>{m === 'all' ? t('tenantTabs.messaging.all') : t('tenantTabs.messaging.onlySelected')}</button>)}
          </div>
        </div>
        {settings.standard_templates === 'all' ? (
          <p className="text-sm text-foreground-muted">{t('tenantTabs.messaging.allDescription')}</p>
        ) : (
          <>
            <p className="mb-3 text-sm text-foreground-muted">{t('tenantTabs.messaging.selectedDescription')}</p>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <div className="inline-flex max-w-full flex-wrap gap-1">
                {CHANNELS.map(c => <button key={c} className={`${tabCls(channel === c)} max-md:h-control`} onClick={() => setChannel(c)}>{t(`tenantTabs.messaging.channels.${c}`)} <span className="text-xs text-foreground-muted">{count(c)}</span></button>)}
              </div>
              <div className="relative w-full sm:ms-auto sm:w-52"><Search className="pointer-events-none absolute start-2.5 top-1/2 w-4 h-4 -translate-y-1/2 text-foreground-muted" /><input value={q} onChange={e => setQ(e.target.value)} placeholder={t('tenantTabs.messaging.filter')} aria-label={t('tenantTabs.messaging.filterTemplates')} className="h-control w-full rounded-lg border border-border-default bg-transparent ps-8 pe-2 text-sm outline-none" /></div>
              <ActionButton action={{ label: t('tenantTabs.messaging.tickAll'), icon: Check, onClick: () => setAll(true) }} />
              <ActionButton action={{ label: t('tenantTabs.messaging.clearShown'), icon: X, onClick: () => setAll(false) }} />
            </div>
            <div className="grid max-h-[420px] grid-cols-1 gap-x-6 overflow-y-auto sm:grid-cols-2">
              {shown.map(i => (
                <label key={i.slug} className="flex min-w-0 cursor-pointer items-center gap-2 border-b border-border-default py-2 text-sm">
                  <input type="checkbox" checked={isOn(i.slug)} onChange={() => toggle(i.slug)} className="h-4 w-4 shrink-0 accent-green-600" />
                  <span className="min-w-0 truncate" title={i.name || i.slug}>{i.name || i.slug}</span>
                  <span className="ms-auto min-w-0 truncate font-mono text-[11px] text-foreground-muted" title={i.slug}><Ltr>{i.slug}</Ltr></span>
                </label>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="flex justify-end">
        <ActionButton variant="primary" action={{ label: t('tenantTabs.messaging.saveSettings'), icon: Save, busy, disabled: !dirty, onClick: onSave }} />
      </div>
    </div>
  )
}

function Version({ title, channel, subject, body }: { title: string; channel: Channel; subject: string | null; body: string | null }) {
  const t = useTranslations('controller.console')
  return (
    <div className="min-w-0 flex-1">
      <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-foreground-muted">{title}</div>
      {body == null ? <p className="text-sm text-foreground-muted">{t('tenantTabs.messaging.noApprovedVersion')}</p>
        : channel === 'email' ? (
          <div className="overflow-hidden rounded-lg border border-border-default">
            {subject && <div className="break-words border-b border-border-default px-3 py-2 text-sm">{t.rich('tenantTabs.messaging.subject', { subject, l: c => <span className="text-foreground-muted">{c}</span> })}</div>}
            <iframe title={title} sandbox="" srcDoc={htmlDoc(body)} className="h-72 w-full bg-white" />
          </div>
        ) : <div className="origin-top scale-90"><PhonePreview channel={channel} body={body} /></div>}
    </div>
  )
}

function ReviewCard({ row, onDecide }: { row: ReviewRow; onDecide: (r: ReviewRow, d: 'approved' | 'rejected', note?: string) => void }) {
  const t = useTranslations('controller.console')
  const [rejecting, setRejecting] = useState(false)
  const [note, setNote] = useState('')
  return (
    <div className={card}>
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 min-w-0">
        <span className="min-w-0 break-words font-semibold text-foreground">{row.name}</span>
        <span className="font-mono text-xs text-foreground-muted break-all"><Ltr>{row.slug}</Ltr></span>
        <span className={badgeCls('muted')}>{t(`tenantTabs.messaging.channels.${row.channel}`)}</span>
        <span className={`${badgeCls(row.review_status === 'pending' ? 'amber' : 'red')} min-w-0 max-w-full !whitespace-normal break-words`}>{row.review_status === 'pending' ? t('tenantTabs.messaging.waiting') : row.review_note ? t('tenantTabs.messaging.rejectedWithNote', { note: row.review_note }) : t('tenantTabs.messaging.rejected')}</span>
        {row.review_status === 'pending' && (
          <div className="flex flex-wrap gap-2 sm:ms-auto">
            <ActionButton variant="primary" action={{ label: t('tenantTabs.shared.approve'), icon: Check, onClick: () => onDecide(row, 'approved') }} />
            <ActionButton action={{ label: t('tenantTabs.shared.reject'), icon: X, danger: true, onClick: () => setRejecting(v => !v) }} />
          </div>
        )}
      </div>
      {rejecting && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <input value={note} onChange={e => setNote(e.target.value)} placeholder={t('tenantTabs.messaging.notePlaceholder')} className="field-md min-w-0 flex-1 basis-full sm:basis-60 border border-border-default bg-surface text-foreground" />
          <AIEnrichButton placement="inline" fieldLabel={t('tenantTabs.messaging.notePlaceholder')} value={note} onChange={setNote} scope="mailer:write" endpoint={controllerEnrichEndpoint('tenants')} format="plain" maxLength={300} write context={`Jeffi is rejecting a customer's ${row.channel} template "${row.name}" (slug ${row.slug}). Proposed text: "${(row.proposed_body ?? '').replace(/<[^>]+>/g, ' ').slice(0, 300)}". Write a polite, specific one- or two-sentence note telling them what to change.`} />
          <ActionButton action={{ label: t('tenantTabs.messaging.send'), icon: Send, danger: true, disabled: !note.trim(), onClick: () => onDecide(row, 'rejected', note) }} />
        </div>
      )}
      <div className="flex min-w-0 flex-col gap-4 lg:flex-row">
        <Version title={row.live_version ? t('tenantTabs.messaging.liveVersion', { version: String(row.live_version) }) : t('tenantTabs.messaging.live')} channel={row.channel} subject={row.live_subject} body={row.live_body} />
        <Version title={t('tenantTabs.messaging.proposedVersion', { version: String(row.proposed_version) })} channel={row.channel} subject={row.proposed_subject} body={row.proposed_body} />
      </div>
    </div>
  )
}

function TemplatesPanel({ base, storeName, onChanged }: { base: string; storeName?: string; onChanged: () => void }) {
  const tr = useTranslations('controller.console')
  const { showToast } = useToast()
  const [channel, setChannel] = useState<Channel>('email')
  const [items, setItems] = useState<Item[] | null>(null)
  const [q, setQ] = useState('')
  const [selected, setSelected] = useState<EditorTemplate | null>(null)
  const [saving, setSaving] = useState(false)
  const editor = useRef<HTMLDivElement>(null)
  // One column below lg: bring the editor into view once a template opens under the list.
  const pick = (t: EditorTemplate) => {
    setSelected(t)
    if (window.matchMedia('(max-width: 1023px)').matches) setTimeout(() => editor.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0)
  }
  // Only the latest channel's list lands: a fast second switch never shows the first one's templates.
  const seq = useRef(0)
  // Quiet after a save or archive: the list stays up while it reloads.
  const load = useCallback((quiet = false) => { const id = ++seq.current; if (!quiet) setItems(null); fetch(`${base}/v2/templates?channel=${channel}`).then(r => r.json()).then(d => id === seq.current && setItems(d.items ?? [])).catch(() => id === seq.current && !quiet && setItems([])) }, [base, channel])
  useEffect(() => { load() }, [load])

  async function open(i: Item) {
    const r = await fetch(`${base}/v2/templates/${i.channel}/${encodeURIComponent(i.slug)}`)
    if (r.ok) pick(toEditorTemplate(await r.json())); else showToast(tr('tenantTabs.messaging.openFailed'), 'error')
  }
  async function save(publish: boolean): Promise<EditorTemplate | null> {
    if (!selected) return null
    setSaving(true)
    try {
      const r = await fetch(selected.id ? `${base}/v2/templates/${selected.id}` : `${base}/v2/templates`, { method: selected.id ? 'PUT' : 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...selected, publish }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) { showToast(tr('tenantTabs.messaging.saveFailed', { error: String(d.message || d.error || r.status) }), 'error'); return null }
      const t = toEditorTemplate(d)
      setSelected(t); load(true); onChanged(); showToast(tr('tenantTabs.messaging.savedForCustomer'), 'success')
      return t
    } finally { setSaving(false) }
  }
  async function archive() {
    if (!selected?.slug) return
    const r = await fetch(`${base}/v2/templates/${selected.channel}/${encodeURIComponent(selected.slug)}`, { method: 'DELETE' })
    if (!r.ok) return showToast(tr('tenantTabs.messaging.onlyCopies'), 'error')
    setSelected(null); load(true); onChanged(); showToast(tr('tenantTabs.messaging.archived'), 'success')
  }

  const shown = (items ?? []).filter(i => `${i.name} ${i.slug}`.toLowerCase().includes(q.toLowerCase()))
  const paged = usePagedRows(shown, undefined, `${channel}|${q}`)
  return (
    <div className="grid grid-cols-1 gap-5 sm:gap-6 max-md:gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
      {/* From lg the list stays in view while the editor scrolls with the page (the tenant header above is tall). */}
      <div className={`${box} admin-sticky-pane lg:self-start`}>
        <div className="flex flex-wrap gap-1 border-b border-border-default p-2">{CHANNELS.map(c => <button key={c} className={`${tabCls(channel === c)} max-md:h-control`} onClick={() => { setChannel(c); setSelected(null) }}>{tr(`tenantTabs.messaging.channels.${c}`)}</button>)}</div>
        <div className="flex items-center gap-2 border-b border-border-default p-2">
          <Search className="ms-1 w-4 h-4 shrink-0 text-foreground-muted" /><input value={q} onChange={e => setQ(e.target.value)} placeholder={tr('tenantTabs.messaging.filter')} aria-label={tr('tenantTabs.messaging.filterTemplates')} className="h-control min-w-0 flex-1 bg-transparent text-sm outline-none" />
          <ActionButton action={{ label: tr('tenantTabs.messaging.new'), icon: Plus, onClick: () => pick({ slug: '', channel, name: '', subject: '', body: '', blocks_format: channel === 'email' ? 'tiptap' : channel === 'sms' ? 'sms-text' : 'wa-content' }) }} />
        </div>
        <div>
          {items === null ? (
            <div aria-busy="true">
              {['w-3/4', 'w-1/2', 'w-2/3', 'w-3/5', 'w-1/2', 'w-2/3'].map((w, i) => (
                <div key={i} className="flex items-center gap-2 border-b border-border-default px-3 py-2.5">
                  <Sk className={`h-3.5 ${w}`} />
                  <Sk className="ms-auto h-3.5 w-14 rounded-full" />
                </div>
              ))}
            </div>
          ) : paged.shown.map(i => (
            <button key={`${i.source}-${i.slug}`} onClick={() => open(i)} className="flex w-full min-w-0 items-center gap-2 border-b border-border-default px-3 py-2 max-md:min-h-control text-start text-sm hover:bg-surface-secondary">
              <span className="min-w-0 truncate" title={i.name || i.slug}>{i.name || i.slug}</span>
              <span className={`${badgeCls(i.source === 'tenant' ? 'blue' : 'muted')} ms-auto shrink-0`}>{i.source === 'tenant' ? tr('tenantTabs.messaging.customer') : tr('tenantTabs.messaging.standard')}</span>
              {i.review_status && i.review_status !== 'approved' && <span className={`${badgeCls('amber')} shrink-0`}>{known(tr, 'tenantTabs.messaging.reviewStatus', i.review_status) ?? i.review_status}</span>}
            </button>
          ))}
        </div>
        <Pager control={paged.pager} noun={tr('tenantTabs.messaging.pagerNoun')} className="px-3 pb-2" />
      </div>
      <div ref={editor} className={`${card} scroll-mt-4`}>
        {!selected ? <p className="py-16 text-center text-sm text-foreground-muted">{tr('tenantTabs.messaging.pickTemplate')}</p> : (
          <>
            <div className="mb-4 flex flex-wrap items-center gap-3">
              {!selected.id ? (
                <input value={selected.slug} onChange={e => setSelected({ ...selected, slug: e.target.value })} placeholder={tr('tenantTabs.messaging.slugPlaceholder')} className="h-9 max-md:h-control w-full sm:w-72 rounded-lg border border-border-default bg-surface px-3 text-sm" />
              ) : <span className="min-w-0 font-mono text-xs text-foreground-muted break-all"><Ltr>{selected.slug}</Ltr></span>}
              {selected.id && <div className="sm:ms-auto"><ActionButton action={{ label: tr('tenantTabs.messaging.archiveCopy'), icon: Archive, onClick: archive }} /></div>}
            </div>
            <TemplateEditor value={selected} apiBase={`${base}/v2/templates`} assetsBase="/api/admin/uploads/image" onChange={setSelected} onSave={save} saving={saving} tenantContext={{ storeName: storeName || 'This store' }} />
          </>
        )}
      </div>
    </div>
  )
}

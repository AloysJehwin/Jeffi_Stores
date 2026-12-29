'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { motion, useReducedMotion } from 'motion/react'
import { ChevronLeft, Image as ImageIcon, Mail, MessageSquare, MessageCircle, Play, Plus, Search } from 'lucide-react'
import { Card } from '../_components/Card'
import { EmptyState } from '../_components/EmptyState'
import { SandTableLoading, SkeletonRows, Sk } from '../_components/Skeleton'
import { MESSAGE_COLUMNS } from './columns'
import Pager, { useCursorPages } from '../_components/Pager'
import { STATUS_PILL, fmt, fmtDate } from '../_components/finance'
import { useStoreZone } from '@controller/components/ecom/StoreRegion'
import { useToast } from '@/contexts/ToastContext'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import BulkMessages from './BulkMessages'
import TemplateEditor, { toEditorTemplate, type Channel, type EditorTemplate } from '@/components/admin/messaging-templates/TemplateEditor'
import { ECOM_ENRICH_ENDPOINT, ECOM_SCENARIO_ENDPOINT } from '@/components/admin/AIEnrichButton'
import PlayDialog, { PlayButton, type PlayTarget } from '../_components/PlayDialog'
import { Segmented, currentRowCls, fieldCls, focusRing } from '../../_ui'
import { secondaryBtn } from '../../onboard/ui'
import PageHeader from '../_components/PageHeader'
import LivePrices from './LivePrices'
import MessagingHero from './MessagingHero'
import { DeliveryTimeline, MessagingStats } from './DeliveryOverview'
import { useIsMobile } from '@/hooks/useIsMobile'
import Ltr from '@/components/ui/Ltr'

interface ListItem { id: string; slug: string; channel: Channel; name: string; category?: string | null; approval_status?: string | null; aws_approval_status?: string | null; source?: 'tenant' | 'platform'; review_status?: string | null }
interface Msg { id: string; channel: string; to: string; template: string | null; status: string; price_inr: number; charged_inr: number; error: string | null; created_at: string }
const BAD = 'org-rose org-burgundy-text'
const TONE: Record<string, string> = { sent: STATUS_PILL.captured, delivered: STATUS_PILL.settled, failed: BAD, skipped: STATUS_PILL.split, queued: 'org-sand' }
const CHANNELS: Array<{ key: Channel; label: string; icon: typeof Mail }> = [
  { key: 'email', label: 'Email', icon: Mail },
  { key: 'sms', label: 'SMS', icon: MessageSquare },
  { key: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
]
const API = '/api/ecom/svc/messaging'
const WA_TONE: Record<string, string> = { approved: 'org-sage org-sage-text', rejected: BAD }
// i18n-keys: controller.ecom.messaging.columns.*
// i18n-keys: controller.ecom.messaging.status.*

/** `balance`: the wallet's rupees, what costs are checked against; `wallet`: as the Wallet page shows it. */
export default function MessagingClient({ storeName, ...props }: { prices: Record<string, number>; balance: number; wallet?: { balance: number; currency: string; perInr: number }; storeName?: string }) {
  const t = useTranslations('controller.ecom')
  const phone = useIsMobile()
  const locale = useLocale()
  const zone = useStoreZone()
  const [tab, setTab] = useState<'log' | 'templates' | 'bulk'>('log')
  const { showToast } = useToast()
  const [channel, setChannel] = useState<Channel>('email')
  const { items: msgs, page: logPage, hasNext: logNext, go: logGo } = useCursorPages<Msg>(`${API}/messages`)
  const [items, setItems] = useState<ListItem[] | null>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<EditorTemplate | null>(null)
  const [opening, setOpening] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  // Jeffi's controls for this workspace (null = none) and the open template's review state.
  const [gov, setGov] = useState<{ editing_enabled: boolean; review_required: boolean } | null>(null)
  const [review, setReview] = useState<{ status: string; note: string | null } | null>(null)
  const canEdit = gov?.editing_enabled !== false
  const [play, setPlay] = useState<PlayTarget | null>(null)
  const reduce = useReducedMotion()

  const loadTpls = useCallback(() => {
    setItems(null)
    return fetch(`${API}/v2/templates?channel=${channel}`).then(r => r.json()).then(d => { setItems(d.items ?? []); setGov(d.settings ?? null) }).catch(() => setItems([]))
  }, [channel])

  useEffect(() => { if (tab === 'templates') loadTpls() }, [tab, loadTpls])

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = (items ?? []).filter(i => !q || `${i.name} ${i.slug} ${i.category ?? ''}`.toLowerCase().includes(q))
    const map = new Map<string, ListItem[]>()
    for (const it of list) {
      const k = it.category || 'other'
      if (!map.has(k)) map.set(k, [])
      map.get(k)!.push(it)
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, v.sort((a, b) => (a.name || a.slug).localeCompare(b.name || b.slug))] as const)
  }, [items, query])

  // Tab, channel and the open template live in the URL (?tab=&channel=&template=) so links and Back work.
  const ready = useRef(false)
  const fromUrl = useCallback(() => {
    const p = new URLSearchParams(location.search)
    const view = p.get('tab'), c = p.get('channel') as Channel | null, slug = p.get('template')
    const ch = c && CHANNELS.some(x => x.key === c) ? c : 'email'
    setTab(view === 'templates' || view === 'bulk' ? view : 'log')
    setChannel(ch)
    if (view === 'templates' && slug) void open({ slug, channel: ch } as ListItem)
    else setSelected(null)
    // Start writing the URL only after this state has rendered.
    setTimeout(() => { ready.current = true }, 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    fromUrl()
    window.addEventListener('popstate', fromUrl)
    return () => window.removeEventListener('popstate', fromUrl)
  }, [fromUrl])
  const slugInUrl = selected?.slug || opening
  useEffect(() => {
    if (!ready.current) return
    const p = new URLSearchParams()
    if (tab !== 'log') p.set('tab', tab)
    if (tab === 'templates') {
      p.set('channel', channel)
      if (slugInUrl) p.set('template', slugInUrl)
    }
    const url = `${location.pathname}${p.size ? `?${p}` : ''}`
    if (url !== `${location.pathname}${location.search}`) history.pushState(null, '', url)
  }, [tab, channel, slugInUrl])

  async function open(it: ListItem) {
    setOpening(it.slug)
    try {
      const r = await fetch(`${API}/v2/templates/${it.channel}/${encodeURIComponent(it.slug)}`)
      if (r.ok) {
        const d = await r.json()
        setSelected(toEditorTemplate(d))
        setReview(d.review_status ? { status: d.review_status, note: d.review_note ?? null } : null)
      } else showToast(t('messaging.openError'), 'error')
    } finally { setOpening(null) }
  }

  // On a phone the list and the template take turns: the one now shown comes into view, the list at the row that was tapped.
  const editorRef = useRef<HTMLElement>(null)
  const tapped = useRef<HTMLElement | null>(null)
  const editing = !!(selected || opening)
  useEffect(() => {
    if (!window.matchMedia('(max-width: 767.98px)').matches) return
    if (editing) editorRef.current?.scrollIntoView({ block: 'start' })
    else tapped.current?.scrollIntoView({ block: 'center' })
  }, [editing])

  function createNew() {
    setSelected({ slug: '', channel, name: '', subject: '', body: '', blocks_format: channel === 'email' ? 'tiptap' : channel === 'sms' ? 'sms-text' : 'wa-content' })
  }

  async function save(publish: boolean): Promise<EditorTemplate | null> {
    if (!selected) return null
    setSaving(true)
    try {
      const url = selected.id ? `${API}/v2/templates/${selected.id}` : `${API}/v2/templates`
      const r = await fetch(url, { method: selected.id ? 'PUT' : 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...selected, publish }) })
      if (!r.ok) {
        const err = await r.json().catch(() => ({}))
        showToast(t('messaging.saveFailed', { reason: String(err?.message || err?.error || r.status) }), 'error')
        return null
      }
      const raw = await r.json()
      const saved = toEditorTemplate(raw)
      setReview(raw.review_status ? { status: raw.review_status, note: raw.review_note ?? null } : null)
      if (raw.review_status === 'pending') showToast(t('messaging.savedForReview'), 'success')
      setSelected(saved); await loadTpls(); showToast(publish ? t('messaging.published') : t('messaging.draftSaved'), 'success')
      return saved
    } finally { setSaving(false) }
  }

  const customised = (items ?? []).filter(i => i.source === 'tenant').length

  return (
    <div className="space-y-6 max-md:space-y-4">
      <PageHeader
        eyebrow={t('messaging.eyebrow')}
        title={t('messaging.title')}
        description={t('messaging.description')}
        actions={
          <div className="flex min-w-0 flex-row flex-wrap items-center justify-end gap-2">
            <Segmented ariaLabel={t('messaging.sectionsAria')} value={tab} onChange={setTab}
              options={[{ value: 'log', label: t('messaging.tabs.log') }, { value: 'templates', label: t('messaging.tabs.templates') }, { value: 'bulk', label: t('messaging.tabs.bulk') }]} />
            {tab === 'templates' && (
              <Segmented<Channel> ariaLabel={t('messaging.channelLabel')} value={channel} onChange={k => { setChannel(k); setSelected(null); setQuery('') }}
                options={CHANNELS.map(c => ({ value: c.key, label: c.key === 'email' ? t('messaging.email') : c.label, icon: c.icon, count: channel === c.key && items ? items.length : undefined }))} />
            )}
          </div>
        }
      />

      {tab === 'bulk' && <BulkMessages {...props} />}

      {tab === 'log' && (
        <>
        <MessagingHero storeName={storeName} />
        <MessagingStats rows={msgs} balance={props.balance} wallet={props.wallet} />
        <div>
        <Card>
          {msgs === null ? <SandTableLoading columns={MESSAGE_COLUMNS.map(c => t(`messaging.columns.${c}`))} rows={6} edge="-m-6 max-md:-m-4" minWidth="min-w-[720px]" /> : msgs.length === 0 ? (
            <EmptyState bare icon={MessageSquare} title={t('messaging.emptyTitle')} action={{ href: '/dashboard/api-keys', label: t('messaging.createKey') }}>
              {t('messaging.emptyBody')}
            </EmptyState>
          ) : (
            phone ? (
            <ul className="-m-6 max-md:-m-4 divide-y divide-border-default">
              {msgs.map(m => (
                <li key={m.id} className="px-6 max-md:px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-xs [overflow-wrap:anywhere]">{m.to}</p>
                      <p className="mt-0.5 text-xs text-foreground-muted [overflow-wrap:anywhere]"><span className="capitalize">{m.channel === 'email' ? t('messaging.emailCell') : m.channel}</span> · {fmtDate(m.created_at, locale, zone)}{m.template && ` · ${m.template}`}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ${TONE[m.status] ?? 'org-sand'}`}>{m.status in TONE ? t(`messaging.status.${m.status}`) : m.status}</span>
                      <span className="text-sm tabular-nums">{fmt(m.charged_inr)}</span>
                    </div>
                  </div>
                  {m.error && <p className="mt-1 text-[11px] text-[var(--org-burgundy-deep)] [overflow-wrap:anywhere]">{m.error}</p>}
                </li>
              ))}
            </ul>
            ) : (
            <div className="-m-6 max-md:-m-4 overflow-x-auto rounded-2xl max-md:rounded-xl"><table className="w-full text-sm min-w-[720px]"><thead className="org-sand text-foreground-secondary"><tr>{MESSAGE_COLUMNS.map(c => <th key={c} className="px-6 py-2 text-start text-xs font-semibold">{t(`messaging.columns.${c}`)}</th>)}</tr></thead>
              <tbody className="divide-y divide-border-default">{msgs.map(m => <tr key={m.id} className="ecom-hover"><td className="px-6 py-2.5 whitespace-nowrap text-foreground-secondary">{fmtDate(m.created_at, locale, zone)}</td><td className="px-6 py-2.5 capitalize">{m.channel === 'email' ? t('messaging.emailCell') : m.channel}</td><td className="px-6 py-2.5 font-mono text-xs"><span className="block max-w-[16rem] truncate" title={m.to}>{m.to}</span></td><td className="px-6 py-2.5 text-xs"><span className="block max-w-[14rem] truncate" title={m.template ?? undefined}>{m.template ?? '—'}</span></td><td className="px-6 py-2.5"><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ${TONE[m.status] ?? 'org-sand'}`} title={m.error ?? ''}>{m.status in TONE ? t(`messaging.status.${m.status}`) : m.status}</span></td><td className="px-6 py-2.5 tabular-nums">{fmt(m.charged_inr)}</td></tr>)}</tbody></table></div>
            )
          )}
        </Card>
        <Pager page={logPage} hasNext={logNext} onPage={logGo} />
        </div>
        <WidgetArea area="portal.messaging.log.summary" kind="blocks" cols={1} outside className="space-y-6 max-md:space-y-4">
          <DeliveryTimeline key="delivery_timeline" rows={msgs} />
          <LivePrices
            key="prices"
            title={t('messaging.pricesTitle')}
            items={[
              { key: 'whatsapp', label: 'WhatsApp', price: props.prices.whatsapp, icon: MessageCircle },
              { key: 'sms', label: 'SMS*', price: props.prices.sms, icon: MessageSquare },
              { key: 'email', label: t('site.api.email'), price: props.prices.email, icon: Mail },
              { key: 'media', label: t('site.api.imageHosting'), price: props.prices.media, icon: ImageIcon },
            ]}
            notes={[t('site.api.perSendNote'), t('site.api.smsNote')]}
          />
        </WidgetArea>
        </>
      )}

      {tab === 'templates' && (
        <>

          <div className="grid grid-cols-1 md:grid-cols-[300px_minmax(0,1fr)] gap-6 max-md:gap-4 items-start">
            <aside className={`rounded-2xl max-md:rounded-xl border border-border-default bg-surface-elevated overflow-hidden md:sticky md:top-6 ${editing ? 'max-md:hidden' : ''}`}>
              <div className="flex items-center gap-2 p-3 border-b border-border-default">
                <div className="relative min-w-0 flex-1">
                  <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-foreground-muted" />
                  <input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('messaging.filterPlaceholder')} className={`w-full bg-surface ps-9 pe-3 py-2 max-md:h-control text-sm text-foreground ${fieldCls}`} />
                </div>
                {canEdit && <button onClick={createNew} title={t('messaging.newTemplate')} aria-label={t('messaging.newTemplate')} className={`ecom-accent-bg ecom-control inline-flex aspect-square shrink-0 items-center justify-center rounded-full text-white ${focusRing}`}><Plus className="w-4 h-4" /></button>}
              </div>
              <div className="max-h-[calc(100vh-320px)] overflow-y-auto overscroll-contain">
                {items === null && Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="px-4 py-3 border-b border-border-default">
                    <Sk className="h-3.5 w-2/3 mb-2" />
                    <Sk className="h-3 w-1/3" />
                  </div>
                ))}
                {items !== null && grouped.length === 0 && (
                  <div className="p-8 text-center">
                    <p className="text-sm font-medium">{query ? t('messaging.noMatch') : t('messaging.noTemplates')}</p>
                    <p className="text-xs text-foreground-muted mt-1">{query ? t('messaging.tryFilter') : canEdit ? t('messaging.createFirst') : t('messaging.managed')}</p>
                    {query ? (
                      <button type="button" onClick={() => setQuery('')} className={`mt-4 ${secondaryBtn}`}>{t('messaging.clearFilter')}</button>
                    ) : canEdit && (
                      <button type="button" onClick={createNew} className={`mt-4 ${secondaryBtn}`}><Plus className="w-4 h-4" /> {t('messaging.newTemplate')}</button>
                    )}
                  </div>
                )}
                {grouped.map(([cat, list]) => (
                  <div key={cat}>
                    <div className="sticky top-0 z-10 px-4 py-1.5 text-[11px] font-semibold text-foreground-muted org-chrome border-y border-border-default">{cat === 'other' ? t('messaging.otherCategory') : cat}</div>
                    <ul className="space-y-2 p-2">
                      {list.map((it, i) => {
                        const active = selected?.slug === it.slug && selected.channel === it.channel
                        return (
                          <motion.li key={it.id} initial={reduce ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.4, delay: Math.min(i, 8) * 0.06, ease: [0.2, 0.7, 0.2, 1] }}>
                            <button
                              onClick={e => {
                                tapped.current = e.currentTarget
                                void open(it)
                              }}
                              aria-current={active || undefined}
                              className={`w-full rounded-xl border border-border-default px-3 py-3 text-start ${focusRing} ${active ? currentRowCls : 'ecom-lift ecom-hover bg-surface'}`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="min-w-0 text-sm font-medium truncate">{it.name || it.slug}</span>
                                <span className="flex shrink-0 items-center gap-1">
                                  <PlayButton className="-my-1" onClick={() => setPlay({ kind: 'message', channel: it.channel, slug: it.slug, name: it.name })} />
                                  {opening === it.slug
                                    ? <span className="h-3 w-3 shrink-0 rounded-full border-2 border-[var(--org-terracotta)] border-t-transparent animate-spin" />
                                    : <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${it.source === 'tenant' ? 'org-peach org-brown' : 'org-sand text-foreground-muted'}`}>{it.source === 'tenant' ? t('messaging.customised') : t('messaging.standard')}</span>}
                                </span>
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-foreground-muted">
                                <code className="min-w-0 max-w-full truncate"><Ltr>{it.slug}</Ltr></code>
                                {it.source === 'tenant' && it.review_status && it.review_status !== 'approved' && (
                                  <span className={`rounded-full px-1.5 text-[10px] font-medium ${it.review_status === 'rejected' ? BAD : 'org-peach org-brown'}`}>{it.review_status === 'pending' ? t('messaging.inReview') : t('messaging.changesRejected')}</span>
                                )}
                                {it.channel === 'whatsapp' && ([['Twilio', it.approval_status], ['AWS', it.aws_approval_status]] as const).map(([label, st]) => st && (
                                  <span key={label} className={`rounded-full px-1.5 text-[10px] font-medium ${WA_TONE[st] ?? 'org-sand'}`}>{label} {st}</span>
                                ))}
                              </div>
                            </button>
                          </motion.li>
                        )
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </aside>

            <section ref={editorRef} className={`min-w-0 scroll-mt-20 ${editing ? '' : 'max-md:hidden'}`}>
              {selected && (
                <button type="button" onClick={() => setSelected(null)} className={`relative hit-44 mb-3 inline-flex items-center gap-1 text-xs text-foreground-muted hover:text-foreground md:hidden ${focusRing}`}>
                  <ChevronLeft aria-hidden className="h-3.5 w-3.5" /> {t('messaging.tabs.templates')}
                </button>
              )}
              {!selected && !opening && (
                <Card>
                  <div className="py-12 text-center">
                    <p className="text-sm font-medium">{t('messaging.selectTitle')}</p>
                    <p className="text-xs text-foreground-muted mt-1">{t('messaging.selectBody')}</p>
                  </div>
                </Card>
              )}
              {opening && !selected && <Card><SkeletonRows rows={6} cols={2} /></Card>}
              {selected && !canEdit && (
                <p className="mb-4 rounded-xl org-sand px-4 py-3 text-sm">{t('messaging.managedBanner')}</p>
              )}
              {selected && canEdit && review?.status === 'pending' && (
                <p className="mb-4 rounded-xl org-peach px-4 py-3 text-sm">{t.rich('messaging.inReviewNote', { b: chunks => <strong>{chunks}</strong> })}</p>
              )}
              {selected && canEdit && review?.status === 'rejected' && (
                <p className={`mb-4 rounded-xl px-4 py-3 text-sm [overflow-wrap:anywhere] ${BAD}`}>{t.rich('messaging.rejectedNote', { b: chunks => <strong>{chunks}</strong>, note: review.note ?? '' })}</p>
              )}
              {selected && (
                <Card>
                  {selected.id && (
                    <div className="-mt-2 mb-3 flex items-center justify-end">
                      <button type="button" onClick={() => setPlay({ kind: 'message', channel: selected.channel, slug: selected.slug, name: selected.name })}
                        title={t('messaging.testLive')} aria-label={t('messaging.testLive')} className="inline-flex min-h-11 max-md:min-h-control max-w-full items-center gap-1.5 rounded-full border border-border-default px-4 text-xs font-semibold ecom-hover ecom-focus">
                        <Play className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">{t('messaging.testLive')}</span>
                      </button>
                    </div>
                  )}
                  <fieldset disabled={!canEdit} className="min-w-0">
                  {!selected.id && (
                    <label className="block mb-4">
                      <span className="block text-xs text-foreground-muted">{t('messaging.slugLabel')}</span>
                      <input className={`mt-1 w-full bg-surface px-3 py-2 max-md:h-control text-sm ${fieldCls}`} value={selected.slug} onChange={e => setSelected({ ...selected, slug: e.target.value })} />
                    </label>
                  )}
                  <TemplateEditor
                    value={selected}
                    apiBase={`${API}/v2/templates`}
                    assetsBase="/api/ecom/messaging/assets/upload"
                    shortLinksBase={`${API}/short-links`}
                    onChange={setSelected}
                    onSave={save}
                    saving={saving}
                    aiEndpoint={ECOM_ENRICH_ENDPOINT}
                    canUseScenarioFill={canEdit}
                    isPlatformLibrary={false}
                    tenantContext={{ storeName: storeName || t('messaging.thisStore') }}
                    scenarioFillTheme="ecom"
                    scenarioFillEndpoint={ECOM_SCENARIO_ENDPOINT}
                    canResetToPlatform={canEdit}
                  />
                  </fieldset>
                </Card>
              )}
            </section>
          </div>
        </>
      )}
      {play && <PlayDialog target={play} prices={props.prices} onClose={() => setPlay(null)} />}
    </div>
  )
}

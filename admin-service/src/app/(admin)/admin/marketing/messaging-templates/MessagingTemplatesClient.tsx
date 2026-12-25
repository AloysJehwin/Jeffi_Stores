'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { ChevronLeft, Library, Plus } from 'lucide-react'
import { Tabs, TabAction } from '@/components/admin/channels/ui'
import TemplateEditor, {
  toEditorTemplate,
  type Channel,
  type EditorTemplate,
} from '@/components/admin/messaging-templates/TemplateEditor'
import WaLibraryPanel from '@/components/admin/messaging-templates/WaLibraryPanel'
import { ListBusy, PageHeader, fieldInputCls, useListNav } from '@/components/admin/kit'
import { badgeCls } from '@/components/admin/kit/tones'
import { EMBEDDED_PAGE_SIZE, Pager, usePagedRows } from '@/components/admin/kit/pager'
import { Sk } from '@/components/admin/kit/skeleton'
import { useMessagingChannels } from '@/hooks/useStoreFlags'
import { PAGES, pagesOf, scenarioOf } from '@/lib/messaging/placements'
import Ltr from '@/components/ui/Ltr'

const CHANNELS: Channel[] = ['email', 'sms', 'whatsapp']
const API = '/api/admin/messaging-templates'

type ListItem = {
  id: string
  slug: string
  channel: Channel
  name: string
  category?: string | null
  status?: string
  approval_status?: string | null
  // The store's own Meta status, when it sends on its own number; wins over approval_status.
  meta_status?: string | null
  source?: 'tenant' | 'platform'
  standard?: boolean
  updated_at?: string
  tags?: string[]
}

type T = ReturnType<typeof useTranslations>

// Where the template is offered ("Show on"), e.g. "Order page · Processing delay".
const showOn = (t: T, tags?: string[]) =>
  pagesOf(tags).map(p => {
    const s = p === 'order' ? scenarioOf('order', tags) : null
    const page = t.has(`messagingTemplates.page.${p}`) ? t(`messagingTemplates.page.${p}`) : PAGES[p].label
    const scenario = s && (t.has(`messagingTemplates.scenario.${s.id}`) ? t(`messagingTemplates.scenario.${s.id}`) : s.label)
    return [page, scenario].filter(Boolean).join(' · ')
  })

const approval = (i: ListItem) => i.meta_status ?? i.approval_status

const isStandard = (i: { standard?: boolean; source?: string }) => i.standard ?? i.source !== 'tenant'

function parseChannel(v: string | null, shown: Channel[]): Channel {
  return (shown as string[]).includes(v || '') ? (v as Channel) : 'email'
}

export default function MessagingTemplatesClient() {
  const t = useTranslations('admin.marketing')
  const router = useRouter()
  const { replace: listReplace } = useListNav()
  const sp = useSearchParams()

  // Site Controls' switches: an off channel has no tab, and ?channel= for it falls back to email.
  const on = useMessagingChannels()
  const shown = CHANNELS.filter(c => c === 'email' || on[c])
  const channel = parseChannel(sp.get('channel'), shown)
  const slug = sp.get('slug') // deep-link target slug
  const q = sp.get('q') ?? ''

  const [items, setItems] = useState<ListItem[]>([])
  const [selected, setSelected] = useState<EditorTemplate | null>(null)
  // The open template is a standard: read-only, with "Make my own copy".
  const [selectedStandard, setSelectedStandard] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [query, setQuery] = useState(q)
  const { showToast } = useToast()

  // list: a channel switch, which reloads the list (the list dims until it lands).
  const updateUrl = useCallback(
    (patch: Record<string, string | null>, list = false) => {
      const next = new URLSearchParams(sp.toString())
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === '') next.delete(k)
        else next.set(k, v)
      }
      if (list) listReplace(`?${next.toString()}`, { scroll: false })
      else router.replace(`?${next.toString()}`, { scroll: false })
    },
    [router, listReplace, sp]
  )

  // Only the latest load lands (a quick channel switch drops the older answer).
  const loadSeq = useRef(0)
  const load = useCallback(async (quiet = false) => {
    const n = ++loadSeq.current
    if (!quiet) setLoading(true)
    try {
      const res = await fetch(`${API}?channel=${channel}`)
      if (res.ok) {
        const data = await res.json()
        if (n === loadSeq.current) setItems(data.items ?? [])
      }
    } catch {
      /* the list shown stays */
    } finally {
      if (n === loadSeq.current) setLoading(false)
    }
  }, [channel])

  useEffect(() => {
    load()
  }, [load])
  useLiveRefresh(() => {
    if (!loading) void load(true)
  })

  // Deep-link: when a slug is in the URL, auto-open the matching template.
  useEffect(() => {
    if (!slug) return
    if (selected?.slug === slug && selected.channel === channel) return
    fetch(`${API}/${channel}/${encodeURIComponent(slug)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(tpl => {
        if (tpl) {
          setSelected(toEditorTemplate(tpl))
          setSelectedStandard(isStandard(tpl))
        }
      })
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, channel])

  async function open(it: ListItem) {
    updateUrl({ slug: it.slug })
  }

  function createNew() {
    setSelectedStandard(false)
    setSelected({
      slug: '',
      channel,
      name: '',
      subject: '',
      body: '',
      blocks_format: channel === 'email' ? 'tiptap' : channel === 'sms' ? 'sms-text' : 'wa-content',
    })
    updateUrl({ slug: null })
  }

  // A new, unsaved template with the standard's content; the store sets its slug and name.
  function makeCopy() {
    if (!selected) return
    setSelected({
      ...selected,
      id: undefined,
      slug: '',
      name: `${selected.name || selected.slug} (copy)`,
      approval_status: null,
      approval_reason: null,
      needs_resubmission: false,
      dlt_template_id: null,
    })
    setSelectedStandard(false)
    updateUrl({ slug: null })
  }

  // Below lg the list and the editor show one at a time: bring the editor's top into view when a template opens.
  const editorRef = useRef<HTMLElement>(null)
  const editing = !!selected
  useEffect(() => {
    if (editing && window.matchMedia('(max-width: 1023.98px)').matches) editorRef.current?.scrollIntoView({ block: 'start' })
  }, [editing])

  function closeEditor() {
    setSelected(null)
    setSelectedStandard(false)
    updateUrl({ slug: null })
  }

  async function save(publish: boolean): Promise<EditorTemplate | null> {
    if (!selected) return null
    setSaving(true)
    try {
      const body = { ...selected, publish }
      const url = selected.id ? `${API}/${selected.id}` : API
      const method = selected.id ? 'PUT' : 'POST'
      const res = await fetch(url, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (res.ok) {
        const raw = await res.json()
        const saved = toEditorTemplate(raw)
        setSelected(saved)
        setSelectedStandard(isStandard(raw))
        showToast(publish ? t('messagingTemplates.toast.published') : t('messagingTemplates.toast.draftSaved'), 'success')
        if (saved.slug) updateUrl({ slug: saved.slug })
        await load(true)
        return saved
      } else {
        const err = await res.json().catch(() => ({}))
        showToast(
          err?.error === 'standard_template'
            ? err.message || t('messagingTemplates.toast.standardRefused')
            : t('messagingTemplates.toast.saveFailed', { reason: String(err?.message || err?.error || res.status) }),
          'error'
        )
        return null
      }
    } finally {
      setSaving(false)
    }
  }

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return items
    return items.filter(
      i =>
        (i.name || '').toLowerCase().includes(needle) ||
        i.slug.toLowerCase().includes(needle) ||
        (i.category || '').toLowerCase().includes(needle)
    )
  }, [items, query])

  // Ten at a time, in category order so a category's templates sit on consecutive pages.
  const ordered = useMemo(
    () => [...filtered].sort((a, b) => (a.category || 'uncategorised').localeCompare(b.category || 'uncategorised')),
    [filtered]
  )
  const paged = usePagedRows(ordered, EMBEDDED_PAGE_SIZE, `${channel}|${query}`)
  const grouped = useMemo(() => {
    const map = new Map<string, ListItem[]>()
    for (const it of paged.shown) {
      const key = it.category || 'uncategorised'
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(it)
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [paged.shown])

  const INPUT = fieldInputCls
  const counts = useMemo(
    () => ({
      tenant: items.filter(i => !isStandard(i)).length,
      platform: items.filter(isStandard).length,
    }),
    [items]
  )
  const canUseScenarioFill = useCanWrite('templates')
  return (
    <div className="p-4 sm:p-6 animate-fade-in">
      <div className="mb-5">
        <PageHeader
          title={t('messagingTemplates.title')}
          description={t('messagingTemplates.description', {
            channels: shown.map(c => (c === 'email' ? t('messagingTemplates.emailWord') : t(`messaging.channels.${c}`))).join(' / '),
          })}
        />
      </div>

      <div data-tour="templates.tabs" className="mb-5">
        <Tabs
          tabs={shown.map(c => ({
            id: c,
            label: (
              <>
                {t(`messaging.channels.${c}`)}
                {channel === c && !loading && (
                  <span className="ms-1 text-xs text-foreground-muted tabular-nums">{items.length}</span>
                )}
              </>
            ),
          }))}
          value={channel}
          onChange={c => {
            updateUrl({ channel: c, slug: null }, true)
            setSelected(null)
            setLibraryOpen(false)
          }}
          actions={
            <>
              {!loading && items.length > 0 && (
                <span className="hidden sm:inline me-2 text-xs text-foreground-muted whitespace-nowrap">
                  {t('messagingTemplates.counts', { yours: counts.tenant, standard: counts.platform })}
                </span>
              )}
              {channel === 'whatsapp' && canUseScenarioFill && (
                <TabAction onClick={() => setLibraryOpen(o => !o)} icon={<Library className="w-4 h-4" />} label={t('messagingTemplates.libraryAction')} />
              )}
              <TabAction onClick={createNew} icon={<Plus className="w-4 h-4" />} label={t('messagingTemplates.newTemplate')} tour="templates.new" />
            </>
          }
        />
      </div>

      {libraryOpen && channel === 'whatsapp' && canUseScenarioFill ? (
        <WaLibraryPanel api="/api/admin/messaging-templates/wa/library" onChanged={() => load(true)} onClose={() => setLibraryOpen(false)} />
      ) : (
      /* Desktop: the list and the editor scroll separately; the offset is the page header and tabs above. */
      <div
        className="admin-split grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-5 max-md:gap-4 items-start"
        style={{ '--admin-split-offset': '15.5rem' } as React.CSSProperties}
      >
        <aside className={`bg-surface-elevated rounded-xl border border-border-default overflow-hidden lg:flex lg:flex-col lg:max-h-full ${selected ? 'max-lg:hidden' : ''}`}>
          <div data-tour="templates.filter" className="p-3 border-b border-border-default">
            <input
              className={INPUT}
              placeholder={t('messagingTemplates.filterPlaceholder')}
              value={query}
              onChange={e => {
                setQuery(e.target.value)
                updateUrl({ q: e.target.value || null })
              }}
            />
          </div>
          <div data-tour="templates.list" className="admin-pane">
            <ListBusy busy={loading} dim={!loading}>
            {loading &&
              Array.from({ length: EMBEDDED_PAGE_SIZE }).map((_, i) => (
                <div key={i} className="space-y-2 border-b border-border-default px-4 py-3">
                  <Sk className="h-3.5 w-2/3" />
                  <Sk className="h-3 w-1/3" />
                </div>
              ))}
            {!loading && filtered.length === 0 && (
              <div className="p-8 text-center">
                <p className="text-sm font-medium text-foreground">{t('messagingTemplates.noMatch')}</p>
                <p className="text-xs text-foreground-muted mt-1">
                  {query ? t('messagingTemplates.tryFilter') : t('messagingTemplates.createOne')}
                </p>
              </div>
            )}
            {!loading &&
              grouped.map(([cat, list]) => (
                <div key={cat}>
                  <div className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-foreground-muted bg-surface-secondary border-y border-border-default">
                    {cat === 'uncategorised' ? t('messagingTemplates.uncategorised') : cat}
                  </div>
                  <ul>
                    {list.map(it => {
                      const active = selected?.slug === it.slug && selected.channel === channel
                      return (
                        <li key={it.id}>
                          <button
                            onClick={() => open(it)}
                            className={`w-full text-start px-4 py-3 border-s-2 border-b border-b-border-default transition-colors ${
                              active
                                ? 'border-s-accent-500 bg-surface-secondary'
                                : 'border-s-transparent hover:bg-surface-secondary/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-sm text-foreground truncate" title={it.name || it.slug}>{it.name || it.slug}</span>
                              {isStandard(it) ? (
                                <span className={`shrink-0 ${badgeCls('muted')}`}>
                                  {t('messagingTemplates.standard')}
                                </span>
                              ) : (
                                <span className="shrink-0 inline-block px-1.5 py-0.5 rounded text-[11px] font-medium bg-accent-500/10 text-accent-600">
                                  {t('messagingTemplates.yours')}
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-1 items-center text-xs text-foreground-muted">
                              <code className="min-w-0 truncate" title={it.slug}><Ltr>{it.slug}</Ltr></code>
                              {showOn(t, it.tags).map(l => (
                                <span key={l} className="shrink-0 px-1.5 rounded text-[10px] font-medium bg-sky-500/10 text-sky-700 dark:text-sky-400">
                                  {l}
                                </span>
                              ))}
                              {it.channel === 'whatsapp' && approval(it) && (
                                <span
                                  className={badgeCls(
                                    approval(it) === 'approved' ? 'green' : approval(it) === 'rejected' ? 'red' : 'amber'
                                  )}
                                >
                                  {approval(it)}
                                </span>
                              )}
                            </div>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}
            </ListBusy>
          </div>
          {!loading && <Pager className="px-3 pb-3" control={paged.pager} noun={t('messagingTemplates.noun')} />}
        </aside>

        <section ref={editorRef} data-tour="templates.editor" className={`admin-pane min-w-0 scroll-mt-4 lg:max-h-full bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5 ${selected ? '' : 'max-lg:hidden'}`}>
          {!selected && (
            <div className="py-16 text-center">
              <p className="text-sm font-medium text-foreground">{t('messagingTemplates.selectTitle')}</p>
              <p className="text-xs text-foreground-muted mt-1">{t('messagingTemplates.selectHint')}</p>
            </div>
          )}
          {selected && (
            <>
              <button type="button" onClick={closeEditor} className="relative hit-44 -mt-1 mb-3 inline-flex items-center gap-1 text-xs text-foreground-muted hover:text-foreground lg:hidden">
                <ChevronLeft aria-hidden className="h-3.5 w-3.5" /> {t('messagingTemplates.title')}
              </button>
              <div className="min-w-0 mb-5">
                <div className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">
                  {t(`messaging.channels.${selected.channel}`)}
                </div>
                <div className="font-semibold text-lg text-foreground truncate" title={selected.name || selected.slug || undefined}>
                  {selected.name || selected.slug || t('messagingTemplates.newTemplate')}
                </div>
              </div>
              {!selected.id && !selectedStandard && (
                <div className="mb-5">
                  <label className="block text-sm font-semibold uppercase tracking-wide text-foreground-secondary mb-1.5">
                    {t('messagingTemplates.slug')}
                  </label>
                  <input
                    className={INPUT}
                    placeholder={t('messagingTemplates.slugPlaceholder')}
                    value={selected.slug}
                    onChange={e => setSelected({ ...selected, slug: e.target.value })}
                  />
                  <p className="text-xs text-foreground-muted mt-1">
                    {t('messagingTemplates.slugHint')}
                  </p>
                </div>
              )}
              <TemplateEditor
                value={selected}
                apiBase={API}
                onChange={setSelected}
                onSave={save}
                saving={saving}
                onCancel={closeEditor}
                apiNote={t('messagingTemplates.apiNote')}
                canUseScenarioFill={canUseScenarioFill}
                tenantContext={{ storeName: 'This store' }}
                canResetToPlatform={false}
                metaActions={on.whatsapp}
                readOnly={selectedStandard}
                banner={
                  selectedStandard ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-default bg-surface-secondary px-3 py-2 text-sm text-foreground-secondary">
                      <span>{t('messagingTemplates.standardBanner')}</span>
                      <button
                        type="button"
                        onClick={makeCopy}
                        className="rounded-lg border border-border-default px-3 h-control whitespace-nowrap text-sm font-medium text-foreground hover:bg-surface-secondary"
                      >
                        {t('messagingTemplates.makeCopy')}
                      </button>
                    </div>
                  ) : undefined
                }
              />
            </>
          )}
        </section>
      </div>
      )}
    </div>
  )
}

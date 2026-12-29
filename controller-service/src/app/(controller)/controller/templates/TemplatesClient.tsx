'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ChevronLeft, Library, Plus, Send } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import AdminSelect from '@/components/admin/AdminSelect'
import { Tabs, TabAction, inputCls } from '@/components/admin/kit'
import { ListBusy, useListNav } from '@/components/admin/kit/list-busy'
import { EMBEDDED_PAGE_SIZE, Pager, usePagedRows } from '@/components/admin/kit/pager'
import { Sk } from '@/components/admin/kit/skeleton'
import { badgeCls, type Tone } from '@/components/admin/kit/tones'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import WaLibraryPanel from '@/components/admin/messaging-templates/WaLibraryPanel'
import TemplateEditor, {
  toEditorTemplate,
  type Channel,
  type EditorTemplate,
} from '@/components/admin/messaging-templates/TemplateEditor'
import StoresSwitch, { inStores } from './_components/StoresSwitch'
import SubmitAllDialog from './_components/SubmitAllDialog'

const CHANNELS: Channel[] = ['email', 'sms', 'whatsapp']
const API = '/api/admin/ecom/templates'

// i18n-keys: controller.console.messageTemplates.channel.*
// i18n-keys: controller.console.messageTemplates.show.*
// i18n-keys: controller.console.messageTemplates.noneIn.*
// i18n-keys: controller.console.messageTemplates.approval.*

type ListItem = {
  id: string
  slug: string
  channel: Channel
  name: string
  category?: string | null
  approval_status?: string | null
  aws_approval_status?: string | null
  /** Published to the stores; the others are the controller's own. */
  in_stores?: boolean
}

const parseChannel = (v: string | null): Channel => (CHANNELS as string[]).includes(v || '') ? (v as Channel) : 'email'

const APPROVAL_TONE: Record<string, Tone> = { approved: 'green', rejected: 'red', unsubmitted: 'muted' }

// Never sent to Meta on either provider.
const unsubmitted = (i: ListItem) => i.channel === 'whatsapp' && [i.approval_status, i.aws_approval_status].every(s => !s || s === 'unsubmitted')

const SHOW = {
  all: () => true,
  stores: inStores,
  controller: (i: ListItem) => !inStores(i),
  unsubmitted,
}
type Show = keyof typeof SHOW
const parseShow = (v: string | null, channel: Channel): Show =>
  v === 'stores' || v === 'controller' || (v === 'unsubmitted' && channel === 'whatsapp') ? v : 'all'

export default function TemplatesClient() {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const channelText = (c: Channel) => t(`messageTemplates.channel.${c}`)
  const approvalText = (s: string) => (t.has(`messageTemplates.approval.${s}`) ? t(`messageTemplates.approval.${s}`) : s)
  const router = useRouter()
  // A channel switch dims the list until the new URL commits.
  const { replace: tabReplace, pending: tabPending } = useListNav()
  const sp = useSearchParams()
  const channel = parseChannel(sp.get('channel'))
  const slug = sp.get('slug')
  const q = sp.get('q') ?? ''
  const show = parseShow(sp.get('show'), channel)

  const [items, setItems] = useState<ListItem[]>([])
  const [selected, setSelected] = useState<EditorTemplate | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [query, setQuery] = useState(q)
  const [submitOpen, setSubmitOpen] = useState(false)
  const { showToast } = useToast()
  const canWrite = useCanWrite('templates')

  const updateUrl = useCallback(
    (patch: Record<string, string | null>, tab = false) => {
      const next = new URLSearchParams(sp.toString())
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === '') next.delete(k)
        else next.set(k, v)
      }
      if (tab) tabReplace(`?${next.toString()}`, { scroll: false })
      else router.replace(`?${next.toString()}`, { scroll: false })
    },
    [router, sp, tabReplace]
  )

  // Only the latest request lands: a fast second channel switch never shows the first one's list.
  const seq = useRef(0)
  // Quiet (after a save, a live refresh): no skeleton, and a failed answer keeps the list.
  const load = useCallback(async (quiet = false) => {
    const id = ++seq.current
    if (!quiet) {
      setLoading(true)
      setFailed(false)
    }
    try {
      const res = await fetch(`${API}?channel=${channel}`)
      if (!res.ok) throw new Error(String(res.status))
      const data = await res.json()
      if (id === seq.current) {
        setItems(data.items ?? [])
        setFailed(false)
      }
    } catch {
      if (id !== seq.current || quiet) return
      setItems([])
      setFailed(true)
    } finally {
      if (id === seq.current) setLoading(false)
    }
  }, [channel])

  useEffect(() => {
    load()
  }, [load])
  useLiveRefresh(() => {
    if (!loading) void load(true)
  })

  // Deep link: a slug in the URL opens that template.
  useEffect(() => {
    if (!slug) return
    if (selected?.slug === slug && selected.channel === channel) return
    fetch(`${API}/${channel}/${encodeURIComponent(slug)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(row => {
        if (row) setSelected(toEditorTemplate(row))
      })
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, channel])

  // Below lg the list and the template take turns: the one now shown comes into view, the list at the row that was tapped.
  const editorRef = useRef<HTMLElement>(null)
  const tapped = useRef<HTMLElement | null>(null)
  const editing = !!selected
  useEffect(() => {
    if (!window.matchMedia('(max-width: 1023.98px)').matches) return
    if (editing) editorRef.current?.scrollIntoView({ block: 'start' })
    else tapped.current?.scrollIntoView({ block: 'center' })
  }, [editing])

  function createNew() {
    setSelected({
      slug: '',
      channel,
      name: '',
      subject: '',
      body: '',
      blocks_format: channel === 'email' ? 'tiptap' : channel === 'sms' ? 'sms-text' : 'wa-content',
      in_stores: false,
    })
    updateUrl({ slug: null })
  }

  function closeEditor() {
    setSelected(null)
    updateUrl({ slug: null })
  }

  async function save(publish: boolean): Promise<EditorTemplate | null> {
    if (!selected) return null
    setSaving(true)
    try {
      const res = await fetch(selected.id ? `${API}/${selected.id}` : API, {
        method: selected.id ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...selected, publish }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        showToast(t('messageTemplates.saveFailed', { reason: String(err?.message || err?.error || res.status) }), 'error')
        return null
      }
      const saved = toEditorTemplate(await res.json())
      setSelected(saved)
      showToast(t(!publish ? 'messageTemplates.draftSaved' : inStores(saved) ? 'messageTemplates.published' : 'messageTemplates.savedOwn'), 'success')
      if (saved.slug) updateUrl({ slug: saved.slug })
      await load(true)
      return saved
    } finally {
      setSaving(false)
    }
  }

  // Edits on screen stay.
  function marked(id: string | undefined, on: boolean) {
    setSelected(cur => (cur && cur.id === id ? { ...cur, in_stores: on } : cur))
    if (id) setItems(cur => cur.map(i => (i.id === id ? { ...i, in_stores: on } : i)))
  }

  const pending = useMemo(() => items.filter(unsubmitted), [items])

  const ordered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const base = items.filter(SHOW[show])
    const hit = needle
      ? base.filter(
          i =>
            (i.name || '').toLowerCase().includes(needle) ||
            i.slug.toLowerCase().includes(needle) ||
            (i.category || '').toLowerCase().includes(needle)
        )
      : base
    return [...hit].sort((a, b) => (a.category || 'uncategorised').localeCompare(b.category || 'uncategorised'))
  }, [items, query, show])
  const paged = usePagedRows(ordered, EMBEDDED_PAGE_SIZE, `${channel}|${query}|${show}`)
  const grouped = useMemo(() => {
    const map = new Map<string, ListItem[]>()
    for (const it of paged.shown) {
      const key = it.category || 'uncategorised'
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(it)
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [paged.shown])

  return (
    <div className="space-y-5 max-md:space-y-4">
      <Tabs
        tabs={CHANNELS.map(c => ({
          id: c,
          label: (
            <>
              {channelText(c)}
              {channel === c && !loading && !failed && (
                <span className="ms-1 text-xs text-foreground-muted tabular-nums">{items.length}</span>
              )}
            </>
          ),
        }))}
        value={channel}
        onChange={c => {
          updateUrl({ channel: c, slug: null, show: null }, true)
          setSelected(null)
          setLibraryOpen(false)
        }}
        actions={
          canWrite ? (
            <>
              {channel === 'whatsapp' && (
                <TabAction onClick={() => setLibraryOpen(o => !o)} icon={<Library className="w-4 h-4" />} label={t('messageTemplates.libraryAction')} />
              )}
              <TabAction onClick={createNew} icon={<Plus className="w-4 h-4" />} label={t('messageTemplates.newTemplate')} />
            </>
          ) : undefined
        }
      />

      {libraryOpen && channel === 'whatsapp' && canWrite ? (
        <WaLibraryPanel
          api="/api/admin/ecom/templates/wa/library"
          onChanged={() => load(true)}
          onClose={() => setLibraryOpen(false)}
          note={t('messageTemplates.libraryNote')}
        />
      ) : (
      <div className="grid grid-cols-1 items-start gap-5 max-md:gap-4 lg:grid-cols-[320px_1fr]">
        <aside className={`overflow-hidden rounded-xl border border-border-default bg-surface-elevated ${editing ? 'max-lg:hidden' : ''}`}>
          <div className="space-y-2 border-b border-border-default p-3">
            <div className="flex items-center gap-2">
              <input
                className={`${inputCls} min-w-0 flex-1`}
                aria-label={t('messageTemplates.filter')}
                placeholder={t('messageTemplates.filterPlaceholder')}
                value={query}
                onChange={e => {
                  setQuery(e.target.value)
                  updateUrl({ q: e.target.value || null })
                }}
              />
              {channel === 'whatsapp' && canWrite && pending.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSubmitOpen(true)}
                  aria-label={t('messageTemplates.submitAll.action')}
                  title={t('messageTemplates.submitAll.action')}
                  className="control-md control-icon shrink-0 border border-border-default text-foreground-secondary hover:bg-surface-secondary hover:text-foreground"
                >
                  <Send className="h-4 w-4" />
                </button>
              )}
            </div>
            <AdminSelect
              ariaLabel={t('messageTemplates.show.label')}
              sm
              value={show}
              onChange={v => updateUrl({ show: v === 'all' ? null : v })}
              options={(['all', 'stores', 'controller', ...(channel === 'whatsapp' ? (['unsubmitted'] as const) : [])] as const).map(v => ({
                value: v,
                label: t(`messageTemplates.show.${v}`, { count: items.filter(SHOW[v]).length }),
              }))}
            />
          </div>
          <ListBusy busy={tabPending || loading} dim={!loading} nav={false}>
            {loading &&
              Array.from({ length: EMBEDDED_PAGE_SIZE }).map((_, i) => (
                <div key={i} className="space-y-2 border-b border-border-default px-4 py-3">
                  <Sk className="h-3.5 w-2/3" />
                  <Sk className="h-3 w-1/3" />
                </div>
              ))}
            {!loading && failed && (
              <div className="p-8 text-center">
                <p className="text-sm font-medium text-foreground">{t('messageTemplates.loadFailed')}</p>
                <button
                  type="button"
                  onClick={() => load()}
                  className="mt-2 text-xs font-medium text-accent-600 hover:text-accent-700 max-md:relative max-md:hit-44"
                >
                  {tc('actions.retry')}
                </button>
              </div>
            )}
            {!loading && !failed && ordered.length === 0 && (
              <div className="p-8 text-center">
                <p className="text-sm font-medium text-foreground">
                  {query
                    ? t('messageTemplates.noMatch')
                    : show === 'unsubmitted'
                      ? t('messageTemplates.allSubmitted')
                      : t(show === 'all' || !items.length ? 'messageTemplates.noneYet' : `messageTemplates.noneIn.${show}`, { channel: channelText(channel) })}
                </p>
                <p className="mt-1 text-xs text-foreground-muted">
                  {query ? t('messageTemplates.tryFilter') : canWrite && show === 'all' ? t('messageTemplates.createOne') : ''}
                </p>
              </div>
            )}
            {!loading &&
              grouped.map(([cat, list]) => (
                <div key={cat}>
                  <div className="border-y border-border-default bg-surface-secondary px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">
                    {cat === 'uncategorised' ? t('messageTemplates.uncategorised') : cat}
                  </div>
                  <ul>
                    {list.map(it => {
                      const active = selected?.slug === it.slug && selected.channel === channel
                      return (
                        <li key={it.id}>
                          <button
                            type="button"
                            onClick={e => {
                              tapped.current = e.currentTarget
                              updateUrl({ slug: it.slug })
                            }}
                            className={`w-full border-b border-s-2 border-b-border-default px-4 py-3 text-start transition-colors ${
                              active
                                ? 'border-s-accent-500 bg-surface-secondary'
                                : 'border-s-transparent hover:bg-surface-secondary'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <span className="min-w-0 truncate text-sm font-medium text-foreground" title={it.name || it.slug}>{it.name || it.slug}</span>
                              {!inStores(it) && <span className={`${badgeCls('muted')} ms-auto shrink-0`}>{t('messageTemplates.inStores.no')}</span>}
                            </div>
                            <div className="mt-0.5 flex items-center gap-2 text-xs text-foreground-muted">
                              <code dir="ltr" className="truncate" title={it.slug}>{it.slug}</code>
                              {it.channel === 'whatsapp' &&
                                ([['TW', it.approval_status], ['AWS', it.aws_approval_status]] as const).map(
                                  ([label, st]) =>
                                    st && (
                                      <span
                                        key={label}
                                        title={`${label === 'AWS' ? 'AWS' : 'Twilio'}: ${approvalText(st)}`}
                                        className={`${badgeCls(APPROVAL_TONE[st] ?? 'amber')} shrink-0`}
                                      >
                                        {label} {approvalText(st)}
                                      </span>
                                    )
                                )}
                              {it.channel === 'whatsapp' && !it.approval_status && !it.aws_approval_status && (
                                <span title={t('messageTemplates.notSubmittedTitle')} className={`${badgeCls('muted')} shrink-0`}>
                                  {approvalText('unsubmitted')}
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
          {!loading && !failed && <Pager className="px-3 pb-3" control={paged.pager} noun={t('messageTemplates.noun')} />}
        </aside>

        <section ref={editorRef} className={`min-w-0 scroll-mt-4 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5 ${editing ? '' : 'max-lg:hidden'}`}>
          {!selected && (
            <div className="py-16 text-center">
              <p className="text-sm font-medium text-foreground">{t('messageTemplates.select')}</p>
              <p className="mt-1 text-xs text-foreground-muted">{t('messageTemplates.selectHint')}</p>
            </div>
          )}
          {selected && (
            <>
              <button type="button" onClick={closeEditor} className="relative hit-44 -mt-1 mb-3 inline-flex items-center gap-1 text-xs text-foreground-muted hover:text-foreground lg:hidden">
                <ChevronLeft aria-hidden className="h-3.5 w-3.5" /> {t('messageTemplates.title')}
              </button>
              <div className="mb-5 min-w-0">
                <div className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">
                  {channelText(selected.channel)}
                </div>
                <div className="truncate text-lg font-semibold text-foreground" title={selected.name || selected.slug || undefined}>
                  {selected.name || selected.slug || t('messageTemplates.newTemplate')}
                </div>
              </div>
              {!selected.id && (
                <div className="mb-5">
                  <label className="mb-1.5 block text-sm font-semibold uppercase tracking-wide text-foreground" htmlFor="tpl-slug">
                    {t('messageTemplates.slug')}
                  </label>
                  <input
                    id="tpl-slug"
                    className={inputCls}
                    placeholder={t('messageTemplates.slugPlaceholder', { slug: 'order/confirmed' })}
                    value={selected.slug}
                    onChange={e => setSelected({ ...selected, slug: e.target.value })}
                  />
                  <p className="mt-1 text-xs text-foreground-muted">
                    {t('messageTemplates.slugHint')}
                  </p>
                </div>
              )}
              <TemplateEditor
                value={selected}
                apiBase={API}
                aiEndpoint={`${API}/ai`}
                scenarioFillEndpoint={`${API}/scenario`}
                onChange={setSelected}
                onSave={save}
                saving={saving}
                onCancel={closeEditor}
                canUseScenarioFill={canWrite}
                isPlatformLibrary
                tenantContext={{ storeName: 'Jeffi' }}
                canResetToPlatform={false}
                metaActions
                readOnly={!canWrite}
                saveLabel={inStores(selected) ? undefined : t('messageTemplates.saveOwn')}
                banner={<StoresSwitch api={API} template={selected} disabled={saving} onChange={marked} />}
              />
            </>
          )}
        </section>
      </div>
      )}

      <SubmitAllDialog api={API} open={submitOpen} items={pending} onClose={() => setSubmitOpen(false)} onDone={() => load(true)} />
    </div>
  )
}

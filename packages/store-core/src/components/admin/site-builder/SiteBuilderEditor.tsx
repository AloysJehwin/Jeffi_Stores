'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DndContext, DragOverlay } from '@dnd-kit/core'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { formatDate } from '@jeffi/i18n'
import {
  LayoutTemplate,
  Link2,
  MousePointer2,
  Palette,
  Plus,
  Redo2,
  Rocket,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  Unlink2,
  WandSparkles,
} from 'lucide-react'
import {
  DEFAULT_THEME,
  blockPlace,
  cloneDoc,
  emptyDoc,
  insertBlock,
  isChromePage,
  isPageKey,
  moveBlock,
  type Block,
  normalizeTheme,
  pageRefKey,
  removeBlock,
  surfaceAllows,
  topBlocks,
  updateBlock,
  type PageDoc,
  type PageKey,
  type PageRef,
  type SiteAudience,
  type SiteSurface,
  type SiteTemplate,
  type ThemeTokens,
} from '@jeffi/site-blocks'
import { useCanUseAi, useCanWrite } from '@/contexts/AdminScopesContext'
import DesktopOnlyNotice from '@/components/admin/DesktopOnlyNotice'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useToast } from '@/contexts/ToastContext'
import { api } from '@/components/admin/kit/core'
import AdminSelect from '@/components/admin/AdminSelect'
import { homepagePreviewUrl } from '@/components/admin/homepage/HomepagePreview'
import type { SectionOptions } from '@/components/admin/homepage/editors/fields'
import { PLACEMENT_DEFAULT_AFTER } from '@/lib/catalog/homepage-sections'
import { coreBlockFor, isSectionBlock, siteRegistry } from '@/lib/site/blocks'
import { withFeedBlock } from '@/lib/site/feed-block'
import { isListingKey, wrapListingDoc } from '@/lib/site/listing'
import BlockInspector from './BlockInspector'
import AiPanel, { type PageRedo } from './AiPanel'
import AiSiteBuilder from './AiSiteBuilder'
import { BlockLibrary, TemplatePanel, ThemePanel } from './SidePanels'
import { BlockList, DND_MEASURING, useBlockDnd, type NewItem, type Parent, type RowActions } from './BlockList'
import VisualEditor from './VisualEditor'
import { BlockListSkeleton, BusyOverlay, EditorSkeleton, PanelSkeleton, PreviewSkeleton } from './SiteBuilderLoading'

// Site Builder: one page on one layout at a time (store or business × desktop web, phone web, app). Left, the page's
// blocks (drag to reorder, or drag one in from the library); centre, the real store rendering the draft (click a block
// to select it, drag its handle to move it); right, the selected block, the block library, templates or the theme.
// Every change autosaves into the draft; nothing is live until Publish. Desktop and phone share one layout while
// "Same on phone" is on (the AI Site Studio installs them that way).

const SURFACE_LAYOUT: Record<SiteSurface, 'desktop' | 'mobile' | 'app'> = { web: 'desktop', web_mobile: 'mobile', app: 'app' }
const SURFACE_WIDTH: Record<SiteSurface, number> = { web: 1280, web_mobile: 390, app: 390 }
const CARD: string = 'card'
// Named by siteBuilder.editor.pages.<key>.
const PAGES: PageKey[] = [
  'home', 'products', 'category', 'brand', 'categories', 'brands', 'about', 'contact', 'support', 'returns', 'product', 'cart',
  'checkout', 'search', 'login', 'signup', 'account', 'track', 'wishlist', 'compare', 'legal', 'not_found', 'catalog', 'quotes',
  'orders', 'header', 'footer', 'announcement',
  // The site-wide product card (AI Site Studio), once the site has that page.
  ...(isPageKey(CARD) ? [CARD] : []),
]

type Panel = 'block' | 'ai' | 'add' | 'templates' | 'theme'

// The picker reads as a site map: every storefront page, in these groups (a page missing here lands in "Every page").
const GROUPS: { id: string; pages: PageKey[] }[] = [
  { id: 'shop', pages: ['home', 'products', 'product', 'categories', 'category', 'brands', 'brand', 'search', 'wishlist', 'compare'] },
  { id: 'checkoutAccount', pages: ['cart', 'checkout', 'login', 'signup', 'account', 'track'] },
  { id: 'info', pages: ['about', 'contact', 'support', 'returns', 'legal', 'not_found'] },
  { id: 'everyPage', pages: ['header', 'footer', 'announcement', CARD as PageKey] },
]
const groupOf = (page: PageKey) => GROUPS.find(g => g.pages.includes(page))?.id ?? 'everyPage'
const BY_GROUP = (list: PageKey[]) => GROUPS.flatMap(g => list.filter(page => groupOf(page) === g.id).map(page => ({ page, group: g.id })))

// The business portal's pages Site Builder lays out.
const BUSINESS_ONLY: PageKey[] = ['catalog', 'quotes', 'orders']
const BUSINESS_PAGES: PageKey[] = ['home', 'about', 'support', ...BUSINESS_ONLY]
const STORE_PAGES = PAGES.filter(p => !BUSINESS_ONLY.includes(p))

// Where the canvas opens each previewable page on the store (the header, footer and announcement bar on the home page,
// the product card on the product list).
const PREVIEW_PATH: Partial<Record<PageKey, string>> = { home: '/', about: '/about', contact: '/contact', support: '/support', returns: '/return-policy', cart: '/cart', checkout: '/checkout', products: '/products', login: '/login', signup: '/signup', account: '/account', legal: '/legal', catalog: '/catalog', quotes: '/quotes', orders: '/orders', header: '/', footer: '/', announcement: '/', categories: '/categories', brands: '/brands', wishlist: '/wishlist', compare: '/compare', not_found: '/page-not-found' }
const previewPathOf = (page: PageKey) => PREVIEW_PATH[page] ?? (page === CARD ? '/products' : undefined)
// Pages that preview on a sample record (a product, category, brand, search or order from the store).
const SAMPLED: PageKey[] = ['product', 'category', 'brand', 'search', 'track']
type Samples = { product: string | null; category: string | null; brand: string | null; search: string | null; order: string | null }
// Why a sampled page can't preview yet: the store has nothing to show it on.
const NEEDS: Partial<Record<PageKey, keyof Samples>> = { product: 'product', category: 'category', brand: 'brand', search: 'search', track: 'order' }
const NO_SAMPLES: Samples = { product: null, category: null, brand: null, search: null, order: null }
type Work = { title: string; step: string }
type History = { past: PageDoc[]; future: PageDoc[] }

/** A page the AI Site Studio built: code sections, kept exactly as they are (no Products wrapper, no core block). */
const isCodePage = (d: PageDoc) => Object.values(d.blocks).some(b => b.type === 'code_section')
// Two copies of a layout are the same when their blocks and order are (compiled output is rebuilt on save).
const canon = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(canon)
    : v && typeof v === 'object'
      ? Object.fromEntries(Object.keys(v).filter(k => k !== 'compiled').sort().map(k => [k, canon((v as Record<string, unknown>)[k])]))
      : v
// A document as the editor opens it. Studio pages stay as built: wrapping their sections in a Products block or adding the
// built-in core would replace them on the store (and checkout's payment step would then refuse to save).
function prepareDoc(doc: PageDoc, ref: PageRef, feedOn: boolean, from?: PageDoc | null): PageDoc {
  const { page } = ref
  // The store homepage always has its endless feed to set up, on Studio pages too.
  doc = withFeedBlock(doc, ref, feedOn, from)
  if (isCodePage(doc)) return doc
  let next = doc
  // A listing layout from before the slot keeps its sections between the products, inside the Products block.
  if (isListingKey(page)) next = wrapListingDoc(next, () => crypto.randomUUID())
  // A page with a working core (product details, the cart) always has its block; a new layout starts with it.
  const core = coreBlockFor(page)
  if (core && !Object.values(next.blocks).some(b => b.type === core.type)) next = insertBlock(next, { id: crypto.randomUUID(), type: core.type, v: core.v, props: {} }, 0)
  return next
}
const sameDoc = (a: PageDoc, b: PageDoc) => JSON.stringify(canon({ blocks: a.blocks, order: a.order })) === JSON.stringify(canon({ blocks: b.blocks, order: b.order }))

export interface SiteBuilderEditorProps {
  options: SectionOptions
  planTypes: string[] | null
  business: boolean
  initialDraftId: string | null
  /** Whether Site Builder is the live builder (else publishing only saves its pages). */
  live?: boolean
  /** Custom pages (/p/<slug>) that already have a layout. */
  customPages?: { slug: string; title: string | null }[]
  drafts: { id: string; title: string | null; updated_at: string }[]
  /**
   * The visual editor is switched on for this store (site_settings site_editor_enabled): it is then the main editor and
   * these forms are the "Classic editor", for what it can't show (the app layout) or as a fallback. Off, nothing changes.
   */
  visual?: boolean
  /** The store has a mobile app: only then is the App layout shown or editable. */
  hasApp?: boolean
}

/** The builder needs a larger screen; phones don't load it. */
export default function SiteBuilderEditor(props: SiteBuilderEditorProps) {
  const t = useTranslations('admin.core')
  const isMobile = useIsMobile()
  if (isMobile) {
    return <DesktopOnlyNotice title={t('siteBuilder.editor.desktopOnly.title')} message={t('siteBuilder.editor.desktopOnly.message')} />
  }
  return (
    <div className="max-md:hidden">
      <Builder {...props} />
    </div>
  )
}

function Builder({ options, planTypes, business, initialDraftId, drafts: draftsProp, live = true, customPages = [], visual = false, hasApp = true }: SiteBuilderEditorProps) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const locale = useLocale()
  const timeZone = useStoreConfig().region?.timeZone
  // i18n-keys: admin.core.siteBuilder.editor.pages.*
  const pageName = (key: string) => (PAGES.includes(key as PageKey) ? t(`siteBuilder.editor.pages.${key}`) : undefined)
  // i18n-keys: admin.core.siteBuilder.editor.surfaces.*
  const surfaceName = (s: SiteSurface) => t(`siteBuilder.editor.surfaces.${s}`)
  const canWrite = useCanWrite('settings:write')
  const canAi = useCanUseAi('settings:write')
  const [picking, setPicking] = useState(true)
  const [pointed, setPointed] = useState<string | null>(null)
  const { showToast, showConfirm } = useToast()
  const feedOn = options.homeFeed !== false
  const [draftId, setDraftId] = useState<string | null>(initialDraftId)
  const [audience, setAudience] = useState<SiteAudience>('store')
  const [surface, setSurface] = useState<SiteSurface>('web')
  const [page, setPage] = useState<PageKey>('home')
  const [slug, setSlug] = useState('')
  const [customs, setCustoms] = useState(customPages)
  const [newPage, setNewPage] = useState<string | null>(null)
  const [samples, setSamples] = useState<Samples | null>(null)
  const [docs, setDocs] = useState<Record<string, PageDoc>>({})
  const [history, setHistory] = useState<Record<string, History>>({})
  const [selected, setSelected] = useState<string | null>(null)
  const [panel, setPanel] = useState<Panel>('block')
  const [theme, setTheme] = useState<ThemeTokens | null>(null)
  const [templates, setTemplates] = useState<{ builtIn: SiteTemplate[]; saved: SiteTemplate[] } | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [frameKey, setFrameKey] = useState(0)
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [work, setWork] = useState<Work | null>(null)
  const busy = !!work
  const [drafts, setDrafts] = useState(draftsProp)
  const [loadedFrame, setLoadedFrame] = useState('')
  const [pageRedo, setPageRedo] = useState<(PageRedo & { keys: string[]; before: Record<string, PageDoc> }) | null>(null)
  const [visualOn, setVisualOn] = useState(visual)
  /** The draft whose preview token was asked for (got or not), so the visual editor waits for it instead of the forms flashing. */
  const [tokenFor, setTokenFor] = useState<string | null>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const frameBox = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  const draftDocs = useRef<Record<string, PageDoc> | null>(null)
  // Per page (audience:page:slug): whether an edit on desktop or phone applies to both copies.
  const [linked, setLinked] = useState<Record<string, boolean>>({})

  const ref: PageRef = useMemo(
    () => ({
      audience,
      surface,
      page: audience === 'business' ? (BUSINESS_PAGES.includes(page) ? page : 'home') : page,
      slug: audience === 'store' && page === 'custom' ? slug : '',
    }),
    [audience, surface, page, slug]
  )
  const key = pageRefKey(ref)
  const sibling: SiteSurface | null = surface === 'web' ? 'web_mobile' : surface === 'web_mobile' ? 'web' : null
  const siblingRef = useMemo(() => (sibling && surfaceAllows(sibling, ref.page) ? { ...ref, surface: sibling } : null), [ref, sibling])
  const siblingKey = siblingRef ? pageRefKey(siblingRef) : null
  const linkId = `${ref.audience}:${ref.page}:${ref.slug ?? ''}`
  const isLinked = !!siblingKey && !!linked[linkId]
  const doc = docs[key]
  const blocks = doc ? topBlocks(doc) : []
  const block = doc && selected ? doc.blocks[selected] : undefined
  const previewPath =
    ref.page === 'custom'
      ? `/p/${ref.slug}`
      : ref.page === 'product'
        ? samples?.product
          ? `/products/${samples.product}`
          : undefined
        : ref.page === 'category'
          ? samples?.category
            ? `/categories/${samples.category}`
            : undefined
          : ref.page === 'brand'
            ? samples?.brand
              ? `/brands/${samples.brand}`
              : undefined
            : ref.page === 'search'
              ? samples?.search
                ? `/products?search=${encodeURIComponent(samples.search)}`
                : undefined
              : ref.page === 'track'
                ? samples?.order
                  ? `/account/orders/${samples.order}`
                  : undefined
                : audience === 'store' || BUSINESS_PAGES.includes(ref.page)
          ? previewPathOf(ref.page)
          : undefined

  // The sample record the sampled pages preview on loads with the draft, so those pages open at once.
  useEffect(() => {
    if (!draftId || samples) return
    api<Samples>('/api/admin/site-builder?sample=1').then(r => setSamples(r.ok ? r.data : NO_SAMPLES))
  }, [draftId, samples])
  const previewable = !!previewPath
  const frameId = `${frameKey}:${audience}:${surface}:${previewPath}`
  const need = NEEDS[ref.page]
  // i18n-keys: admin.core.siteBuilder.editor.needs.*
  const previewReason = isChromePage(ref.page)
    ? t('siteBuilder.editor.preview.chrome')
    : need && samples && !samples[need]
      ? t(`siteBuilder.editor.needs.${ref.page}`)
      : ref.page === 'custom' && !ref.slug
        ? t('siteBuilder.editor.preview.pickPage')
        : t('siteBuilder.editor.preview.none')
  const samplesPending = ref.page in NEEDS && !samples

  useEffect(() => {
    if (!hasApp && surface === 'app') setSurface('web')
  }, [hasApp, surface])

  useEffect(() => {
    if (surfaceAllows(surface, page)) return
    setPage('home')
    showToast(t('siteBuilder.editor.appPages'))
  }, [surface, page, showToast, t])

  function createPage() {
    const s = (newPage ?? '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
    if (s.length < 2) return showToast(t('siteBuilder.editor.addressTooShort'), 'error')
    if (!customs.some(c => c.slug === s)) setCustoms(c => [...c, { slug: s, title: null }])
    setPage('custom')
    setSlug(s)
    setNewPage(null)
    setSelected(null)
  }

  // ── Loading ────────────────────────────────────────────────────────────────────────────────────
  const loadDraft = useCallback(async (id: string) => {
    const { ok, data } = await api<{ draft: { docs: { pages?: Record<string, PageDoc>; theme?: Record<string, ThemeTokens> } } }>(`/api/admin/site-builder/drafts/${id}`)
    if (!ok) return null
    draftDocs.current = data.draft.docs.pages ?? {}
    return data.draft.docs
  }, [])

  useEffect(() => {
    if (!draftId) return
    let stop = false
    ;(async () => {
      const d = await loadDraft(draftId)
      if (stop) return
      if (!d) {
        setDraftId(null)
        return
      }
      const tk = await api<{ token: string }>(`/api/admin/site-builder/drafts/${draftId}/preview?audience=${audience}`)
      if (stop) return
      if (tk.ok) setToken(tk.data.token)
      setTokenFor(draftId)
    })()
    return () => {
      stop = true
    }
  }, [draftId, audience, loadDraft])

  // A page as stored: the draft's version, else the published one; null when it has neither.
  const storedDoc = useCallback(async (k: string): Promise<PageDoc | null> => {
    if (draftDocs.current?.[k]) return draftDocs.current[k]
    const { ok, data } = await api<{ doc: PageDoc }>(`/api/admin/site-builder?key=${encodeURIComponent(k)}`)
    return ok ? data.doc : null
  }, [])

  useEffect(() => {
    if (!draftId || docs[key]) return
    let stop = false
    ;(async () => {
      // The draft's own version of the page wins, so wait for the draft before falling back to the published one
      // (otherwise the first edit would overwrite the draft's page with published + that edit).
      if (!draftDocs.current) await loadDraft(draftId)
      if (stop) return
      const stored = await storedDoc(key)
      const next = prepareDoc(stored ?? emptyDoc(), ref, feedOn)
      // Desktop and phone start linked when their copies are the same (one responsive layout).
      if (siblingKey && linked[linkId] === undefined) {
        const other = docs[siblingKey] ?? (await storedDoc(siblingKey))
        const same = !!stored && !!other && sameDoc(stored, other)
        if (!stop) setLinked(l => (l[linkId] === undefined ? { ...l, [linkId]: same } : l))
      }
      if (!stop) setDocs(d => ({ ...d, [key]: next }))
    })()
    return () => {
      stop = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftId, key, docs])

  useEffect(() => {
    if (!draftId) return
    api<{ builtIn: SiteTemplate[]; saved: SiteTemplate[] }>('/api/admin/site-builder/templates').then(r => r.ok && setTemplates(r.data))
  }, [draftId])

  useEffect(() => {
    if (!draftId) return
    ;(async () => {
      const d = await loadDraft(draftId)
      const own = (d?.theme as Record<string, ThemeTokens> | undefined)?.[audience]
      if (own) return setTheme(normalizeTheme(own))
      const { ok, data } = await api<{ tokens: ThemeTokens | null }>(`/api/admin/site-builder?theme=${audience}`)
      setTheme(normalizeTheme(ok && data.tokens ? data.tokens : DEFAULT_THEME))
    })()
  }, [draftId, audience, loadDraft])

  // ── A page designed again by the AI ───────────────────────────────────────────────────────────
  // The server plans and writes it (minutes) into the draft's layouts `keys`; it then loads here as an undoable change.
  useEffect(() => {
    if (!draftId) return
    let stop = false
    api<{ job: { key: string; status: string; surfaces?: SiteSurface[] } | null }>(`/api/admin/site-builder/ai/page?draft=${draftId}`).then(({ ok, data }) => {
      const j = data?.job
      if (stop || !ok || !j || j.status !== 'running') return
      const [aud, pg] = j.key.split(':') as [SiteAudience, PageKey]
      const keys = (j.surfaces ?? ['web']).map(s => pageRefKey({ audience: aud, surface: s, page: pg, slug: '' }))
      setPageRedo(r => r ?? { key: j.key, label: pg, keys, before: {}, status: 'running' })
    })
    return () => {
      stop = true
    }
  }, [draftId])

  useEffect(() => {
    if (!draftId || pageRedo?.status !== 'running') return
    const job = pageRedo
    let settled = false
    const timer = setInterval(async () => {
      const { ok, data } = await api<{ job: { key: string; status: string; error?: string; skipped?: number } | null }>(`/api/admin/site-builder/ai/page?draft=${draftId}`)
      const j = data?.job
      if (settled || !ok || !j || j.key !== job.key || j.status === 'running') return
      settled = true
      clearInterval(timer)
      if (j.status !== 'done') return setPageRedo({ ...job, status: 'failed', message: j.error || t('siteBuilder.editor.redesign.failed') })
      const pages = (await loadDraft(draftId))?.pages ?? {}
      setDocs(d => ({ ...d, ...Object.fromEntries(job.keys.filter(k => pages[k]).map(k => [k, pages[k]])) }))
      setHistory(h => ({ ...h, ...Object.fromEntries(Object.entries(job.before).map(([k, b]) => [k, { past: [...(h[k]?.past ?? []).slice(-49), b], future: [] }])) }))
      setFrameKey(n => n + 1)
      setPageRedo({ ...job, status: 'done', message: j.skipped ? t('siteBuilder.editor.redesign.skipped', { count: j.skipped }) : undefined })
    }, 4000)
    return () => clearInterval(timer)
  }, [draftId, pageRedo, loadDraft, t])

  async function startRedo() {
    if (!draftId || !doc || !canWrite) return
    const keys = [key, ...(isLinked && siblingKey ? [siblingKey] : [])]
    const surfaces = [ref.surface, ...(isLinked && siblingRef ? [siblingRef.surface] : [])]
    // Changed by hand in the visual editor: ask first, and offer to keep the words written on it.
    let keepWords = false
    if (visual && Object.values(doc.blocks).some(b => b.type === 'code_section' && !!b.props?.tree)) {
      const go = await showConfirm({ title: t('siteBuilder.editor.redesign.title'), message: t('siteBuilder.editor.redesign.message'), confirmText: t('siteBuilder.editor.redesign.confirm') })
      if (!go) return
      keepWords = await showConfirm({ title: t('siteBuilder.editor.redesign.keepTitle'), message: t('siteBuilder.editor.redesign.keepMessage'), confirmText: t('siteBuilder.editor.redesign.keep'), cancelText: t('siteBuilder.editor.redesign.fresh') })
    }
    const { ok, data } = await api<{ error?: string }>('/api/admin/site-builder/ai/page', { method: 'POST', json: { draftId, ref: { audience: ref.audience, page: ref.page }, surfaces, ...(keepWords ? { keepWords: true } : {}) } })
    if (!ok) return showToast(data.error || t('siteBuilder.editor.redesign.startFailed'), 'error')
    setPageRedo({ key: `${ref.audience}:${ref.page}`, label: ref.page, keys, before: Object.fromEntries(keys.filter(k => docs[k]).map(k => [k, docs[k]])), status: 'running' })
  }

  // ── Canvas ─────────────────────────────────────────────────────────────────────────────────────
  // Select: what the arrow tool is on. Drag: the canvas shows move handles on this page's blocks (the header, footer
  // and announcement bar are pages of their own, so their blocks get handles only while that page is open).
  const pickMessage = { type: 'site-builder:pick', on: picking, drag: canWrite, page: ref.page }
  const latest = useRef<{ selected: string | null; pick: typeof pickMessage; onMove: ((m: { id: string; target: string; place: string }) => void) | null }>({ selected, pick: pickMessage, onMove: null })
  latest.current.selected = selected
  latest.current.pick = pickMessage

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return
      const m = e.data
      if (m?.type === 'site-builder:select' && typeof m.id === 'string') {
        // A block of the header, footer or announcement bar: open that page; a page block from one of them: home.
        const at = typeof m.page === 'string' && isPageKey(m.page) && isChromePage(m.page) ? m.page : null
        setPage(p => (at && at !== p ? at : !at && isChromePage(p) ? 'home' : p))
        if (at || isChromePage(page)) setSlug('')
        setSelected(m.id)
        setPointed(typeof m.hint === 'string' && m.hint ? m.hint : null)
        setPanel(p => (p === 'ai' ? 'ai' : 'block'))
      }
      if (m?.type === 'site-builder:move' && typeof m.id === 'string' && typeof m.target === 'string') latest.current.onMove?.(m)
      if (m?.type === 'site-builder:ready') {
        frame.current.contentWindow?.postMessage({ type: 'site-builder:highlight', id: latest.current.selected }, '*')
        frame.current.contentWindow?.postMessage(latest.current.pick, '*')
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [page])

  useEffect(() => {
    frame.current?.contentWindow?.postMessage({ type: 'site-builder:pick', on: picking, drag: canWrite, page: ref.page }, '*')
  }, [picking, canWrite, ref.page])

  useEffect(() => {
    frame.current?.contentWindow?.postMessage({ type: 'site-builder:highlight', id: selected }, '*')
  }, [selected])

  useEffect(() => {
    const box = frameBox.current
    if (!box) return
    const ro = new ResizeObserver(() => setScale(Math.min(1, box.clientWidth / SURFACE_WIDTH[surface])))
    ro.observe(box)
    return () => ro.disconnect()
  }, [surface, draftId])

  // ── Editing ────────────────────────────────────────────────────────────────────────────────────
  const save = useCallback(
    (k: string, r: PageRef, next: PageDoc, reload = true) => {
      if (!draftId) return
      clearTimeout(timers.current[k])
      setSaving('saving')
      timers.current[k] = setTimeout(async () => {
        const { ok, data } = await api<{ error?: string }>(`/api/admin/site-builder/drafts/${draftId}`, { method: 'PUT', json: { page: { ref: r, doc: next } } })
        setSaving(ok ? 'saved' : 'error')
        if (!ok) showToast(data.error || t('siteBuilder.editor.saveDraftFailed'), 'error')
        else {
          if (draftDocs.current) draftDocs.current[k] = next
          if (reload) setFrameKey(n => n + 1)
        }
      }, 700)
    },
    [draftId, showToast, t]
  )

  // The page's new document, on both copies while desktop and phone are linked.
  const put = useCallback(
    (next: PageDoc) => {
      setDocs(d => ({ ...d, [key]: next, ...(isLinked && siblingKey ? { [siblingKey]: next } : {}) }))
      save(key, ref, next)
      if (isLinked && siblingRef && siblingKey) save(siblingKey, siblingRef, next, false)
    },
    [key, ref, save, isLinked, siblingKey, siblingRef]
  )

  const change = useCallback(
    (fn: (d: PageDoc) => PageDoc) => {
      if (!doc || !canWrite) return
      const next = fn(doc)
      setHistory(h => ({ ...h, [key]: { past: [...(h[key]?.past ?? []).slice(-49), doc], future: [] } }))
      put(next)
    },
    [doc, canWrite, key, put]
  )

  const undo = () => {
    const h = history[key]
    if (!h?.past.length || !doc) return
    const prev = h.past[h.past.length - 1]
    setHistory(x => ({ ...x, [key]: { past: h.past.slice(0, -1), future: [doc, ...h.future] } }))
    put(prev)
  }
  const redo = () => {
    const h = history[key]
    if (!h?.future.length || !doc) return
    const [next, ...rest] = h.future
    setHistory(x => ({ ...x, [key]: { past: [...h.past, doc], future: rest } }))
    put(next)
  }

  async function toggleLinked() {
    if (!doc || !sibling || !siblingRef || !siblingKey || !canWrite) return
    if (isLinked) return setLinked(l => ({ ...l, [linkId]: false }))
    const other = docs[siblingKey] ?? (await storedDoc(siblingKey))
    if (!other || !sameDoc(other, doc)) {
      const ok = await showConfirm({
        title: t('siteBuilder.editor.link.title', { other: surfaceName(sibling) }),
        message: t('siteBuilder.editor.link.message', { other: surfaceName(sibling), surface: surfaceName(surface) }),
        confirmText: t('siteBuilder.editor.link.confirm'),
      })
      if (!ok) return
      setDocs(d => ({ ...d, [siblingKey]: doc }))
      save(siblingKey, siblingRef, doc, false)
    }
    setLinked(l => ({ ...l, [linkId]: true }))
  }

  // The block whose slot holds `id` (the Products block's between-products sections), if any.
  const parentOf = (id: string | null) =>
    id && doc ? Object.values(doc.blocks).find(b => Object.values(b.children ?? {}).some(ids => ids.includes(id))) ?? null : null

  // A new block (a library type, or a copy of a saved one) at `at` in the top level or the slot `parent`.
  function insertNew(item: NewItem, at: number, parent?: Parent) {
    if (!doc) return
    const id = crypto.randomUUID()
    let block: Block
    if (item.saved) block = { ...item.saved, id, children: undefined }
    else {
      const def = siteRegistry.get(item.type)
      if (!def) return
      block = { id, type: item.type, v: def.v, props: def.props.parse(ref.page === 'home' ? {} : { config: { placement: { after: PLACEMENT_DEFAULT_AFTER } } }) as Record<string, unknown> }
    }
    if (parent && !isSectionBlock(block.type)) return showToast(t('siteBuilder.editor.onlySections'), 'error')
    change(d => insertBlock(d, block, at, parent))
    setSelected(id)
    setPanel('block')
  }

  // A click in the library: after the selected block (with the Products block or one of its sections selected, a
  // section goes between the products).
  function addAfterSelected(item: NewItem) {
    if (!doc) return
    const host = selected && doc.blocks[selected]?.type === 'listing_main' ? doc.blocks[selected] : parentOf(selected)
    if (host && isSectionBlock(item.type)) {
      const list = host.children?.between ?? []
      return insertNew(item, selected && list.includes(selected) ? list.indexOf(selected) + 1 : list.length, { id: host.id, slot: 'between' })
    }
    const anchor = host && selected && host.children?.between?.includes(selected) ? host.id : selected
    insertNew(item, anchor && doc.order.includes(anchor) ? doc.order.indexOf(anchor) + 1 : doc.order.length)
  }

  const addBlock = (type: string) => addAfterSelected({ kind: 'new', type, label: siteRegistry.get(type)?.label ?? type })
  // A block from My blocks: a copy with a fresh id.
  const addSavedBlock = (saved: Block) => addAfterSelected({ kind: 'new', type: saved.type, label: saved.type, saved })

  const listAt = (d: PageDoc, parent?: Parent) => (parent ? (d.blocks[parent.id]?.children?.[parent.slot] ?? []) : d.order)

  const move = (id: string, delta: number) => {
    if (!doc) return
    const p = blockPlace(doc, id)
    if (!p) return
    const j = p.index + delta
    if (j < 0 || j >= listAt(doc, p.parent).length) return
    change(d => moveBlock(d, id, j, p.parent))
  }

  const actions: RowActions = {
    select: id => (setSelected(id), setPointed(null), setPanel(p => (p === 'ai' ? 'ai' : 'block'))),
    move,
    toggleHidden: id =>
      change(d => {
        const b = d.blocks[id]
        return updateBlock(d, id, { visibility: b.visibility?.hidden ? { ...b.visibility, hidden: false } : { ...b.visibility, hidden: true } })
      }),
    duplicate: id => {
      const b = doc?.blocks[id]
      const p = doc && blockPlace(doc, id)
      if (!b || !p || siteRegistry.get(b.type)?.locked) return
      const copy = crypto.randomUUID()
      change(d => insertBlock(d, { ...structuredClone(b), id: copy, children: undefined }, p.index + 1, p.parent))
      setSelected(copy)
    },
    remove: id => {
      const b = doc?.blocks[id]
      if (!b || siteRegistry.get(b.type)?.locked) return
      change(d => removeBlock(d, id))
      if (selected === id) setSelected(null)
    },
  }

  const dnd = useBlockDnd(doc, {
    onMove: (id, at, parent) => change(d => moveBlock(d, id, at, parent)),
    onInsert: insertNew,
  })

  // A move dropped on the canvas: before or after the block under the pointer, in that block's list.
  latest.current.onMove = ({ id, target, place }) => {
    if (!doc || !canWrite || id === target || !doc.blocks[id] || !doc.blocks[target]) return
    const to = blockPlace(doc, target)
    if (!to || to.parent?.id === id) return
    if (to.parent && !isSectionBlock(doc.blocks[id].type)) return showToast(t('siteBuilder.editor.onlySections'), 'error')
    const rest = listAt(doc, to.parent).filter(x => x !== id)
    const at = rest.indexOf(target) + (place === 'after' ? 1 : 0)
    const was = blockPlace(doc, id)
    if (was && (was.parent?.id ?? null) === (to.parent?.id ?? null) && was.index === at) return
    change(d => moveBlock(d, id, at, to.parent))
    setSelected(id)
  }

  const sourceDoc = async (k: string): Promise<PageDoc | null> => docs[k] ?? (await storedDoc(k))

  async function copyFrom(from: SiteSurface) {
    const src = await sourceDoc(pageRefKey({ ...ref, surface: from }))
    if (!src) return showToast(t('siteBuilder.editor.copy.none', { surface: surfaceName(from) }), 'error')
    const ok = await showConfirm({
      title: t('siteBuilder.editor.copy.title', { surface: surfaceName(surface) }),
      message:
        isLinked && sibling
          ? t('siteBuilder.editor.copy.messageLinked', { from: surfaceName(from), sibling: surfaceName(sibling) })
          : t('siteBuilder.editor.copy.message', { from: surfaceName(from) }),
      confirmText: t('siteBuilder.editor.copy.confirm'),
      type: 'danger',
    })
    if (!ok) return
    const allowed = new Set(siteRegistry.allowedOn(ref).map(d => d.type))
    const copy = cloneDoc(src, () => crypto.randomUUID())
    for (const b of Object.values(copy.blocks)) if (!allowed.has(b.type)) delete copy.blocks[b.id]
    change(d => prepareDoc({ ...copy, order: copy.order.filter(id => copy.blocks[id]) }, ref, feedOn, d))
    setSelected(null)
  }

  async function applyTemplate(tpl: SiteTemplate) {
    const p = tpl.pages.find(x => x.page === ref.page && x.surface === surface && x.audience === audience) ?? tpl.pages.find(x => x.page === ref.page)
    if (!p) return
    const ok = await showConfirm({
      title: t('siteBuilder.editor.template.useTitle', { name: tpl.name }),
      message: t('siteBuilder.editor.template.useMessage', { surface: surfaceName(surface) }),
      confirmText: t('siteBuilder.editor.template.use'),
    })
    if (!ok) return
    change(d => prepareDoc(cloneDoc(p.doc, () => crypto.randomUUID()), ref, feedOn, d))
    setSelected(null)
    setPanel('block')
    showToast(t('siteBuilder.editor.template.applied', { name: tpl.name }), 'success')
  }

  async function saveTemplate(name: string) {
    if (!doc) return
    const { ok, data } = await api<{ error?: string }>('/api/admin/site-builder/templates', {
      method: 'POST',
      json: { name, pages: [{ audience, surface, page: ref.page, doc }] },
    })
    showToast(ok ? t('siteBuilder.editor.template.saved', { name }) : data.error || t('siteBuilder.editor.template.saveFailed'), ok ? 'success' : 'error')
    if (ok) api<{ builtIn: SiteTemplate[]; saved: SiteTemplate[] }>('/api/admin/site-builder/templates').then(r => r.ok && setTemplates(r.data))
  }

  async function applyPack(tpl: SiteTemplate) {
    if (!draftId) return
    const packUrl = `/api/admin/site-builder/drafts/${draftId}/pack`
    const { ok: known, data: look } = await api<{ back?: string[]; error?: string }>(`${packUrl}?packId=${encodeURIComponent(tpl.id)}`)
    if (!known) return showToast(look.error || t('siteBuilder.editor.pack.failed'), 'error')
    const back = look.back?.length ?? 0
    const count = new Set(tpl.pages.map(p => p.page)).size
    const ok = await showConfirm({
      title: t('siteBuilder.editor.pack.title', { name: tpl.name }),
      message: [t('siteBuilder.editor.pack.message', { count }), back > 0 && t('siteBuilder.editor.pack.back', { count: back })].filter(Boolean).join(' '),
      confirmText: t('siteBuilder.editor.pack.confirm'),
    })
    if (!ok) return
    setWork({ title: t('siteBuilder.editor.pack.applying', { name: tpl.name }), step: t('siteBuilder.editor.pack.writing', { count }) })
    const { ok: done, data } = await api<{ pages?: number; error?: string }>(packUrl, { method: 'POST', json: { packId: tpl.id } })
    if (!done) {
      setWork(null)
      return showToast(data.error || t('siteBuilder.editor.pack.failed'), 'error')
    }
    // Reload every page and the theme from the draft.
    setWork({ title: t('siteBuilder.editor.pack.applying', { name: tpl.name }), step: t('siteBuilder.editor.pack.loading') })
    const d = await loadDraft(draftId)
    setHistory({})
    setSelected(null)
    setDocs({})
    setLinked({})
    const own = (d?.theme as Record<string, ThemeTokens> | undefined)?.[audience]
    if (own) setTheme(normalizeTheme(own))
    setFrameKey(n => n + 1)
    setWork(null)
    showToast(t('siteBuilder.editor.pack.applied', { name: tpl.name, count: data.pages ?? 0 }), 'success')
  }

  async function deleteTemplate(tpl: SiteTemplate) {
    if (!(await showConfirm({ title: t('siteBuilder.editor.template.deleteTitle'), message: t('siteBuilder.editor.template.deleteMessage', { name: tpl.name }), confirmText: tc('actions.delete'), type: 'danger' }))) return
    const { ok } = await api(`/api/admin/site-builder/templates?id=${tpl.id}`, { method: 'DELETE' })
    if (ok) setTemplates(x => (x ? { ...x, saved: x.saved.filter(s => s.id !== tpl.id) } : x))
  }

  const themeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  function changeTheme(next: ThemeTokens) {
    setTheme(next)
    if (!draftId) return
    clearTimeout(themeTimer.current)
    setSaving('saving')
    themeTimer.current = setTimeout(async () => {
      const { ok } = await api(`/api/admin/site-builder/drafts/${draftId}`, { method: 'PUT', json: { theme: { audience, tokens: next } } })
      setSaving(ok ? 'saved' : 'error')
      if (!ok) showToast(t('siteBuilder.editor.themeSaveFailed'), 'error')
      else setFrameKey(n => n + 1)
    }, 600)
  }

  // ── Drafts ─────────────────────────────────────────────────────────────────────────────────────
  function openDraft(id: string | null) {
    setToken(null)
    setDraftId(id)
    setDocs({})
    setHistory({})
    setSelected(null)
    setPageRedo(null)
    draftDocs.current = null
    const url = new URL(window.location.href)
    if (id) url.searchParams.set('draft', id)
    else url.searchParams.delete('draft')
    window.history.replaceState(null, '', url)
  }

  const refreshDrafts = () => api<{ drafts: typeof drafts }>('/api/admin/site-builder/drafts').then(r => r.ok && setDrafts(r.data.drafts))

  async function newDraft() {
    setWork({ title: t('siteBuilder.editor.draft.starting'), step: t('siteBuilder.editor.draft.creating') })
    const { ok, data } = await api<{ id: string }>('/api/admin/site-builder/drafts', { method: 'POST', json: {} })
    setWork(null)
    if (ok) openDraft(data.id)
    else showToast(t('siteBuilder.editor.draft.startFailed'), 'error')
  }

  async function publish() {
    if (!draftId) return
    if (saving === 'saving') return showToast(t('siteBuilder.editor.publish.stillSaving'), 'error')
    const ok = await showConfirm({
      title: t('siteBuilder.editor.publish.title'),
      message: live ? t('siteBuilder.editor.publish.messageLive') : t('siteBuilder.editor.publish.messageSaved'),
      confirmText: t('siteBuilder.editor.publish.button'),
    })
    if (!ok) return
    setWork({ title: t('siteBuilder.editor.publish.working'), step: t('siteBuilder.editor.publish.step') })
    const res = await api<{ published?: { pages: string[]; conflicts: Record<string, string[]> }; error?: string }>(`/api/admin/site-builder/drafts/${draftId}`, { method: 'POST' })
    setWork(null)
    if (!res.ok) return showToast(res.data.error || t('siteBuilder.editor.publish.failed'), 'error')
    const conflicts = Object.values(res.data.published?.conflicts ?? {}).flat().length
    showToast(conflicts ? t('siteBuilder.editor.publish.doneWithConflicts', { count: conflicts }) : t('siteBuilder.editor.publish.done'), 'success')
    openDraft(null)
    void refreshDrafts()
  }

  // Back from the visual editor: its saves went straight to the draft, so the pages load again from there.
  function closeVisual() {
    setVisualOn(false)
    setDocs({})
    setHistory({})
    setSelected(null)
    draftDocs.current = null
    setFrameKey(n => n + 1)
  }

  async function discard() {
    if (!draftId) return
    const ok = await showConfirm({ title: t('siteBuilder.editor.draft.deleteTitle'), message: t('siteBuilder.editor.draft.deleteMessage'), confirmText: tc('actions.delete'), type: 'danger' })
    if (!ok) return
    setWork({ title: t('siteBuilder.editor.draft.deleting'), step: t('siteBuilder.editor.draft.removing') })
    await api(`/api/admin/site-builder/drafts/${draftId}`, { method: 'DELETE' })
    setWork(null)
    openDraft(null)
    void refreshDrafts()
  }

  // ── Render ─────────────────────────────────────────────────────────────────────────────────────
  if (!draftId) {
    return (
      <div className="relative space-y-4">
      <BusyOverlay work={work} />
      {audience === 'store' && <AiSiteBuilder onOpen={openDraft} />}
      <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5 space-y-4">
        <div>
          <p className="text-sm font-semibold text-foreground">{t('siteBuilder.liveSite')}</p>
          <p className="text-xs text-foreground-muted mt-1">{t('siteBuilder.editor.draft.note')}</p>
        </div>
        {canWrite && (
          <button type="button" data-tour="siteBuilder.newDraft" disabled={busy} onClick={newDraft} className="inline-flex items-center gap-1.5 px-3 h-control whitespace-nowrap text-sm font-medium rounded-lg bg-accent-500 text-white disabled:opacity-50">
            <Plus className="w-4 h-4" /> {t('siteBuilder.editor.draft.new')}
          </button>
        )}
        {drafts.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('siteBuilder.openDrafts')}</p>
            {drafts.map(d => (
              <button key={d.id} type="button" onClick={() => openDraft(d.id)} className="w-full flex items-center justify-between gap-3 rounded-lg border border-border-default px-3 py-2 max-md:min-h-control text-start text-sm hover:border-accent-500">
                <span className="min-w-0 break-words text-foreground">{d.title || t('siteBuilder.editor.draft.untitled')}</span>
                <span className="shrink-0 text-xs text-foreground-muted">{formatDate(d.updated_at, locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }, timeZone)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      </div>
    )
  }

  const tab = (on: boolean) => `px-3 whitespace-nowrap text-xs font-medium rounded-md ${on ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:text-foreground'}`
  const audienceTabs = business && (
    <div className="flex h-control w-fit gap-0.5 rounded-lg border border-border-default p-0.5 max-md:p-[3px]">
      {(['store', 'business'] as const).map(a => (
        <button key={a} type="button" className={tab(audience === a)} onClick={() => (setAudience(a), setSelected(null))}>
          {/* i18n-keys: admin.core.siteBuilder.editor.audiences.* */}
          {t(`siteBuilder.editor.audiences.${a}`)}
        </button>
      ))}
    </div>
  )
  /** The page picker; the visual editor's has no "New page" (that starts in the classic editor). */
  const pagePicker = (withNew: boolean) => (
    <>
      {audience === 'business' && (
        <div data-tour="siteBuilder.pages" className="w-44">
          <AdminSelect
            sm
            value={BUSINESS_PAGES.includes(page) ? page : 'home'}
            disabled={busy}
            options={BUSINESS_PAGES.filter(p => surfaceAllows(surface, p)).map(p => ({ value: p, label: pageName(p) ?? p, group: t('siteBuilder.editor.businessPortal') }))}
            onChange={v => (setPage(v as PageKey), setSelected(null))}
          />
        </div>
      )}
      {audience === 'store' && (
        <div data-tour="siteBuilder.pages" className="w-60">
          <AdminSelect
            sm
            disabled={busy}
            value={page === 'custom' ? `custom:${slug}` : page}
            options={[
              // i18n-keys: admin.core.siteBuilder.editor.groups.*
              ...BY_GROUP(STORE_PAGES.filter(p => surfaceAllows(surface, p))).map(({ page: p, group }) => ({ value: p as string, label: pageName(p) ?? p, group: t(`siteBuilder.editor.groups.${group}`) })),
              ...(surface === 'app' ? [] : customs.map(c => ({ value: `custom:${c.slug}`, label: `${c.title ?? c.slug} (/p/${c.slug})`, group: t('siteBuilder.editor.customPages') }))),
              ...(surface === 'app' || !canWrite || !withNew ? [] : [{ value: '__new', label: t('siteBuilder.editor.newPage'), group: t('siteBuilder.editor.customPages') }]),
            ]}
            onChange={v => {
              setSelected(null)
              if (v === '__new') return setNewPage('')
              if (v.startsWith('custom:')) return (setPage('custom'), setSlug(v.slice(7)))
              setPage(v as PageKey)
              setSlug('')
            }}
          />
        </div>
      )}
    </>
  )

  // The visual editor works on the desktop web layout of a page the canvas can show. With the flag on it is the main
  // editor; the forms below are the classic one, for the app layout and pages it can't show, or by choice.
  const canVisual = visual && previewable && !!token && surface !== 'app'
  if (visual && visualOn && draftId && surface !== 'app' && (tokenFor !== draftId || samplesPending)) return <EditorSkeleton label={t('siteBuilder.editor.visual.opening')} />
  if (canVisual && visualOn && draftId && token) {
    return (
      <div className="relative space-y-3">
        <BusyOverlay work={work} />
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border-default bg-surface-elevated p-2">
          {audienceTabs}
          {pagePicker(false)}
          <span className="text-xs text-foreground-muted">{t('siteBuilder.editor.visual.layoutNote')}</span>
        </div>
        <VisualEditor
        draftId={draftId}
        pageRef={ref}
        title={`${pageName(ref.page) ?? ref.slug ?? ref.page} · ${t(`siteBuilder.editor.audiences.${audience}`)}`}
        previewUrl={homepagePreviewUrl(audience, token, 'desktop', previewPath)}
        canWrite={canWrite}
        theme={theme}
        canAi={canAi}
        options={options}
        onClose={closeVisual}
        onPublish={publish}
      />
      </div>
    )
  }

  const iconBtn = 'control-sm control-icon border border-border-default text-foreground-muted hover:text-foreground disabled:opacity-40'
  const h = history[key]

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border-default bg-surface-elevated p-2">
        {audienceTabs}
        <div className="flex h-control w-fit gap-0.5 rounded-lg border border-border-default p-0.5 max-md:p-[3px]">
          {(['web', 'web_mobile', 'app'] as const).filter(s => s !== 'app' || hasApp).map(s => (
            <button key={s} type="button" disabled={busy} className={tab(surface === s)} onClick={() => (setSurface(s), !(isLinked && s !== 'app') && setSelected(null))}>
              {surfaceName(s)}
            </button>
          ))}
        </div>
        {sibling && siblingRef && canWrite && (
          <button
            type="button"
            onClick={toggleLinked}
            aria-pressed={isLinked}
            title={
              isLinked
                ? t('siteBuilder.editor.link.onTitle', { web: surfaceName('web'), phone: surfaceName('web_mobile'), surface: surfaceName(surface) })
                : t('siteBuilder.editor.link.offTitle', { surface: surfaceName(surface), other: surfaceName(sibling) })
            }
            className={`inline-flex items-center gap-1.5 px-2.5 h-control whitespace-nowrap text-xs font-medium rounded-lg border ${isLinked ? 'border-accent-500 bg-accent-500/10 text-accent-600' : 'border-border-default text-foreground-muted hover:text-foreground'}`}
          >
            {isLinked ? <Link2 className="w-3.5 h-3.5" /> : <Unlink2 className="w-3.5 h-3.5" />} {sibling === 'web_mobile' ? t('siteBuilder.editor.link.sameOnPhone') : t('siteBuilder.editor.link.sameOnDesktop')}
          </button>
        )}
        {pagePicker(true)}
        {audience === 'store' && newPage !== null && (
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-foreground-muted">/p/</span>
            <input
              autoFocus
              className="h-control w-40 rounded-lg border border-border-default bg-surface px-2 text-sm"
              // i18n-ignore: an example web address
              placeholder="our-story"
              value={newPage}
              onChange={e => setNewPage(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && createPage()}
            />
            <button type="button" onClick={createPage} className="px-3 h-control whitespace-nowrap text-sm font-medium rounded-lg bg-accent-500 text-white">
              {t('siteBuilder.editor.create')}
            </button>
            <button type="button" onClick={() => setNewPage(null)} className="px-2 h-control text-sm text-foreground-muted">
              {tc('actions.cancel')}
            </button>
          </div>
        )}
        <div className="flex gap-1">
          <button type="button" className={iconBtn} disabled={busy || !h?.past.length} onClick={undo} aria-label={t('siteBuilder.editor.history.undo')} title={t('siteBuilder.editor.history.undo')}>
            <Undo2 className="w-4 h-4" />
          </button>
          <button type="button" className={iconBtn} disabled={busy || !h?.future.length} onClick={redo} aria-label={t('siteBuilder.editor.history.redo')} title={t('siteBuilder.editor.history.redo')}>
            <Redo2 className="w-4 h-4" />
          </button>
        </div>
        <span className="text-xs text-foreground-muted">{saving === 'saving' ? t('siteBuilder.editor.history.saving') : saving === 'saved' ? t('siteBuilder.editor.history.saved') : saving === 'error' ? t('siteBuilder.editor.history.notSaved') : ''}</span>
        {canVisual && (
          <button
            type="button"
            onClick={() => setVisualOn(true)}
            title={t('siteBuilder.editor.visual.backTitle')}
            className="inline-flex items-center gap-1.5 px-2.5 h-control whitespace-nowrap text-xs font-medium rounded-lg border border-accent-500 text-accent-600 hover:bg-accent-500/10"
          >
            <WandSparkles className="w-3.5 h-3.5" /> {t('siteBuilder.editor.visual.button')}
          </button>
        )}
        {visual && <span className="text-xs font-medium text-foreground-muted">{t('siteBuilder.editor.classic')}</span>}
        <div className="ms-auto flex flex-wrap gap-2">
          {canWrite && (
            <div className="w-48">
              <AdminSelect
                sm
                value=""
                placeholder={t('siteBuilder.editor.copy.placeholder')}
                disabled={busy}
                options={(['web', 'web_mobile', 'app'] as const)
                  .filter(s => s !== surface && surfaceAllows(s, ref.page) && (s !== 'app' || hasApp))
                  .map(s => ({ value: s, label: surfaceName(s) }))}
                onChange={v => v && copyFrom(v as SiteSurface)}
              />
            </div>
          )}
          {canWrite && (
            <button type="button" disabled={busy} onClick={discard} className="inline-flex items-center gap-1.5 px-3 h-control whitespace-nowrap text-sm rounded-lg border border-border-default text-foreground-secondary">
              <Trash2 className="w-4 h-4" /> {t('siteBuilder.editor.draft.delete')}
            </button>
          )}
          {canWrite && (
            <button type="button" data-tour="siteBuilder.publish" disabled={busy} onClick={publish} className="inline-flex items-center gap-1.5 px-3 h-control whitespace-nowrap text-sm font-medium rounded-lg bg-accent-500 text-white disabled:opacity-50">
              <Rocket className="w-4 h-4" /> {t('siteBuilder.editor.publish.button')}
            </button>
          )}
        </div>
      </div>

      {/* Wide screens: the block list, the preview and the side panel each scroll on their own. The library drags into
          the block list, so one DndContext holds both. */}
      <DndContext
        id="site-builder-blocks"
        sensors={dnd.sensors}
        collisionDetection={dnd.collision}
        measuring={DND_MEASURING}
        onDragStart={dnd.onDragStart}
        onDragOver={dnd.onDragOver}
        onDragEnd={dnd.onDragEnd}
        onDragCancel={dnd.onDragCancel}
      >
      <div className="grid grid-cols-1 xl:grid-cols-[260px_minmax(0,1fr)_340px] gap-3 items-start xl:items-stretch xl:h-[calc(100dvh-8.5rem)] xl:min-h-[34rem]">
        <aside data-tour="siteBuilder.blocks" className="relative rounded-xl border border-border-default bg-surface-elevated p-3 space-y-2 min-w-0 xl:min-h-0 xl:overflow-y-auto xl:overscroll-contain [scrollbar-width:thin]">
          {busy && <div className="absolute inset-0 z-30 rounded-xl bg-[color-mix(in_srgb,var(--color-surface)_70%,transparent)]" aria-hidden />}
          <div className="flex items-center justify-between gap-2">
            <p className="min-w-0 text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('siteBuilder.editor.blocks.heading', { layout: isLinked ? t('siteBuilder.editor.blocks.desktopAndPhone') : surfaceName(surface) })}</p>
            {canWrite && (
              <button type="button" onClick={() => setPanel('add')} className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent-600">
                <Plus className="w-3.5 h-3.5" /> {tc('actions.add')}
              </button>
            )}
          </div>
          {!doc && <BlockListSkeleton />}
          {doc && blocks.length === 0 && <p className="text-sm text-foreground-muted">{t('siteBuilder.editor.blocks.empty')}</p>}
          {doc && <BlockList doc={doc} dnd={dnd} selected={selected} canWrite={canWrite} actions={actions} />}
        </aside>

        <div className="min-w-0 space-y-2 xl:min-h-0 xl:overflow-y-auto xl:overscroll-contain [scrollbar-width:thin]">
        {audience === 'business' && ref.page !== 'home' && (
          <p className="text-xs text-foreground-muted">
            {t('siteBuilder.editor.preview.business')}
          </p>
        )}
        {(ref.page === 'login' || ref.page === 'signup') && (
          <p className="text-xs text-foreground-muted">
            {t('siteBuilder.editor.preview.signIn')}
          </p>
        )}
        <div ref={frameBox} data-tour="siteBuilder.preview" className="relative rounded-xl border border-border-default bg-surface-secondary overflow-hidden min-w-0">
          {previewable && token && (
            <button
              type="button"
              onClick={() => setPicking(p => !p)}
              title={picking ? t('siteBuilder.editor.preview.arrowOn') : t('siteBuilder.editor.preview.arrowOff')}
              aria-pressed={picking}
              className={`absolute top-2 start-2 z-10 inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium shadow max-md:hit-44 ${picking ? 'bg-accent-500 text-white' : 'bg-surface-elevated text-foreground-secondary border border-border-default'}`}
            >
              <MousePointer2 className="w-4 h-4" /> {picking ? t('siteBuilder.editor.preview.select') : t('siteBuilder.editor.preview.browse')}
            </button>
          )}
          <BusyOverlay work={work} />
          {previewable && token ? (
            <div style={{ height: 760, overflow: 'hidden' }} className="relative flex justify-center">
              {loadedFrame !== frameId && <PreviewSkeleton className="absolute inset-0 z-10 overflow-hidden" />}
              <iframe
                key={frameId}
                ref={frame}
                onLoad={() => setLoadedFrame(frameId)}
                title={t('siteBuilder.editor.preview.frameTitle')}
                src={homepagePreviewUrl(audience, token, SURFACE_LAYOUT[surface], previewPath)}
                style={{
                  flexShrink: 0,
                  width: SURFACE_WIDTH[surface],
                  height: 760 / scale,
                  transform: `scale(${scale})`,
                  transformOrigin: 'top center',
                  border: 0,
                  background: 'white',
                }}
              />
            </div>
          ) : (
            (previewable || samplesPending) ? (
              <PreviewSkeleton className="h-[760px] overflow-hidden" />
            ) : (
              <div className="p-6 text-sm text-foreground-muted">{previewReason}</div>
            )
          )}
        </div>
        </div>

        <aside className="relative rounded-xl border border-border-default bg-surface-elevated p-3 space-y-3 min-w-0 xl:min-h-0 xl:overflow-y-auto xl:overscroll-contain [scrollbar-width:thin]">
          {busy && <div className="absolute inset-0 z-30 rounded-xl bg-[color-mix(in_srgb,var(--color-surface)_70%,transparent)]" aria-hidden />}
          <div className={`grid gap-1 ${canAi ? 'grid-cols-5' : 'grid-cols-4'}`}>
            {(
              [
                ['block', SlidersHorizontal],
                ...(canAi ? ([['ai', Sparkles]] as const) : []),
                ['add', Plus],
                ['templates', LayoutTemplate],
                ['theme', Palette],
              ] as const
            ).map(([id, Icon]) => (
              <button key={id} type="button" onClick={() => setPanel(id)} className={`flex flex-col items-center gap-0.5 rounded-md py-1.5 max-md:min-h-control text-[11px] ${panel === id ? 'bg-accent-500/10 text-accent-600' : 'text-foreground-muted hover:text-foreground'}`}>
                <Icon className="w-4 h-4" />
                {/* i18n-keys: admin.core.siteBuilder.editor.panels.* */}
                {t(`siteBuilder.editor.panels.${id}`)}
              </button>
            ))}
          </div>
          {panel === 'block' &&
            (block ? (
              <BlockInspector
                key={block.id}
                block={block}
                pageRef={ref}
                options={options}
                canWrite={canWrite}
                onChange={next => change(d => updateBlock(d, next.id, next))}
                onTemplatesChanged={() => api<{ builtIn: SiteTemplate[]; saved: SiteTemplate[] }>('/api/admin/site-builder/templates').then(r => r.ok && setTemplates(r.data))}
                pointed={pointed}
              />
            ) : (
              <p className="text-sm text-foreground-muted">{t('siteBuilder.editor.selectBlock')}</p>
            ))}
          {panel === 'ai' && doc && canAi && (
            <AiPanel
              doc={doc}
              pageRef={ref}
              block={block}
              pointed={pointed}
              picking={picking}
              onPickMode={() => setPicking(p => !p)}
              onApply={next => change(() => next)}
              theme={theme}
              onThemeChange={changeTheme}
              draftId={draftId}
              redo={pageRedo && { ...pageRedo, label: pageName(pageRedo.label) ?? pageRedo.label }}
              onRedo={canWrite && ref.page !== 'custom' ? () => void startRedo() : undefined}
            />
          )}
          {panel === 'add' && doc && (
            <BlockLibrary
              pageRef={ref}
              doc={doc}
              planTypes={planTypes}
              onAdd={addBlock}
              saved={templates?.saved}
              onAddSaved={canWrite ? addSavedBlock : undefined}
              onDeleteSaved={canWrite ? deleteTemplate : undefined}
              draggable={canWrite}
            />
          )}
          {panel === 'templates' && (
            <TemplatePanel templates={templates} pageRef={ref} canWrite={canWrite} onApply={applyTemplate} onSave={saveTemplate} onDelete={deleteTemplate} onApplyPack={applyPack} hasApp={hasApp} work={work} />
          )}
          {panel === 'theme' && (theme ? <ThemePanel theme={theme} canWrite={canWrite} onChange={changeTheme} /> : <PanelSkeleton cards={4} label={t('siteBuilder.editor.loadingTheme')} />)}
        </aside>
      </div>
      <DragOverlay dropAnimation={null}>
        {dnd.dragging ? (
          <div className="rounded-lg border border-accent-400 bg-surface px-3 py-2 text-sm font-medium text-foreground shadow-lg">{dnd.label || t('siteBuilder.editor.panels.block')}</div>
        ) : null}
      </DragOverlay>
      </DndContext>
    </div>
  )
}

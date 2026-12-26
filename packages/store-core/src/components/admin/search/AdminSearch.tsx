'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import {
  ArrowLeft,
  ArrowUpRight,
  Building2,
  ClipboardList,
  Clock,
  CornerDownLeft,
  FileText,
  FolderTree,
  Hash,
  LayoutGrid,
  Loader2,
  Lock,
  Moon,
  Package,
  PanelLeft,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Sun,
  Tag,
  TicketPercent,
  Truck,
  User,
  X,
} from 'lucide-react'
import { ap } from '@/lib/shared/admin-path'
import { useAdminHost } from '@/contexts/AdminHostContext'
import { useTheme } from '@/contexts/ThemeContext'
import { useAdminAgent } from '@/contexts/AdminAgentContext'
import { useScrollLock } from '@/components/admin/kit/dialog'
import { navIconFor } from '@/components/admin/AdminSidebarNav'
import { fuzzyMatch, rankEntries } from '@/lib/admin/search/match'
import { ENTITY_LIST_PAGES, clearRecent, loadRecent, pushRecent, visibleRecent, type RecentItem } from '@/lib/admin/search/recent'
import type { AdminEntityGroup, AdminSearchEntry } from '@/lib/admin/search/types'
import type { LocalizedSearchEntry } from '@/lib/admin/nav-i18n'
import { Highlight, Keys, formatCombo, isEditable } from './parts'
import { useAnchors } from '@/components/admin/anchors/AnchorProvider'
import { ANCHOR_GO } from '@/lib/admin/search/anchors'
import { arrowStep } from '@/lib/shared/reading-direction'

export { formatCombo }

/** Other UI can focus the search with `window.dispatchEvent(new Event(ADMIN_SEARCH_OPEN))`. */
export const ADMIN_SEARCH_OPEN = 'admin-search:open'

type Item =
  | { key: string; kind: 'nav'; entry: AdminSearchEntry; indices: number[] }
  | { key: string; kind: 'recent'; recent: RecentItem; entry?: AdminSearchEntry }
  | { key: string; kind: 'entity'; type: string; id: string; label: string; sublabel?: string; href: string }
  | { key: string; kind: 'link'; label: string; href: string }
  | { key: string; kind: 'command'; label: string; icon: ReactNode; run: () => void; keywords?: string[] }

interface Section {
  id: string
  label: string
  items: Item[]
  action?: { label: string; run: () => void }
}

type Surface = 'desktop' | 'mobile' | null

const ENTITY_ICONS: Record<string, ReactNode> = {
  orders: <ShoppingBag className="h-4 w-4" />,
  products: <Package className="h-4 w-4" />,
  customers: <User className="h-4 w-4" />,
  invoices: <FileText className="h-4 w-4" />,
  quotations: <ClipboardList className="h-4 w-4" />,
  purchase_orders: <Truck className="h-4 w-4" />,
  suppliers: <Building2 className="h-4 w-4" />,
  categories: <FolderTree className="h-4 w-4" />,
  brands: <Tag className="h-4 w-4" />,
  coupons: <TicketPercent className="h-4 w-4" />,
}
// These wear their page's icon in the sidebar.
const ENTITY_PAGES: Record<string, string> = { cash_sales: 'Cash sale', business_rfqs: 'Business RFQs', enquiries: 'Enquiries' }
const entityIcon = (type = ''): ReactNode => ENTITY_ICONS[type] ?? (ENTITY_PAGES[type] ? navIconFor(ENTITY_PAGES[type]) : undefined)

const NAV_LIMIT = 8
const ACTION_LIMIT = 4

function navIcon(entry?: LocalizedSearchEntry): ReactNode {
  if (!entry) return <Clock className="h-4 w-4" />
  if (entry.kind === 'action') return <Plus className="h-4 w-4" />
  if (entry.kind === 'component') return <Hash className="h-4 w-4" />
  // Icons are looked up by the English label; a translated entry carries it as iconKey.
  const name = entry.iconKey ?? (entry.kind === 'tab' ? entry.parent || entry.label : entry.label)
  return navIconFor(name) ?? <LayoutGrid className="h-4 w-4" />
}

function trail(entry: AdminSearchEntry, t: (key: string) => string): string {
  if (entry.kind === 'action') return t('search.quickAction')
  // A component's parent is its page › tab › section.
  const where = [entry.group, entry.kind === 'tab' || entry.kind === 'component' ? entry.parent : null].filter(Boolean).join(' › ')
  return entry.locked ? [where, t('search.notInPlan')].filter(Boolean).join(' · ') : where
}

/** 'purchase_orders' -> 'purchaseOrders' */
const entityKey = (type: string) => type.replace(/_(\w)/g, (_, c: string) => c.toUpperCase())

function labelOf(item?: Item): string | null {
  if (!item) return null
  if (item.kind === 'nav') return item.entry.label
  if (item.kind === 'recent') return item.recent.label
  if (item.kind === 'entity') return item.label
  return null
}

function hrefOf(item: Item): string | null {
  if (item.kind === 'nav') return item.entry.href
  if (item.kind === 'recent') return item.recent.href
  if (item.kind === 'entity' || item.kind === 'link') return item.href
  return null
}

interface Props {
  entries: AdminSearchEntry[]
  adminId: string
  onToggleSidebar?: () => void
}

/**
 * Global search in the admin top bar. Focusing it drops down the admin's history; typing predicts pages, tabs, actions
 * and records as they type, with the top prediction completed inline (Tab or → accepts it). On mobile the top bar
 * itself turns into the search field. Cmd/Ctrl+K or / focuses it from anywhere.
 */
export default function AdminSearch({ entries, adminId, onToggleSidebar }: Props) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const router = useRouter()
  const host = useAdminHost()
  const { resolvedTheme, toggleTheme } = useTheme()
  const agent = useAdminAgent()
  const desktopBox = useRef<HTMLDivElement>(null)
  const desktopInput = useRef<HTMLInputElement>(null)
  const mobileInput = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const listId = useId()
  const [surface, setSurface] = useState<Surface>(null)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [recent, setRecent] = useState<RecentItem[]>([])
  const [entityGroups, setEntityGroups] = useState<AdminEntityGroup[]>([])
  const [loading, setLoading] = useState(false)
  const [mac, setMac] = useState<boolean | null>(null)
  const anchors = useAnchors()
  // Sections and fields join the pages once loaded (on first open at the latest).
  const all = useMemo(() => (anchors.entries?.length ? [...entries, ...anchors.entries] : entries), [entries, anchors.entries])
  const loadAnchors = anchors.load
  useEffect(() => {
    if (surface) loadAnchors()
  }, [surface, loadAnchors])
  const cache = useRef(new Map<string, AdminEntityGroup[]>())
  const open = surface !== null
  useScrollLock(surface === 'mobile')

  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent))
    setRecent(loadRecent(adminId))
  }, [adminId])

  const close = useCallback(() => {
    setSurface(null)
    desktopInput.current?.blur()
  }, [])

  const focusSearch = useCallback(() => {
    if (window.matchMedia('(min-width: 1024px)').matches) {
      desktopInput.current?.focus()
      desktopInput.current?.select()
    } else {
      setSurface('mobile')
    }
  }, [])

  useEffect(() => {
    // Capture phase, so it wins over the store's own shortcuts (AdminShortcutHandler) on the same keys.
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        e.stopPropagation()
        focusSearch()
      } else if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !isEditable(e.target)) {
        e.preventDefault()
        focusSearch()
      }
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener(ADMIN_SEARCH_OPEN, focusSearch)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener(ADMIN_SEARCH_OPEN, focusSearch)
    }
  }, [focusSearch])

  useEffect(() => {
    if (surface === 'mobile') setTimeout(() => mobileInput.current?.focus(), 0)
  }, [surface])

  // Records, debounced; the last few queries are cached so backspacing is instant.
  const q = query.trim()
  useEffect(() => {
    if (!open || q.length < 2) {
      setEntityGroups([])
      setLoading(false)
      return
    }
    const hit = cache.current.get(q.toLowerCase())
    if (hit) {
      setEntityGroups(hit)
      setLoading(false)
      return
    }
    const ctrl = new AbortController()
    setLoading(true)
    const timer = setTimeout(() => {
      fetch(`/api/admin/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal, credentials: 'include' })
        .then(r => (r.ok ? r.json() : { groups: [] }))
        .then((d: { groups?: AdminEntityGroup[] }) => {
          const groups = d.groups || []
          cache.current.set(q.toLowerCase(), groups)
          if (cache.current.size > 30) cache.current.delete(cache.current.keys().next().value as string)
          setEntityGroups(groups)
          setLoading(false)
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setLoading(false)
        })
    }, 140)
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [q, open])

  const commands = useMemo<Extract<Item, { kind: 'command' }>[]>(() => {
    const out: Extract<Item, { kind: 'command' }>[] = [
      {
        key: 'cmd:theme',
        kind: 'command',
        label: resolvedTheme === 'dark' ? tc('theme.toLight') : tc('theme.toDark'),
        icon: resolvedTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />,
        run: toggleTheme,
        keywords: ['theme', 'dark', 'light', 'appearance'],
      },
    ]
    // The sidebar is desktop-only.
    if (onToggleSidebar && surface !== 'mobile') {
      out.push({ key: 'cmd:sidebar', kind: 'command', label: t('search.toggleSidebar'), icon: <PanelLeft className="h-4 w-4" />, run: onToggleSidebar, keywords: ['menu', 'nav', 'sidebar'] })
    }
    if (agent.enabled) {
      out.push({ key: 'cmd:agent', kind: 'command', label: t('search.openAgent'), icon: <Sparkles className="h-4 w-4" />, run: () => agent.openAgent(), keywords: ['assistant', 'chat', 'ai', 'agent'] })
    }
    return out
  }, [resolvedTheme, toggleTheme, onToggleSidebar, agent, surface, t, tc])

  const byId = useMemo(() => new Map(all.map(e => [e.id, e])), [all])
  const pageHrefs = useMemo(() => new Set(entries.filter(e => e.kind === 'page').map(e => e.href)), [entries])
  const shownRecent = useMemo(() => visibleRecent(recent, all), [recent, all])

  // i18n-keys: admin.core.search.entityTypes.*
  const entityName = useCallback(
    (type: string, fallback: string) => (t.has(`search.entityTypes.${entityKey(type)}`) ? t(`search.entityTypes.${entityKey(type)}`) : fallback),
    [t]
  )

  const sections = useMemo<Section[]>(() => {
    if (!q) {
      const out: Section[] = []
      if (shownRecent.length) {
        out.push({
          id: 'recent',
          label: t('search.recent'),
          items: shownRecent.map(r => ({ key: `recent:${r.id}`, kind: 'recent', recent: r, entry: byId.get(r.id) })),
          action: {
            label: tc('actions.clear'),
            run: () => {
              clearRecent(adminId)
              setRecent([])
            },
          },
        })
      } else {
        const pages = entries.filter(e => e.kind === 'page').slice(0, NAV_LIMIT)
        out.push({ id: 'pages', label: t('search.goTo'), items: pages.map(e => ({ key: e.id, kind: 'nav', entry: e, indices: [] })) })
      }
      const actions = entries.filter(e => e.kind === 'action').slice(0, ACTION_LIMIT)
      out.push({
        id: 'actions',
        label: t('search.quickActions'),
        items: [...actions.map(e => ({ key: e.id, kind: 'nav' as const, entry: e, indices: [] })), ...commands],
      })
      return out.filter(s => s.items.length)
    }

    const ranked = rankEntries(q, all, recent.map(r => r.id)).slice(0, NAV_LIMIT)
    const nav: Section = { id: 'nav', label: t('search.jumpTo'), items: ranked.map(r => ({ key: r.entry.id, kind: 'nav', entry: r.entry, indices: r.indices })) }
    const records: Section[] = entityGroups.map(g => ({
      id: `entity:${g.type}`,
      label: entityName(g.type, g.label),
      items: g.items.map(it => ({ key: `entity:${g.type}:${it.id}`, kind: 'entity', type: g.type, id: it.id, label: it.label, sublabel: it.sublabel, href: it.href })),
    }))
    const lower = q.toLowerCase()
    const cmd = commands.filter(c => c.label.toLowerCase().includes(lower) || c.keywords?.some(k => k.includes(lower)))
    const searchIn: Item[] = Object.entries(ENTITY_LIST_PAGES)
      .filter(([, p]) => p.searchable && pageHrefs.has(p.href))
      .slice(0, 3)
      // i18n-keys: admin.core.search.searchFor.*
      .map(([type, p]) => ({ key: `link:${type}`, kind: 'link', label: t(`search.searchFor.${entityKey(type)}`, { q }), href: `${p.href}?search=${encodeURIComponent(q)}` }))
    if (agent.enabled) {
      searchIn.push({ key: 'cmd:ask', kind: 'command', label: t('search.askAgent', { q }), icon: <Sparkles className="h-4 w-4" />, run: () => agent.openAgent({ prompt: q }) })
    }
    // Groups whose labels contain the query come first ("bolt" → products before orders that hold a bolt).
    const labelScore = (sec: Section) =>
      Math.max(0, ...sec.items.map(it => (it.kind === 'entity' ? fuzzyMatch(q, it.label)?.score ?? 0 : 0)).filter(n => n >= 100))
    const scored = records.map((sec, i) => ({ sec, i, score: labelScore(sec) })).sort((a, b) => b.score - a.score || a.i - b.i)
    // An exact record number leads, so typing it and pressing Enter opens it.
    const exact = scored.find(({ sec }) => sec.items[0]?.kind === 'entity' && (sec.items[0] as { label: string }).label.toLowerCase() === lower)
    const ordered = exact ? [exact.sec, nav, ...scored.filter(x => x !== exact).map(x => x.sec)] : [nav, ...scored.map(x => x.sec)]
    return [...ordered, { id: 'commands', label: t('search.commands'), items: cmd }, { id: 'more', label: t('search.more'), items: searchIn }].filter(s => s.items.length)
  }, [q, entries, all, recent, shownRecent, byId, commands, entityGroups, pageHrefs, agent, adminId, t, tc, entityName])

  const flat = useMemo(() => sections.flatMap(s => s.items), [sections])

  useEffect(() => {
    setActive(0)
  }, [q])
  useEffect(() => {
    if (active >= flat.length) setActive(Math.max(0, flat.length - 1))
  }, [flat.length, active])
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  // Inline prediction: the rest of the highlighted result's name when it starts with what was typed.
  const activeLabel = query && query === query.trimStart() ? labelOf(flat[active]) : null
  const ghost = activeLabel && activeLabel.length > query.length && activeLabel.toLowerCase().startsWith(query.toLowerCase()) ? activeLabel.slice(query.length) : ''

  const remember = useCallback(
    (item: Item) => {
      let r: RecentItem | null = null
      if (item.kind === 'nav') r = { id: item.entry.id, kind: item.entry.kind, label: item.entry.label, href: item.entry.href }
      else if (item.kind === 'recent') r = item.recent
      else if (item.kind === 'entity') r = { id: `entity:${item.type}:${item.id}`, kind: 'entity', label: item.label, href: item.href, type: item.type }
      if (r) setRecent(pushRecent(adminId, r))
    },
    [adminId]
  )

  const reset = () => {
    setQuery('')
    close()
  }

  const choose = (item: Item, newTab = false) => {
    if (item.kind === 'command') {
      reset()
      item.run()
      return
    }
    const href = hrefOf(item)
    if (!href) return
    remember(item)
    const url = ap(href, host)
    if (newTab) {
      window.open(url, '_blank', 'noopener')
      return
    }
    reset()
    router.push(url)
    // A component link on the page shown now changes only the hash: tell the highlighter.
    if (href.includes('#')) window.dispatchEvent(new CustomEvent(ANCHOR_GO, { detail: { href } }))
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (query && surface === 'desktop') setQuery('')
      else close()
      return
    }
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') setSurface(surface ?? 'desktop')
      return
    }
    const input = e.currentTarget
    const atEnd = input.selectionStart === input.value.length && input.selectionEnd === input.value.length
    if (ghost && (e.key === 'Tab' || (arrowStep(e.key, input) === 1 && atEnd)) && !e.shiftKey) {
      e.preventDefault()
      setQuery(activeLabel || query + ghost)
      return
    }
    if (!flat.length) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive(a => (a + 1) % flat.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive(a => (a - 1 + flat.length) % flat.length)
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault()
      const item = flat[active]
      if (item) choose(item, e.metaKey || e.ctrlKey)
    }
  }

  const optionId = (i: number) => `${listId}-opt-${i}`
  const comboProps = {
    value: query,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value),
    onKeyDown,
    role: 'combobox' as const,
    'aria-label': t('search.label'),
    'aria-expanded': open,
    'aria-controls': listId,
    'aria-autocomplete': 'both' as const,
    'aria-activedescendant': open && flat.length ? optionId(active) : undefined,
    autoComplete: 'off',
    autoCorrect: 'off',
    spellCheck: false,
    enterKeyHint: 'go' as const,
  }

  let index = -1
  const renderItem = (item: Item) => {
    index++
    const i = index
    const isActive = i === active
    let icon: ReactNode
    let label: ReactNode
    let meta: string | undefined
    let shortcut: string | undefined
    let locked = false
    if (item.kind === 'nav') {
      locked = !!item.entry.locked
      icon = navIcon(item.entry)
      label = <Highlight text={item.entry.label} indices={item.indices} />
      // The Quick actions header already says it when nothing is typed.
      meta = !q && item.entry.kind === 'action' ? undefined : trail(item.entry, t)
      shortcut = item.entry.shortcut
    } else if (item.kind === 'recent') {
      icon = item.recent.kind === 'entity' ? entityIcon(item.recent.type) ?? <Clock className="h-4 w-4" /> : navIcon(item.entry)
      label = item.recent.label
      const noun = item.recent.type ? ENTITY_LIST_PAGES[item.recent.type]?.noun : undefined
      meta = item.entry ? trail(item.entry, t) : noun && entityName(item.recent.type!, noun.replace(/^./, c => c.toUpperCase()))
      shortcut = item.entry?.shortcut
    } else if (item.kind === 'entity') {
      icon = entityIcon(item.type) ?? <FileText className="h-4 w-4" />
      label = item.label
      meta = item.sublabel
    } else if (item.kind === 'link') {
      icon = <Search className="h-4 w-4" />
      label = item.label
    } else {
      icon = item.icon
      label = item.label
    }
    const href = hrefOf(item)
    const name = item.kind === 'nav' ? item.entry.label : item.kind === 'recent' ? item.recent.label : item.label
    const cls = `flex w-full items-center gap-3 rounded-lg px-2.5 text-start outline-none h-12 sm:h-10 ${isActive ? 'bg-accent-500/10' : ''}`
    const body = (
      <>
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md [&_svg]:h-4 [&_svg]:w-4 ${
            isActive ? 'bg-accent-500/20 text-foreground' : 'bg-surface-secondary text-foreground-muted'
          }`}
        >
          {icon}
        </span>
        <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-baseline sm:gap-2">
          <span title={name} className={`truncate text-sm ${locked ? 'text-foreground-muted' : 'text-foreground'} ${isActive ? 'font-medium' : ''}`}>{label}</span>
          {meta && <span title={meta} className="truncate text-xs text-foreground-muted sm:shrink-[4]">{meta}</span>}
        </span>
        {shortcut && mac !== null && <Keys keys={formatCombo(shortcut, mac)} className="hidden shrink-0 sm:inline-flex" />}
        {locked && <Lock className="h-3.5 w-3.5 shrink-0 text-foreground-muted" aria-hidden />}
        {item.kind === 'link' && <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-foreground-muted" />}
        <CornerDownLeft className={`hidden h-3.5 w-3.5 shrink-0 text-foreground-muted sm:block ${isActive ? 'visible' : 'invisible'}`} aria-hidden />
      </>
    )
    const common = {
      id: optionId(i),
      role: 'option' as const,
      'aria-selected': isActive,
      'data-index': i,
      className: cls,
      tabIndex: -1,
      // Keep focus (and the caret) in the search field while clicking a result.
      onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
      onMouseMove: () => {
        if (active !== i) setActive(i)
      },
    }
    return href ? (
      <a
        key={item.key}
        {...common}
        href={ap(href, host)}
        onClick={e => {
          // New-tab clicks go to the browser; still remember the pick.
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) {
            remember(item)
            return
          }
          e.preventDefault()
          choose(item)
        }}
      >
        {body}
      </a>
    ) : (
      <button key={item.key} {...common} type="button" onClick={() => choose(item)}>
        {body}
      </button>
    )
  }

  const results = (
    <>
      <div ref={list} id={listId} role="listbox" aria-label={t('search.results')} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
        {sections.map(s => (
          <div key={s.id} role="group" aria-label={s.label} className="pb-2 last:pb-0">
            <div className="flex items-center justify-between px-2.5 pb-1 pt-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-foreground-muted">{s.label}</span>
              {s.action && (
                <button
                  type="button"
                  onMouseDown={e => e.preventDefault()}
                  onClick={s.action.run}
                  className="text-[11px] font-medium text-foreground-muted hover:text-foreground max-md:-my-2 max-md:-me-2 max-md:px-2 max-md:py-2"
                >
                  {s.action.label}
                </button>
              )}
            </div>
            {s.items.map(renderItem)}
          </div>
        ))}
        {!flat.length && (
          <div className="px-4 py-8 text-center">
            <p className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">{loading ? t('search.searching') : t('search.nothingMatches', { q })}</p>
            {!loading && <p className="mt-1 text-xs text-foreground-muted">{t('search.tryHint')}</p>}
          </div>
        )}
      </div>
      {mac !== null && (
        <div className="hidden shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-border-default px-4 py-2 text-[11px] text-foreground-muted sm:flex">
          <span className="inline-flex items-center gap-1.5">
            <Keys keys={['↑', '↓']} /> {t('search.move')}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Keys keys={['Tab']} /> {t('search.complete')}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Keys keys={['↵']} /> {t('search.open')}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Keys keys={[mac ? '⌘' : 'Ctrl', '↵']} /> {t('search.newTab')}
          </span>
          <span className="ms-auto inline-flex items-center gap-1.5">
            <Keys keys={['Esc']} /> {tc('actions.close')}
          </span>
        </div>
      )}
    </>
  )

  const openDesktop = surface === 'desktop'

  return (
    <div className="flex flex-1 justify-end lg:min-w-0 lg:justify-center lg:px-6">
      {/* Desktop: the search field lives in the top bar; results drop down from it. */}
      <div ref={desktopBox} className="relative hidden w-full max-w-xl lg:block">
        <div
          className={`relative flex h-8 items-center rounded-lg transition-colors duration-100 ${
            openDesktop ? 'bg-surface-elevated ring-2 ring-accent-500' : 'bg-white/10 ring-1 ring-inset ring-white/10 hover:bg-white/15'
          }`}
        >
          <Search className={`pointer-events-none absolute start-2.5 h-4 w-4 ${openDesktop ? 'text-foreground-muted' : 'text-white/60'}`} aria-hidden />
          {/* Ghost completion sits under the transparent input, aligned to the typed text. */}
          {openDesktop && ghost && (
            <div className="pointer-events-none absolute inset-y-0 start-0 end-20 flex items-center overflow-hidden whitespace-pre ps-9 text-sm" aria-hidden>
              <span className="invisible">{query}</span>
              <span className="text-foreground-muted">{ghost}</span>
            </div>
          )}
          <input
            ref={desktopInput}
            {...comboProps}
            onFocus={() => setSurface('desktop')}
            onBlur={e => {
              if (!desktopBox.current?.contains(e.relatedTarget as Node)) setSurface(null)
            }}
            placeholder={t('search.placeholder')}
            className={`relative h-full w-full min-w-0 bg-transparent ps-9 pe-20 text-sm focus:outline-none ${
              openDesktop ? 'text-foreground placeholder:text-foreground-muted' : 'cursor-pointer text-white placeholder:text-white/60'
            }`}
          />
          <span className="pointer-events-none absolute end-2 flex items-center gap-1.5">
            {openDesktop && loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-foreground-muted" aria-label={t('search.searchingRecords')} />}
            {!openDesktop && mac !== null && <Keys keys={[mac ? '⌘' : 'Ctrl', 'K']} dark />}
          </span>
        </div>
        {openDesktop && (
          <div
            onMouseDown={e => e.preventDefault()}
            className="absolute start-0 end-0 top-full z-[1100] mt-1.5 flex max-h-[min(560px,calc(100vh-5rem))] flex-col overflow-hidden rounded-xl border border-border-default bg-surface-elevated shadow-2xl"
          >
            {results}
          </div>
        )}
      </div>

      {/* Mobile: an icon that turns the top bar into the search field. */}
      <button
        type="button"
        onClick={() => setSurface('mobile')}
        aria-label={t('search.label')}
        className="relative hit-44 flex h-9 max-md:h-control w-9 max-md:w-control shrink-0 items-center justify-center rounded-lg text-white/80 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 lg:hidden"
      >
        <Search className="h-5 w-5" aria-hidden />
      </button>
      {surface === 'mobile' && (
        <div className="lg:hidden">
          <div className="fixed inset-x-0 top-0 z-[1100] flex h-12 items-center gap-1 bg-secondary-500 px-2 dark:bg-secondary-700">
            <button type="button" onClick={reset} aria-label={t('search.close')} className="flex h-10 max-md:h-control w-10 max-md:w-control shrink-0 items-center justify-center rounded-lg text-white/80 hover:bg-white/10">
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="relative flex h-9 min-w-0 flex-1 items-center rounded-lg bg-white/10">
              {ghost && (
                // globals.css sets a phone's inputs to 16px, whatever the page's base size.
                <div className="pointer-events-none absolute inset-y-0 start-0 end-9 flex items-center overflow-hidden whitespace-pre ps-3 text-base max-md:text-[16px]" aria-hidden>
                  <span className="invisible">{query}</span>
                  <span className="text-white/40">{ghost}</span>
                </div>
              )}
              <input
                ref={mobileInput}
                {...comboProps}
                placeholder={t('search.placeholder')}
                className="relative h-full w-full min-w-0 bg-transparent ps-3 pe-9 text-base text-white placeholder:text-white/50 focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('')
                    mobileInput.current?.focus()
                  }}
                  aria-label={t('search.clear')}
                  className="hit-44 absolute end-1 flex h-7 w-7 items-center justify-center rounded-md text-white/70"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
                </button>
              )}
            </div>
          </div>
          <div className="fixed inset-x-0 bottom-0 top-12 z-[1100] flex flex-col bg-surface-elevated">{results}</div>
        </div>
      )}
    </div>
  )
}

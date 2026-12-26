'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ArrowLeft, Clock, CornerDownLeft, FileText, Hash, LayoutGrid, Loader2, LifeBuoy, Moon, PanelLeft, Plus, Rocket, Search, Store, Sun, UserRound, UsersRound, X } from 'lucide-react'
import { useTheme } from '@/contexts/ThemeContext'
import { useScrollLock } from '@/components/admin/kit/dialog'
import { Highlight, Keys, formatCombo, isEditable } from '@/components/admin/search/parts'
import { fuzzyMatch, rankEntries } from '@/lib/admin/search/match'
import { clearRecent, loadRecent, pushRecent, visibleRecent, type RecentItem, type RecentScope } from '@/lib/admin/search/recent'
import type { AdminEntityGroup, AdminSearchEntry } from '@/lib/admin/search/types'
import { CONTROLLER_ENTITY_PAGES } from '@controller/lib/search/page-tabs'
import { useAnchors } from '@/components/admin/anchors/AnchorProvider'
import { ANCHOR_GO } from '@/lib/admin/search/anchors'
import { arrowStep } from '@/lib/shared/reading-direction'

/** Other UI can focus the search with `window.dispatchEvent(new Event(CONTROLLER_SEARCH_OPEN))`. */
export const CONTROLLER_SEARCH_OPEN = 'controller-search:open'

const RECENTS: RecentScope = { prefix: 'jeffi.controller.search.recent.', entityPages: CONTROLLER_ENTITY_PAGES }
const NAV_LIMIT = 8
const ACTION_LIMIT = 4

// Words for record kinds and groups; the English from lib/search stays the fallback.
// i18n-keys: controller.console.search.groups.*
// i18n-keys: controller.console.search.nouns.*
// i18n-keys: controller.console.search.storeTabs.*
const typeKey = (type: string) => (type === 'tenant_tabs' ? 'tenantTabs' : type)

type Item =
  | { key: string; kind: 'nav'; entry: AdminSearchEntry; indices: number[] }
  | { key: string; kind: 'recent'; recent: RecentItem; entry?: AdminSearchEntry }
  | { key: string; kind: 'entity'; type: string; id: string; label: string; sublabel?: string; href: string }
  | { key: string; kind: 'command'; label: string; icon: ReactNode; run: () => void; keywords?: string[] }

interface Section {
  id: string
  label: string
  items: Item[]
  action?: { label: string; run: () => void }
}

type Surface = 'desktop' | 'mobile' | null

const ENTITY_ICONS: Record<string, ReactNode> = {
  tenants: <Store className="h-4 w-4" />,
  tenant_tabs: <Store className="h-4 w-4" />,
  owners: <UserRound className="h-4 w-4" />,
  team: <UsersRound className="h-4 w-4" />,
  support: <LifeBuoy className="h-4 w-4" />,
  provisioning: <Rocket className="h-4 w-4" />,
}

function navIcon(entry?: AdminSearchEntry): ReactNode {
  if (!entry) return <Clock className="h-4 w-4" />
  if (entry.kind === 'action') return <Plus className="h-4 w-4" />
  if (entry.kind === 'component') return <Hash className="h-4 w-4" />
  return <LayoutGrid className="h-4 w-4" />
}

// A component's parent is its page › tab › section.
const trail = (e: AdminSearchEntry, quickAction: string) =>
  e.kind === 'action' ? quickAction : [e.group, e.kind === 'tab' || e.kind === 'component' ? e.parent : null].filter(Boolean).join(' › ')
const labelOf = (item?: Item) => (!item ? null : item.kind === 'nav' ? item.entry.label : item.kind === 'recent' ? item.recent.label : item.kind === 'entity' ? item.label : null)
const hrefOf = (item: Item) => (item.kind === 'nav' ? item.entry.href : item.kind === 'recent' ? item.recent.href : item.kind === 'entity' ? item.href : null)

interface Props {
  entries: AdminSearchEntry[]
  /** Keys the recents, so each member keeps their own. */
  userId: string
  onToggleSidebar?: () => void
}

/**
 * Global search in the controller top bar, the same field as the store admin's: focusing it drops down the member's
 * history; typing predicts pages, tabs, actions and records, with the top prediction completed inline (Tab or → accepts
 * it). Cmd/Ctrl+K or / focuses it from anywhere; on mobile an icon turns the bar into the field.
 */
export default function ControllerSearch({ entries, userId, onToggleSidebar }: Props) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const router = useRouter()
  const { resolvedTheme, toggleTheme } = useTheme()
  const box = useRef<HTMLDivElement>(null)
  const desktopInput = useRef<HTMLInputElement>(null)
  const mobileInput = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const listId = useId()
  const [surface, setSurface] = useState<Surface>(null)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [recent, setRecent] = useState<RecentItem[]>([])
  const [groups, setGroups] = useState<AdminEntityGroup[]>([])
  const [loading, setLoading] = useState(false)
  const [mac, setMac] = useState<boolean | null>(null)
  const cache = useRef(new Map<string, AdminEntityGroup[]>())
  const open = surface !== null
  const anchors = useAnchors()
  // Sections and fields join the pages once loaded (on first open at the latest).
  const all = useMemo(() => (anchors.entries?.length ? [...entries, ...anchors.entries] : entries), [entries, anchors.entries])
  const loadAnchors = anchors.load
  useEffect(() => {
    if (open) loadAnchors()
  }, [open, loadAnchors])
  useScrollLock(surface === 'mobile')

  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent))
    setRecent(loadRecent(userId, RECENTS))
  }, [userId])

  const close = useCallback(() => {
    setSurface(null)
    desktopInput.current?.blur()
  }, [])

  const focusSearch = useCallback(() => {
    if (window.matchMedia('(min-width: 1024px)').matches) {
      desktopInput.current?.focus()
      desktopInput.current?.select()
    } else setSurface('mobile')
  }, [])

  useEffect(() => {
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
    window.addEventListener(CONTROLLER_SEARCH_OPEN, focusSearch)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener(CONTROLLER_SEARCH_OPEN, focusSearch)
    }
  }, [focusSearch])

  useEffect(() => {
    if (surface === 'mobile') setTimeout(() => mobileInput.current?.focus(), 0)
  }, [surface])

  // Records, debounced; the last few queries are cached so backspacing is instant.
  const q = query.trim()
  useEffect(() => {
    if (!open || q.length < 2) {
      setGroups([])
      setLoading(false)
      return
    }
    const hit = cache.current.get(q.toLowerCase())
    if (hit) {
      setGroups(hit)
      setLoading(false)
      return
    }
    const ctrl = new AbortController()
    setLoading(true)
    const timer = setTimeout(() => {
      fetch(`/api/controller/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal, credentials: 'include' })
        .then(r => (r.ok ? r.json() : { groups: [] }))
        .then((d: { groups?: AdminEntityGroup[] }) => {
          const g = d.groups || []
          cache.current.set(q.toLowerCase(), g)
          if (cache.current.size > 30) cache.current.delete(cache.current.keys().next().value as string)
          setGroups(g)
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
    if (onToggleSidebar && surface !== 'mobile') {
      out.push({ key: 'cmd:sidebar', kind: 'command', label: t('search.toggleSidebar'), icon: <PanelLeft className="h-4 w-4" />, run: onToggleSidebar, keywords: ['menu', 'nav'] })
    }
    return out
  }, [resolvedTheme, toggleTheme, onToggleSidebar, surface, t, tc])

  const byId = useMemo(() => new Map(all.map(e => [e.id, e])), [all])
  const shownRecent = useMemo(() => visibleRecent(recent, all, RECENTS), [recent, all])

  const sections = useMemo<Section[]>(() => {
    if (!q) {
      const out: Section[] = []
      if (shownRecent.length) {
        out.push({
          id: 'recent',
          label: t('search.sections.recent'),
          items: shownRecent.map(r => ({ key: `recent:${r.id}`, kind: 'recent', recent: r, entry: byId.get(r.id) })),
          action: {
            label: tc('actions.clear'),
            run: () => {
              clearRecent(userId, RECENTS)
              setRecent([])
            },
          },
        })
      } else {
        const pages = entries.filter(e => e.kind === 'page').slice(0, NAV_LIMIT)
        out.push({ id: 'pages', label: t('search.sections.goTo'), items: pages.map(e => ({ key: e.id, kind: 'nav', entry: e, indices: [] })) })
      }
      const actions = entries.filter(e => e.kind === 'action').slice(0, ACTION_LIMIT)
      out.push({ id: 'actions', label: t('search.sections.quickActions'), items: [...actions.map(e => ({ key: e.id, kind: 'nav' as const, entry: e, indices: [] })), ...commands] })
      return out.filter(s => s.items.length)
    }
    const ranked = rankEntries(q, all, recent.map(r => r.id)).slice(0, NAV_LIMIT)
    const nav: Section = { id: 'nav', label: t('search.sections.jumpTo'), items: ranked.map(r => ({ key: r.entry.id, kind: 'nav', entry: r.entry, indices: r.indices })) }
    const groupName = (g: AdminEntityGroup) => {
      const key = `search.groups.${typeKey(g.type)}`
      if (!t.has(key)) return g.label
      if (g.type !== 'tenant_tabs') return t(key)
      // "Stores · <tab>": the tab is named by the results' ?tab=.
      const tab = g.items[0]?.href.split('?tab=')[1]
      return t(key, { tab: tab && t.has(`search.storeTabs.${tab}`) ? t(`search.storeTabs.${tab}`) : g.label.split(' · ')[1] ?? '' })
    }
    const records: Section[] = groups.map(g => ({
      id: `entity:${g.type}`,
      label: groupName(g),
      items: g.items.map(it => ({ key: `entity:${g.type}:${it.id}`, kind: 'entity', type: g.type, id: it.id, label: it.label, sublabel: it.sublabel, href: it.href })),
    }))
    const lower = q.toLowerCase()
    const cmd = commands.filter(c => c.label.toLowerCase().includes(lower) || c.keywords?.some(k => k.includes(lower)))
    // Record groups whose labels contain the query come first, like a page named for it.
    const labelScore = (sec: Section) => Math.max(0, ...sec.items.map(it => (it.kind === 'entity' ? fuzzyMatch(q, it.label)?.score ?? 0 : 0)).filter(n => n >= 100))
    const scored = records.map((sec, i) => ({ sec, i, score: labelScore(sec) })).sort((a, b) => b.score - a.score || a.i - b.i)
    return [nav, ...scored.map(x => x.sec), { id: 'commands', label: t('search.sections.commands'), items: cmd }].filter(s => s.items.length)
  }, [q, entries, all, recent, shownRecent, byId, commands, groups, userId, t, tc])

  const flat = useMemo(() => sections.flatMap(s => s.items), [sections])

  useEffect(() => {
    setActive(0)
  }, [q])
  useEffect(() => {
    if (active >= flat.length) setActive(Math.max(0, flat.length - 1))
  }, [flat.length, active])
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView?.({ block: 'nearest' })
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
      if (r) setRecent(pushRecent(userId, r, RECENTS))
    },
    [userId]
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
    if (newTab) {
      window.open(href, '_blank', 'noopener')
      return
    }
    reset()
    router.push(href)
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
    if (item.kind === 'nav') {
      icon = navIcon(item.entry)
      label = <Highlight text={item.entry.label} indices={item.indices} />
      meta = !q && item.entry.kind === 'action' ? undefined : trail(item.entry, t('search.quickAction'))
    } else if (item.kind === 'recent') {
      icon = item.recent.kind === 'entity' ? ENTITY_ICONS[item.recent.type || ''] ?? <Clock className="h-4 w-4" /> : navIcon(item.entry)
      label = item.recent.label
      const type = item.recent.type
      const noun = type && t.has(`search.nouns.${typeKey(type)}`) ? t(`search.nouns.${typeKey(type)}`) : type ? CONTROLLER_ENTITY_PAGES[type]?.noun : undefined
      meta = item.entry ? trail(item.entry, t('search.quickAction')) : noun
    } else if (item.kind === 'entity') {
      icon = ENTITY_ICONS[item.type] ?? <FileText className="h-4 w-4" />
      label = item.label
      meta = item.sublabel
    } else {
      icon = item.icon
      label = item.label
    }
    const href = hrefOf(item)
    const common = {
      id: optionId(i),
      role: 'option' as const,
      'aria-selected': isActive,
      'data-index': i,
      className: `flex w-full items-center gap-3 rounded-lg px-2.5 text-start outline-none h-12 sm:h-10 ${isActive ? 'bg-accent-500/10' : ''}`,
      tabIndex: -1,
      // Keep focus (and the caret) in the search field while clicking a result.
      onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
      onMouseMove: () => {
        if (active !== i) setActive(i)
      },
    }
    const body = (
      <>
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md [&_svg]:h-4 [&_svg]:w-4 ${isActive ? 'bg-accent-500/20 text-foreground' : 'bg-surface-secondary text-foreground-muted'}`}>{icon}</span>
        <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-baseline sm:gap-2">
          <span title={labelOf(item) ?? undefined} className={`truncate text-sm text-foreground ${isActive ? 'font-medium' : ''}`}>{label}</span>
          {meta && <span title={meta} className="truncate text-xs text-foreground-muted sm:shrink-[4]">{meta}</span>}
        </span>
        <CornerDownLeft className={`hidden h-3.5 w-3.5 shrink-0 text-foreground-muted sm:block ${isActive ? 'visible' : 'invisible'}`} aria-hidden />
      </>
    )
    return href ? (
      <a
        key={item.key}
        {...common}
        href={href}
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
                <button type="button" onMouseDown={e => e.preventDefault()} onClick={s.action.run} className="text-[11px] font-medium text-foreground-muted hover:text-foreground">
                  {s.action.label}
                </button>
              )}
            </div>
            {s.items.map(renderItem)}
          </div>
        ))}
        {!flat.length && (
          <div className="px-4 py-8 text-center">
            <p className="break-words text-sm font-medium text-foreground">{loading ? t('search.searching') : t('search.noMatches', { query: q })}</p>
            {!loading && <p className="mt-1 text-xs text-foreground-muted">{t('search.emptyHint')}</p>}
          </div>
        )}
      </div>
      {mac !== null && (
        <div className="hidden shrink-0 items-center gap-4 border-t border-border-default px-4 py-2 text-[11px] text-foreground-muted sm:flex">
          <span className="inline-flex items-center gap-1.5"><Keys keys={['↑', '↓']} /> {t('search.keys.move')}</span>
          <span className="inline-flex items-center gap-1.5"><Keys keys={['Tab']} /> {t('search.keys.complete')}</span>
          <span className="inline-flex items-center gap-1.5"><Keys keys={['↵']} /> {t('search.keys.open')}</span>
          <span className="inline-flex items-center gap-1.5"><Keys keys={formatCombo('mod+enter', mac).map(k => (k === 'ENTER' ? '↵' : k))} /> {t('search.keys.newTab')}</span>
          <span className="ms-auto inline-flex items-center gap-1.5"><Keys keys={['Esc']} /> {tc('actions.close')}</span>
        </div>
      )}
    </>
  )

  const openDesktop = surface === 'desktop'

  return (
    <div className="flex flex-1 justify-end lg:min-w-0 lg:justify-center lg:px-6">
      <div ref={box} className="relative hidden w-full max-w-xl lg:block">
        <div className={`relative flex h-8 items-center rounded-lg transition-colors duration-100 ${openDesktop ? 'bg-surface-elevated ring-2 ring-accent-500' : 'bg-white/10 ring-1 ring-inset ring-white/10 hover:bg-white/15'}`}>
          <Search className={`pointer-events-none absolute start-2.5 h-4 w-4 ${openDesktop ? 'text-foreground-muted' : 'text-white/60'}`} aria-hidden />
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
              if (!box.current?.contains(e.relatedTarget as Node)) setSurface(null)
            }}
            placeholder={t('search.placeholder')}
            className={`relative h-full w-full min-w-0 bg-transparent ps-9 pe-20 text-sm focus:outline-none ${openDesktop ? 'text-foreground placeholder:text-foreground-muted' : 'cursor-pointer text-white placeholder:text-white/60'}`}
          />
          <span className="pointer-events-none absolute end-2 flex items-center gap-1.5">
            {openDesktop && loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-foreground-muted" aria-label={t('search.searchingRecords')} />}
            {!openDesktop && mac !== null && <Keys keys={[mac ? '⌘' : 'Ctrl', 'K']} dark />}
          </span>
        </div>
        {openDesktop && (
          <div onMouseDown={e => e.preventDefault()} className="absolute start-0 end-0 top-full z-[1100] mt-1.5 flex max-h-[min(560px,calc(100vh-5rem))] flex-col overflow-hidden rounded-xl border border-border-default bg-surface-elevated shadow-2xl">
            {results}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => setSurface('mobile')}
        aria-label={t('search.label')}
        className="flex h-9 max-md:h-control w-9 max-md:w-control shrink-0 items-center justify-center rounded-lg text-white/80 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 lg:hidden"
      >
        <Search className="h-5 w-5" aria-hidden />
      </button>
      {surface === 'mobile' && (
        <div className="lg:hidden">
          <div className="fixed inset-x-0 top-0 z-[1100] flex h-12 items-center gap-1 bg-secondary-500 px-2 dark:bg-secondary-700">
            <button type="button" onClick={reset} aria-label={t('search.closeSearch')} className="flex h-10 max-md:h-control w-10 max-md:w-control shrink-0 items-center justify-center rounded-lg text-white/80 hover:bg-white/10">
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="relative flex h-9 min-w-0 flex-1 items-center rounded-lg bg-white/10">
              {ghost && (
                <div className="pointer-events-none absolute inset-y-0 start-0 end-9 flex items-center overflow-hidden whitespace-pre ps-3 text-base" aria-hidden>
                  <span className="invisible">{query}</span>
                  <span className="text-white/40">{ghost}</span>
                </div>
              )}
              <input ref={mobileInput} {...comboProps} placeholder={t('search.placeholder')} className="relative h-full w-full min-w-0 bg-transparent ps-3 pe-9 text-base text-white placeholder:text-white/50 focus:outline-none" />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('')
                    mobileInput.current?.focus()
                  }}
                  aria-label={t('search.clearSearch')}
                  className="absolute end-1 flex h-7 w-7 items-center justify-center rounded-md text-white/70 hit-44"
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

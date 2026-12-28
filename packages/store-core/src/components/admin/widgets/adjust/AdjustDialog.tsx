'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { arrayMove } from '@dnd-kit/sortable'
import { ArrowLeft, RotateCcw } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { CardLook } from '@/components/admin/kit/card-slot'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton } from '@/components/admin/kit/form'
import { useSheetMenu, useSheetQuestion } from '@/components/admin/kit/in-sheet'
import { useIsMobile } from '@/hooks/useIsMobile'
import { numberDef } from '@/lib/dashboards/defs'
import { newWidgetId } from '@/lib/dashboards/layout'
import { fitShows } from '@/lib/dashboards/shape'
import { MAX_WIDGETS, type CatalogMeta, type SeriesSpec, type WidgetConfig } from '@/lib/dashboards/types'
import { arrowStep } from '@/lib/shared/reading-direction'
import type { WidgetContext } from '../query'
import { QuietAreas } from '../quiet'
import { useCatalog, useWidgetHost, useWidgetText } from '../stores'
import { WidgetCell } from '../WidgetGrid'
import { BoardsTab } from './BoardsTab'
import { Covers, DatesTab } from './DatesTab'
import { DownloadMenu, useDownloads } from './DownloadMenu'
import type { Newer, SaveResult } from '../boards'
import { fromDef, goalFormat, groupsFor, newCard, onTop, pageCard, seriesOf, sharedDims, similarTo, tidy, withType, type BuiltinInfo } from './edit'
import { FiltersTab } from './FiltersTab'
import { GoalTab } from './GoalTab'
import { Library } from './Library'
import { LookTab } from './LookTab'
import { Menu, type MenuItem } from './Menu'
import { NameTab } from './NameTab'
import { NumbersField } from './NumbersField'
import { ChartOptions } from './ShowsField'
import { Preview } from './Preview'
import { HiddenCards, Strip, type StripCard } from './Strip'
import { TypePictures } from './TypePictures'
import { ValuesTab } from './ValuesTab'

// The settings of a card, beside the card as it will look, with all cards of its section under it. Nothing is saved
// until Save.

export interface AdjustDialogProps {
  onClose: () => void
  /** Area key: its first word says which values come first. */
  area: string
  kind: 'kpis' | 'blocks'
  widgets: WidgetConfig[]
  /** The card to open; without it the first. */
  start?: string
  /** The page's own cards, also those switched off. */
  builtins?: BuiltinInfo[]
  /** Draws a page card with its settings. */
  builtin?: (cfg: WidgetConfig) => ReactNode | null
  lookFor: (cfg: WidgetConfig) => CardLook
  ctx: WidgetContext
  /** A card, or the whole section, as it stands on the page. */
  onPage?: (id?: string) => HTMLElement | null
  /** Whose dates a card follows. */
  follow?: 'page' | 'dashboard'
  /** `since`: the version given in `version`, or the newer one this person went on from. */
  onSave: (widgets: WidgetConfig[], since?: string) => Promise<SaveResult>
  /** The cards as read (a shared board's updatedAt). A save by someone else since then comes back as Newer, after the
   * caller shows their version in `widgets`. */
  version?: string
  /** Drops this person's own layout (given when there is one). */
  onReset?: () => Promise<string | null>
  /** Saves the layout as everyone's default. */
  onPublish?: (widgets: WidgetConfig[]) => Promise<string | null>
  /** Removes everyone's default (given when there is one). */
  onUnpublish?: () => Promise<string | null>
  /** Keeps the cards as a new named board of the section (given where sections have boards). */
  onSaveAs?: (name: string, widgets: WidgetConfig[]) => Promise<string | null>
}

type Tab = 'values' | 'look' | 'dates' | 'filters' | 'goal' | 'name' | 'boards' | 'cards'

/** Types that can carry a goal and rules that colour the value. */
const GOALS = new Set(['tile', 'number', 'progress', 'gauge'])

export function AdjustDialog(props: AdjustDialogProps) {
  return useWidgetHost().catalog ? <WithCatalog {...props} /> : <Editor {...props} />
}

function WithCatalog(props: AdjustDialogProps) {
  const { catalog } = useCatalog()
  const { measure } = useWidgetText()
  return <Editor {...props} catalog={catalog} measure={measure} />
}

/** `catalog`: null while it loads. Where there is none, it and `measure` are left out and no word of the catalog is asked for. */
function Editor({
  onClose,
  area,
  kind,
  widgets,
  start,
  builtins = [],
  builtin = () => null,
  lookFor,
  ctx,
  onPage,
  follow = 'page',
  onSave,
  version,
  onReset,
  onPublish,
  onUnpublish,
  onSaveAs,
  catalog,
  measure,
}: AdjustDialogProps & { catalog?: CatalogMeta | null; measure?: (id: string) => string }) {
  const t = useTranslations('admin.adjust')
  // On a phone nothing opens over the sheet but a field's own list: its questions and its "…" stay inside it.
  const { ask, asking, dismiss, foot } = useSheetQuestion()
  const phone = useIsMobile()
  // A saved card the page doesn't have right now stays saved, out of sight.
  const there = (w: WidgetConfig) => !w.builtin || builtins.some((b) => b.id === w.builtin)
  const [first, setFirst] = useState(widgets)
  const [draft, setDraft] = useState(widgets)
  /** The version the next save goes on from, and someone's newer one that a save met. */
  const [since, setSince] = useState(version)
  const [newer, setNewer] = useState<Newer | null>(null)
  const [current, setCurrent] = useState<string | null>(() => (widgets.find((w) => w.id === start && there(w)) ?? widgets.find(there))?.id ?? null)
  const [adding, setAdding] = useState(current === null)
  const [picked, setPicked] = useState<Tab | null>(null)
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Every value a card had before a type with room for fewer, so trying the types loses none. */
  const kept = useRef(new Map<string, SeriesSpec[]>())
  const [pageWidth] = useState(() => onPage?.()?.offsetWidth || 1040)

  const cards = draft.filter(there)
  const cfg = (!adding && cards.find((w) => w.id === current)) || null
  /** The page's card this one is, or was before it got values of its own. */
  const page = cfg ? builtins.find((b) => b.id === (cfg.builtin ?? cfg.id)) : undefined
  const info = cfg?.builtin ? page : undefined
  const pageOf = (w: WidgetConfig) => builtins.find((b) => b.id === w.builtin)
  const defaultName = (w: WidgetConfig) => (w.builtin ? pageOf(w)?.label || t('pageCard') : w.series?.[0]?.label || (w.series?.[0] && measure ? measure(w.series[0].measure) : t('newCard')))
  const nameOf = (w: WidgetConfig) => w.title || defaultName(w)
  const isKpi = (w: WidgetConfig) => (w.builtin ? !!pageOf(w)?.kpi : w.type === 'tile')
  /** Stands in a row of KPI cards, which sizes its cards itself. */
  const inRow = (w: WidgetConfig) => kind === 'kpis' && (!!w.builtin || w.type === 'tile')
  const hidden = builtins.filter((b) => !draft.some((w) => (w.builtin ?? w.id) === b.id))
  const groups = useMemo(() => (catalog ? groupsFor(area, catalog.groups) : []), [area, catalog])
  const similar = useMemo(() => (catalog && measure && page?.label ? similarTo(page.label, catalog.measures.map((m) => ({ id: m.id, name: measure(m.id) }))) : []), [catalog, measure, page?.label])

  const adds = (m: string) => !!catalog?.measures.find((x) => x.id === m)?.adds
  // A setting the card no longer has room for goes with the change, not out of sight.
  const change = (next: WidgetConfig) => setDraft((l) => l.map((w) => (w.id === current ? (catalog ? fitShows(next, adds) : next) : w)))
  const choose = (id: string) => {
    setCurrent(id)
    setAdding(false)
    if (picked === 'cards') setPicked(null)
  }
  const put = (w: WidgetConfig, at = draft.length) => {
    setDraft((l) => [...l.slice(0, at), w, ...l.slice(at)])
    choose(w.id)
  }
  /** Back to its place among the page's cards. */
  const bringBack = (b: BuiltinInfo) => {
    const before = builtins.slice(0, builtins.indexOf(b)).reverse()
    const at = before.map((x) => draft.findIndex((w) => (w.builtin ?? w.id) === x.id)).find((i) => i >= 0) ?? -1
    put(pageCard(b), at + 1)
  }
  const takeOut = () => {
    const i = cards.findIndex((w) => w.id === current)
    const next = cards[i + 1] ?? cards[i - 1]
    setDraft((l) => l.filter((w) => w.id !== current))
    if (next) setCurrent(next.id)
    else setAdding(true)
  }

  const run = async (fn: () => Promise<SaveResult>) => {
    setBusy(true)
    setError(null)
    const res = await fn()
    setBusy(false)
    if (res && typeof res === 'object') setNewer(res)
    else if (res) setError(res)
    else onClose()
  }
  /** Someone's newer version, as the page now shows it, with this person's changes on top; the next save goes on from it. */
  const loadNewer = () => {
    if (!newer) return
    const merged = onTop(widgets, first, draft)
    setDraft(merged)
    setFirst(widgets)
    setSince(newer.version)
    setNewer(null)
    if (!merged.some((w) => w.id === current)) setCurrent(merged.find(there)?.id ?? null)
  }
  // The board moved on while this was open: by this person's own change of it (its name, who sees it), the cards are the
  // same and the save goes on from there; other cards are someone's newer version.
  useEffect(() => {
    if (newer || version === since) return
    if (JSON.stringify(widgets) === JSON.stringify(first)) setSince(version)
    else if (version) setNewer({ version })
  }, [version, since, newer, widgets, first])
  const publish = async () => {
    if (await ask({ title: t('publish'), message: t('publishConfirm'), confirmLabel: t('publish') })) run(() => onPublish!(draft.map(tidy)))
  }
  const unpublish = async () => {
    if (await ask({ message: t('unpublishConfirm'), confirmLabel: t('unpublish') })) run(onUnpublish!)
  }

  /** The page's number as a value of the catalog, when it is one (lib/dashboards/defs). */
  const def = page && catalog?.measures.some((m) => m.id === numberDef(area, page.id)?.m) ? numberDef(area, page.id) : undefined
  /** What the settings of values work on: a page card with a definition counts as drawn from it, which a change makes it. */
  const own = cfg?.builtin && def ? fromDef(cfg, def, !!page?.kpi) : cfg

  // The page's card goes back to how the page has it; one built here, to how it was when this opened.
  const origin = cfg && (page ? pageCard(page) : first.find((w) => w.id === cfg.id))
  const resets: MenuItem[] = []
  if (origin && JSON.stringify(origin) !== JSON.stringify(cfg)) resets.push({ label: t('resetCard'), onClick: () => change(origin) })
  if (onReset) resets.push({ label: t('resetAll'), onClick: async () => (await ask({ title: t('resetAll'), message: t('resetAllConfirm'), confirmLabel: t('reset') })) && run(onReset) })
  if (onUnpublish) resets.push({ label: t('unpublish'), onClick: unpublish })
  const downloadProps = { cfg: cfg && own ? tidy(own) : null, name: cfg ? nameOf(cfg) : '', el: () => (cfg && onPage?.(cfg.id)) ?? null, ctx, adds, onError: setError }
  const downloads = useDownloads(downloadProps)
  // A phone keeps Save alone at the foot of the sheet, in reach of the thumb; the rest is behind "…" at its top.
  const more: MenuItem[] = phone ? [...downloads, ...(onPublish ? [{ label: t('publish'), onClick: publish }] : []), ...resets] : []
  const menu = useSheetMenu({ label: t('more'), items: more, disabled: busy })
  // Going back puts away an open question or the list of "…" before it closes the sheet.
  const close = async () => {
    if (busy || dragging) return
    if (asking) return dismiss()
    if (menu.open) return menu.close()
    const same = JSON.stringify(draft) === JSON.stringify(first)
    if (same || (await ask({ message: t('discard'), confirmLabel: t('discardYes'), cancelLabel: t('keepEditing') }))) onClose()
  }

  const draw = (w: WidgetConfig) => <WidgetCell cfg={tidy(w)} ctx={ctx} builtin={builtin} look={lookFor(tidy(w))} />
  const strip = (
    <Strip
      cards={cards.map((w): StripCard => {
        const tile = isKpi(w) || inRow(w)
        // A page's chart is copied from the page; everything else is cheap to draw again.
        return { cfg: w, name: nameOf(w), tile, ofPage: builtins.some((b) => b.id === (w.builtin ?? w.id)), ...(w.builtin && !tile ? { onPage: () => onPage?.(w.id) ?? null } : { draw: () => draw(w) }) }
      })}
      current={cfg?.id ?? null}
      onChoose={choose}
      dragging={dragging}
      onDrag={setDragging}
      onMove={(id, to) => setDraft((l) => arrayMove(l, l.findIndex((w) => w.id === id), l.findIndex((w) => w.id === to)))}
      // A page's card is copied as the catalogue value it is, under its name on the page.
      onCopy={cfg && own && !own.builtin && draft.length < MAX_WIDGETS ? () => put({ ...own, id: newWidgetId(), ...(cfg.builtin && !own.title && page?.label && { title: page.label }) }, draft.indexOf(cfg) + 1) : undefined}
      onRemove={takeOut}
      hidden={hidden}
      onShow={bringBack}
      onAdd={catalog && draft.length < MAX_WIDGETS ? () => setAdding(true) : undefined}
    />
  )

  const series = own ? seriesOf(own) : []
  const dims = catalog ? sharedDims(catalog, series) : []
  const tabs: Tab[] = []
  if (cfg && own) {
    if (catalog !== undefined) tabs.push('values')
    tabs.push('look')
    if (catalog && series.length) tabs.push('dates', 'filters')
    if (catalog && !own.builtin && GOALS.has(own.type)) tabs.push('goal')
    tabs.push('name')
    if (onSaveAs) tabs.push('boards')
    if (phone) tabs.push('cards')
  }
  // A page's chart has no value to choose from the start: its look comes first.
  const tab = picked && tabs.includes(picked) ? picked : info && !info.kpi ? 'look' : tabs[0]
  const panel = useRef<HTMLDivElement>(null)
  // On a phone the panel takes the focus: a tab would show its keyboard ring to a finger.
  useEffect(() => {
    if (phone) panel.current?.focus({ preventScroll: true })
  }, [phone])
  useEffect(() => {
    if (panel.current) panel.current.scrollTop = 0
  }, [tab, cfg?.id])

  let body: ReactNode
  if (!cfg) {
    body = (
      <div className="space-y-5">
        {cards.length > 0 && (
          <button type="button" onClick={() => setAdding(false)} className="control-sm -ms-2 text-foreground-secondary hover:bg-surface-secondary">
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {t('back')}
          </button>
        )}
        {phone && <HiddenCards cards={hidden} onShow={bringBack} />}
        {catalog ? (
          <Library catalog={catalog} groups={groups} ctx={ctx} onAdd={(id) => put(newCard(id, kind === 'kpis' || !!catalog.measures.find((m) => m.id === id)?.snapshot))} />
        ) : catalog === null ? (
          <Loading />
        ) : (
          <p className="text-sm text-foreground-muted">{t('noCards')}</p>
        )}
      </div>
    )
  } else if (tab === 'cards') body = strip
  else if (tab === 'boards') body = <BoardsTab area={area} kind={kind} draft={draft.map(tidy)} onSaveAs={onSaveAs!} onDone={onClose} ask={ask} />
  else if (tab === 'values') body = catalog ? <ValuesTab cfg={cfg} onChange={change} page={page} def={def} catalog={catalog} groups={groups} similar={similar} ctx={ctx} /> : <Loading />
  else if (tab === 'look') {
    const pick = (type: WidgetConfig['type']) => {
      // The page's own tile stays the page's while it is picked again.
      if (cfg.builtin && type === 'tile' && page?.kpi) return
      const base = own ?? cfg
      const all = kept.current.get(cfg.id)
      const now = base.series ?? []
      // What was put away is this card's only while its main value is the same.
      const full = all && all[0].measure === now[0]?.measure && all.length > now.length ? all : now
      kept.current.set(cfg.id, full)
      change(withType(base, type, dims, full))
    }
    body = (
      <LookTab
        cfg={cfg}
        onChange={change}
        page={info}
        types={catalog && own && !own.builtin && <TypePictures cfg={tidy(cfg.builtin ? { ...own, type: page?.kpi ? 'tile' : own.type } : own)} ctx={ctx} dims={dims} onPick={pick} />}
        numbers={catalog && series.length > 0 && <NumbersField cfg={cfg} onChange={change} />}
        chart={catalog && !cfg.builtin && <ChartOptions cfg={cfg} onChange={change} />}
      />
    )
  } else if (tab === 'dates') body = <DatesTab cfg={own!} onChange={change} ctx={ctx} follow={follow} />
  else if (tab === 'filters') body = <FiltersTab cfg={own!} onChange={change} dims={dims} ctx={ctx} />
  else if (tab === 'goal') body = <GoalTab key={cfg.id} cfg={own!} onChange={change} format={goalFormat(own!, catalog)} />
  else body = <NameTab cfg={cfg} onChange={change} page={info} name={defaultName(cfg)} tiles={inRow(cfg)} linked={catalog !== undefined} />

  const preview = cfg && !(phone && tab === 'cards') && (
    <Preview cfg={cfg} tile={inRow(cfg)} phoneOnly={phone} pageWidth={pageWidth} cardWidth={onPage?.(cfg.id)?.offsetWidth} caption={series.length > 0 && <Covers cfg={cfg} ctx={ctx} />}>
      {isKpi(cfg) ? (
        <div className="kpi-grid">
          <div>{draw(cfg)}</div>
        </div>
      ) : (
        draw(cfg)
      )}
    </Preview>
  )

  return (
    <QuietAreas.Provider value>
      <Dialog
        open
        onClose={close}
        size="full"
        dismissible={!busy && !dragging}
        title={cfg ? t('adjust', { name: nameOf(cfg) }) : catalog === undefined ? t('section') : t('addCard')}
        footer={
          foot || (
            <>
              {error && (
                <p role="alert" className="basis-full text-sm text-red-600 dark:text-red-400">
                  {error}
                </p>
              )}
              {newer && (
                <p role="alert" data-part="newer" className="basis-full line-clamp-2 break-words text-sm text-foreground">
                  {t('newer')}
                </p>
              )}
              {!phone && resets.length > 0 && <Menu label={t('reset')} icon={<RotateCcw className="h-4 w-4" aria-hidden />} items={resets} named disabled={busy} />}
              {!phone && cfg && own && <DownloadMenu {...downloadProps} />}
              {!phone && onPublish && (
                <FormButton type="button" variant="secondary" disabled={busy} onClick={publish}>
                  {t('publish')}
                </FormButton>
              )}
              {newer ? (
                <FormButton type="button" onClick={loadNewer} className="max-md:flex-1">
                  {t('loadNewer')}
                </FormButton>
              ) : (
                <FormButton type="button" pending={busy} onClick={() => run(() => onSave(draft.map(tidy), since))} className="max-md:flex-1">
                  {t('save')}
                </FormButton>
              )}
            </>
          )
        }
        headerActions={menu.button || undefined}
      >
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          {(preview || !phone) && (
            <div className="max-h-[38%] min-w-0 shrink-0 space-y-8 overflow-y-auto border-b border-border-default bg-surface-secondary p-4 md:max-h-[45%] md:p-6 lg:max-h-none lg:flex-1 lg:border-b-0 lg:border-e">
              {preview}
              {!phone && strip}
            </div>
          )}
          <div className="flex min-h-0 flex-1 flex-col lg:w-[30rem] lg:flex-none">
            {menu.list ? (
              <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">{menu.list}</div>
            ) : (
              <>
                {tabs.length > 0 && <Tabs tabs={tabs} value={tab} onChange={setPicked} focused={!phone} />}
                <div ref={panel} {...(cfg && { role: 'tabpanel', 'aria-label': t(`tabs.${tab}`) })} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto p-4 focus:outline-none md:p-5">
                  {body}
                </div>
              </>
            )}
          </div>
        </div>
      </Dialog>
    </QuietAreas.Provider>
  )
}

function Tabs({ tabs, value, onChange, focused }: { tabs: Tab[]; value: Tab; onChange: (t: Tab) => void; focused: boolean }) {
  // i18n-keys: admin.adjust.tabs.*
  const t = useTranslations('admin.adjust')
  const row = useRef<HTMLDivElement>(null)
  const focus = (id: Tab) => row.current?.querySelector<HTMLElement>(`[data-tab="${id}"]`)?.focus({ preventScroll: true })
  const opened = useRef(focused && value)
  // Wider than a phone, the row scrolls sideways: a fade at an edge says there are more tabs that way.
  const [edges, setEdges] = useState({ start: false, end: false })
  const measure = () => {
    const el = row.current
    if (!el) return
    const at = Math.abs(el.scrollLeft)
    setEdges({ start: at > 2, end: at + el.clientWidth < el.scrollWidth - 2 })
  }
  // The pop-up opens on its tabs, not in the first field, which would open its list.
  useEffect(() => {
    if (opened.current) focus(opened.current)
  }, [])
  useEffect(() => {
    measure()
    const el = row.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [tabs.length])
  useEffect(() => {
    row.current?.querySelector<HTMLElement>(`[data-tab="${value}"]`)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [value])
  return (
    <div className="relative shrink-0">
      <div
        ref={row}
        role="tablist"
        aria-label={t('settings')}
        onScroll={measure}
        className="flex shrink-0 overflow-x-auto border-b border-border-default px-3 pt-2 max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden"
        onKeyDown={(e) => {
          const step = arrowStep(e.key, e.currentTarget)
          if (!step) return
          const next = tabs[(tabs.indexOf(value) + step + tabs.length) % tabs.length]
          onChange(next)
          focus(next)
        }}
      >
        {tabs.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            data-tab={id}
            aria-selected={id === value}
            tabIndex={id === value ? 0 : -1}
            onClick={() => onChange(id)}
            className={`h-control shrink-0 whitespace-nowrap border-b-2 px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500 ${id === value ? 'border-accent-500 font-semibold text-foreground' : 'border-transparent text-foreground-muted hover:text-foreground'}`}
          >
            {t(`tabs.${id}`)}
          </button>
        ))}
      </div>
      {edges.start && <span aria-hidden data-edge="start" className="pointer-events-none absolute inset-y-0 start-0 w-8 bg-gradient-to-r from-surface-elevated to-transparent md:hidden rtl:bg-gradient-to-l" />}
      {edges.end && <span aria-hidden data-edge="end" className="pointer-events-none absolute inset-y-0 end-0 w-8 bg-gradient-to-l from-surface-elevated to-transparent md:hidden rtl:bg-gradient-to-r" />}
    </div>
  )
}

const Loading = () => <div className="h-40 animate-pulse rounded-xl bg-surface-secondary" />

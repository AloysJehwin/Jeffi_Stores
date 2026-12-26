'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { Bot, Boxes, ChevronLeft, ChevronRight, Cog, LayoutGrid, Search, Shuffle, Split, StickyNote, UserCheck, Zap, type LucideIcon } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { TextInput } from '@/components/admin/kit/form'
import { SHORTCUT_HELP } from './canvas/shortcuts'
import { blockPresets, type BlockPreset } from './block-presets'
import { CATEGORY_STYLE } from './graph-utils'
import { iconFor } from './node-icons'
import { useNodeText } from './node-text'
import { dropOf, encodeDrop, groupEntries, inItemsGroup, itemsGroups, itemsRegroup, listedIn, mainItems, PALETTE_GROUPS, paletteItems, searchItems, type PaletteDrop, type PaletteGroup, type PaletteItem } from './palette-model'

export const DRAG_TYPE = 'application/x-wf-node'

const GROUP_ICON: Record<PaletteGroup, LucideIcon> = { triggers: Zap, ai: Bot, apps: LayoutGrid, data: Shuffle, flow: Split, core: Cog, human: UserCheck }
const ROW = 'flex h-control w-full items-center gap-2 rounded-lg border border-border-default bg-surface px-3 text-start text-sm text-foreground hover:bg-surface-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 disabled:opacity-50'
const HEADING = 'mb-1 text-[11px] font-semibold uppercase tracking-wide text-foreground-muted'

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')

/** A block's name and description in the viewer's language; the older builders keep their old keys. */
// i18n-keys: controller.workflows.palette.blocks.*
// i18n-keys: controller.workflows.palette.builders.*
function useBlockText() {
  const tw = useTranslations('controller.workflows')
  return (b: BlockPreset) => {
    const key = b.legacy ? `palette.builders.${b.legacy.slice(b.legacy.indexOf('.') + 1)}` : `palette.blocks.${b.id}`
    return { label: tw.has(`${key}.label`) ? tw(`${key}.label`) : b.label, description: tw.has(`${key}.description`) ? tw(`${key}.description`) : b.description }
  }
}

/**
 * The node creator, as n8n's: search first; with nothing typed, the groups (AI, App actions, Data transformation, Flow, Core,
 * Human in the loop, Triggers), each opening to its apps and nodes, an app opening to its actions. Blocks are listed at the foot.
 * Click or drag to add; an action is added with its resource and operation set.
 */
export default function Palette({ onAdd, onAddBlock, onAddNote, disabled, itemsMode }: {
  /** An items workflow: the nodes are grouped as their specs say (Flow, Data transformation, Core, Files, Triggers). */
  itemsMode?: boolean
  onAdd: (drop: PaletteDrop) => void
  onAddBlock?: (id: string) => void
  onAddNote?: () => void
  disabled?: boolean
}) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<{ group: PaletteGroup; app?: string; named?: string } | null>(null)
  const tw = useTranslations('controller.workflows')
  const words = useNodeText()
  const blockText = useBlockText()
  // Items-only nodes (n8n core) cannot run on the older engine, so a legacy workflow never lists them.
  const items = useMemo(() => mainItems(paletteItems(words)).filter(listedIn(itemsMode)).map(i => (itemsMode ? itemsRegroup(i) : i)), [words, itemsMode])
  const named = useMemo(() => (itemsMode ? itemsGroups(items) : []), [itemsMode, items])
  // What the specs' groups do not hold keeps today's groups.
  const legacy = useMemo(() => (itemsMode ? items.filter(i => !inItemsGroup(i)) : items), [itemsMode, items])
  const blocks = blockPresets().map(b => ({ preset: b, ...blockText(b) }))
  const t = q.trim().toLowerCase()
  const foundItems = useMemo(() => (t ? searchItems(items, q) : []), [items, q, t])
  const foundBlocks = t ? blocks.filter(b => [b.label, b.description, b.preset.label, b.preset.description].some(s => s.toLowerCase().includes(t))) : []

  const tile = (item: PaletteItem) => {
    const Icon = iconFor(item.spec)
    return (
      <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded ${CATEGORY_STYLE[item.category].tile}`}>
        <Icon size={12} aria-hidden />
      </span>
    )
  }
  const itemRow = (item: PaletteItem, withApp = false) => (
    <li key={item.id}>
      <button
        type="button"
        data-testid={`palette-item-${item.id}`}
        draggable={!disabled}
        disabled={disabled}
        title={[item.title, item.description].filter(Boolean).join(': ')}
        onDragStart={ev => {
          ev.dataTransfer.setData(DRAG_TYPE, encodeDrop(dropOf(item)))
          ev.dataTransfer.effectAllowed = 'move'
        }}
        onClick={() => onAdd(dropOf(item))}
        className={ROW}
      >
        {tile(item)}
        <span className="min-w-0 flex-1 truncate">{withApp ? item.title : item.label}</span>
        {item.hint && !withApp && <span className="max-w-[40%] shrink-0 truncate text-xs text-foreground-muted">{item.hint}</span>}
      </button>
    </li>
  )
  const blockRow = (b: (typeof blocks)[number]) => (
    <li key={b.preset.id}>
      <button
        type="button"
        data-testid={`palette-block-${b.preset.id}`}
        draggable={!disabled}
        disabled={disabled}
        title={`${b.label}: ${b.description}`}
        onDragStart={ev => {
          ev.dataTransfer.setData(DRAG_TYPE, encodeDrop({ block: b.preset.id }))
          ev.dataTransfer.effectAllowed = 'move'
        }}
        onClick={() => onAddBlock?.(b.preset.id)}
        className={`${ROW} border-dashed border-violet-400/60`}
      >
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300">
          <Boxes size={12} aria-hidden />
        </span>
        <span className="min-w-0 flex-1 truncate">{b.label}</span>
      </button>
    </li>
  )
  const back = (title: string, to: () => void) => (
    <button type="button" data-testid="palette-back" onClick={to} className="flex h-control w-full items-center gap-1.5 rounded-lg px-1 text-start text-sm font-medium text-foreground hover:bg-surface-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
      <ChevronLeft size={14} className="shrink-0 text-foreground-muted" aria-hidden />
      <span className="min-w-0 truncate">{title}</span>
    </button>
  )
  const opener = (key: string, icon: ReactNode, label: string, count: number, onClick: () => void) => (
    <li key={key}>
      <button type="button" data-testid={key} onClick={onClick} className={ROW}>
        {icon}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span className="shrink-0 text-xs text-foreground-muted">{count}</span>
        <ChevronRight size={14} className="shrink-0 text-foreground-muted" aria-hidden />
      </button>
    </li>
  )

  let body: ReactNode
  if (t) {
    body =
      foundItems.length || foundBlocks.length ? (
        <>
          {foundItems.length > 0 && <ul className="space-y-1" data-testid="palette-results">{foundItems.map(i => itemRow(i, true))}</ul>}
          {foundBlocks.length > 0 && (
            <section>
              <h3 className={HEADING}>{tw('palette.blocksTitle')}</h3>
              <ul className="space-y-1">{foundBlocks.map(blockRow)}</ul>
            </section>
          )}
        </>
      ) : (
        <p className="text-xs text-foreground-muted">{tw('palette.noMatch')}</p>
      )
  } else if (open?.named) {
    const list = named.find(g => g.name === open.named)?.items ?? []
    body = (
      <div className="space-y-1" data-testid={`palette-named-${slug(open.named)}`}>
        {back(open.named, () => setOpen(null))}
        <ul className="space-y-1">{list.map(i => itemRow(i))}</ul>
      </div>
    )
  } else if (open?.app) {
    const { group, app } = open
    const list = groupEntries(legacy, group).flatMap(e => (e.kind === 'app' && e.name === app ? e.items : []))
    body = (
      <div className="space-y-1" data-testid={`palette-app-${slug(app)}`}>
        {back(app, () => setOpen({ group }))}
        <ul className="space-y-1">{list.map(i => itemRow(i))}</ul>
      </div>
    )
  } else if (open) {
    // i18n-keys: controller.workflows.palette.group.*
    body = (
      <div className="space-y-1" data-testid={`palette-group-${open.group}`}>
        {back(tw(`palette.group.${open.group}`), () => setOpen(null))}
        <ul className="space-y-1">
          {groupEntries(legacy, open.group).map(e => {
            if (e.kind === 'node') return itemRow(e.item)
            const first = e.items[0]
            return opener(`palette-app-open-${slug(e.name)}`, tile(first), e.name, e.items.length, () => setOpen({ group: open.group, app: e.name }))
          })}
        </ul>
      </div>
    )
  } else {
    body = (
      <>
        <ul className="space-y-1">
          {named.map(g => opener(`palette-named-open-${slug(g.name)}`, <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-surface-secondary text-foreground-secondary"><Cog size={12} aria-hidden /></span>, g.name, g.items.length, () => setOpen({ group: 'core', named: g.name })))}
          {PALETTE_GROUPS.map(g => {
            const Icon = GROUP_ICON[g]
            const count = legacy.filter(i => i.group === g).length
            return count ? opener(`palette-open-${g}`, <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-surface-secondary text-foreground-secondary"><Icon size={12} aria-hidden /></span>, tw(`palette.group.${g}`), count, () => setOpen({ group: g })) : null
          })}
        </ul>
        {blocks.length > 0 && (
          <section data-testid="palette-blocks">
            <h3 className={HEADING}>{tw('palette.blocksTitle')}</h3>
            <ul className="space-y-1">{blocks.map(blockRow)}</ul>
          </section>
        )}
      </>
    )
  }

  return (
    <div className="space-y-3" data-testid="palette">
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-foreground-muted" aria-hidden />
        <TextInput aria-label={tw('palette.searchAria')} className="ps-8" placeholder={tw('palette.searchPlaceholder')} value={q} onChange={e => setQ(e.target.value)} />
      </div>
      {onAddNote && !t && !open && (
        <button type="button" disabled={disabled} onClick={onAddNote} title={tw('palette.stickyNote')} className="flex h-control w-full items-center gap-2 rounded-lg border border-dashed border-border-default bg-surface px-3 text-start text-sm text-foreground hover:bg-surface-secondary disabled:opacity-50">
          <StickyNote size={14} aria-hidden className="shrink-0" /> <span className="truncate">{tw('palette.stickyNote')}</span>
        </button>
      )}
      {body}
      <details className="text-[11px] text-foreground-muted">
        <summary className="cursor-pointer">{tw('palette.shortcutsTitle')}</summary>
        <dl className="mt-1 space-y-0.5">
          {SHORTCUT_HELP.map(h => (
            <div key={h.keys} className="flex justify-between gap-2">
              <dt className="min-w-0 break-words">{tw(`palette.shortcut.${h.id}`)}</dt>
              <dd className="shrink-0 font-mono">{h.keys}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  )
}

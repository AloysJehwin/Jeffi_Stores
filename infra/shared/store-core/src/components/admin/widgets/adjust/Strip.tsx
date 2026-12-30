'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ArrowLeft, ArrowRight, Copy, EyeOff, Plus, Trash2, type LucideIcon } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { WidgetConfig } from '@/lib/dashboards/types'
import type { BuiltinInfo } from './edit'
import { inert } from './Preview'

// All cards of the section, small: press one to adjust it, drag it to move it.

/** Two of them fit side by side on a phone. */
const FRAME = 152
/** Width a chart is drawn at before it is made small. */
const FULL = 480

const small = (width: number) => ({ width, transform: `scale(${FRAME / width})`, transformOrigin: 'calc(50% - 50% * var(--forward, 1)) 0' })

export interface StripCard {
  cfg: WidgetConfig
  name: string
  /** Draws the card; without it, the card on the page is copied. */
  draw?: () => ReactNode
  /** The card as it stands on the page. */
  onPage?: () => HTMLElement | null
  tile: boolean
  /** The page has this card: it can be hidden, not removed. */
  ofPage: boolean
}

export function Strip({
  cards,
  current,
  onChoose,
  onMove,
  dragging,
  onDrag,
  onCopy,
  onRemove,
  hidden,
  onShow,
  onAdd,
}: {
  cards: StripCard[]
  current: string | null
  onChoose: (id: string) => void
  onMove: (id: string, to: string) => void
  dragging: boolean
  onDrag: (on: boolean) => void
  /** Without it the chosen card can't be copied. */
  onCopy?: () => void
  onRemove: () => void
  /** Page cards that are switched off. */
  hidden: BuiltinInfo[]
  onShow: (card: BuiltinInfo) => void
  onAdd?: () => void
}) {
  const t = useTranslations('admin.adjust')
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    // Enter opens a card, Space picks it up.
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates, keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] } })
  )
  const say = ({ active, over }: { active: { id: string | number }; over?: { id: string | number } | null }) => {
    const card = cards.find((c) => c.cfg.id === active.id)
    return card && t('place', { name: card.name, place: cards.findIndex((c) => c.cfg.id === (over ?? active).id) + 1, count: cards.length })
  }
  const at = cards.findIndex((c) => c.cfg.id === current)
  const here = cards[at]
  const tool = (label: string, Icon: LucideIcon, onClick: () => void, off = false) => (
    <button type="button" aria-label={label} title={label} disabled={off} onClick={onClick} className="control-sm control-icon text-foreground-muted hover:bg-surface-secondary hover:text-foreground disabled:pointer-events-none disabled:opacity-30">
      <Icon className="h-4 w-4 rtl:rotate-180" />
    </button>
  )
  return (
    <section
      aria-label={t('section')}
      className="min-w-0"
      onKeyDown={(e) => {
        if (!dragging || e.key !== 'Escape') return
        // Puts the card back. The pop-up keeps Escape to itself, so the drag, which listens on the document, is told.
        e.stopPropagation()
        document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }))
      }}
    >
      <div className="mb-3 flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('section')}</h3>
          {cards.length > 1 && <p className="text-xs text-foreground-muted">{t('order')}</p>}
        </div>
        {here && (
          <div className="flex items-center gap-0.5">
            {tool(t('earlier'), ArrowLeft, () => onMove(here.cfg.id, cards[at - 1].cfg.id), at === 0)}
            {tool(t('later'), ArrowRight, () => onMove(here.cfg.id, cards[at + 1].cfg.id), at === cards.length - 1)}
            {onCopy && tool(t('copy'), Copy, onCopy)}
            {here.ofPage ? tool(t('hide'), EyeOff, onRemove) : tool(t('remove'), Trash2, onRemove)}
          </div>
        )}
      </div>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        accessibility={{ announcements: { onDragStart: say, onDragOver: say, onDragEnd: say, onDragCancel: say }, screenReaderInstructions: { draggable: t('dragHelp') } }}
        onDragStart={() => onDrag(true)}
        onDragCancel={() => onDrag(false)}
        onDragEnd={({ active, over }) => {
          onDrag(false)
          if (over && over.id !== active.id) onMove(String(active.id), String(over.id))
        }}
      >
        <SortableContext items={cards.map((c) => c.cfg.id)} strategy={rectSortingStrategy}>
          <ul className="flex flex-wrap gap-3">
            {cards.map((c) => (
              <Thumb key={c.cfg.id} card={c} on={c.cfg.id === current} onChoose={() => onChoose(c.cfg.id)} />
            ))}
            {onAdd && (
              <li className="list-none max-md:w-full">
                <button
                  type="button"
                  onClick={onAdd}
                  className="flex min-h-[5.25rem] w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border-default px-3 text-xs font-medium text-accent-500 hover:bg-surface-secondary md:w-[9.5rem]"
                >
                  <Plus className="h-4 w-4" aria-hidden />
                  {t('addCard')}
                </button>
              </li>
            )}
          </ul>
        </SortableContext>
      </DndContext>
      <HiddenCards cards={hidden} onShow={onShow} className="mt-4" />
    </section>
  )
}

/** The page's cards that are switched off, to bring back. */
export function HiddenCards({ cards, onShow, className = '' }: { cards: BuiltinInfo[]; onShow: (card: BuiltinInfo) => void; className?: string }) {
  const t = useTranslations('admin.adjust')
  if (!cards.length) return null
  return (
    <div className={className}>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-foreground-muted">{t('hidden')}</h3>
      <div className="flex flex-wrap gap-2">
        {cards.map((b) => {
          const name = b.label || t('pageCard')
          return (
            <button key={b.id} type="button" onClick={() => onShow(b)} aria-label={t('show', { name })} title={t('show', { name })} className="control-sm border border-border-default bg-surface-elevated text-foreground-secondary hover:bg-surface-secondary max-md:h-auto max-md:min-h-control max-md:py-1">
              <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {/* A phone wraps a long name rather than cutting it. */}
              <span className="max-w-[12rem] truncate max-md:max-w-none max-md:whitespace-normal max-md:break-words max-md:text-start">{name}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Thumb({ card, on, onChoose }: { card: StripCard; on: boolean; onChoose: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: card.cfg.id })
  return (
    <li ref={setNodeRef} className={`relative list-none ${isDragging ? 'z-10 opacity-80' : ''}`} style={{ width: FRAME, transform: CSS.Translate.toString(transform), transition }}>
      <div ref={inert} aria-hidden className={`overflow-hidden rounded-xl ${card.tile ? 'h-full [&>*]:h-full' : 'h-24 border border-border-default bg-surface-elevated'}`}>
        {card.tile && card.draw ? card.draw() : card.draw ? <div style={small(FULL)}>{card.draw()}</div> : <Snapshot of={card.onPage} />}
      </div>
      {!card.tile && <p className="mt-1 truncate text-xs text-foreground-secondary max-md:line-clamp-2 max-md:whitespace-normal max-md:break-words">{card.name}</p>}
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-pressed={on}
        aria-label={card.name}
        onClick={onChoose}
        className={`absolute inset-0 cursor-grab touch-manipulation rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${on ? 'ring-2 ring-accent-500' : 'hover:ring-2 hover:ring-border-default'}`}
      />
    </li>
  )
}

const COPIED_NOT = ['id', 'name', 'data-widget', 'data-widget-area', 'data-tour']

/** A still picture of a card that is on the page: drawing it a second time would load its data again. */
function Snapshot({ of }: { of?: () => HTMLElement | null }) {
  const box = useRef<HTMLDivElement>(null)
  const find = useRef(of)
  find.current = of
  useEffect(() => {
    const card = find.current?.()
    if (!card || !box.current) return
    const copy = card.cloneNode(true) as HTMLElement
    copy.querySelectorAll('iframe, video, audio, script, [data-adjust-ui]').forEach((el) => el.remove())
    // The page keeps its names to itself: two radio groups of one name would share their choice.
    for (const el of [copy, ...copy.querySelectorAll('*')]) COPIED_NOT.forEach((a) => el.removeAttribute(a))
    Object.assign(box.current.style, { width: `${card.offsetWidth}px`, transform: `scale(${FRAME / (card.offsetWidth || FULL)})` })
    box.current.replaceChildren(copy)
  }, [])
  return <div ref={box} style={small(FULL)} />
}

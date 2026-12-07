'use client'

import { useMemo, useState } from 'react'
import { Boxes, Search, StickyNote } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { TextInput } from '@/components/admin/kit/form'
import { BUILDERS } from '@controller/lib/outreach/workflows/builders'
import { NODE_CATEGORIES } from '@controller/lib/outreach/workflows/node-manifest'
import { SHORTCUT_HELP } from './canvas/shortcuts'
import { CATEGORY_ICON, CATEGORY_STYLE, paletteEntries, toolArea } from './graph-utils'
import { useNodeText } from './node-text'

export const DRAG_TYPE = 'application/x-wf-node'

/** Section order: triggers, calls, the AI Agent and its tools, speech, builders, Showcase, messages; the other categories follow. */
const SECTIONS = ['trigger', 'calls', 'agent', 'voice', 'builders', 'showcase', 'message'] as const
const SECTION_CATEGORIES: readonly string[] = ['trigger', 'voice', 'showcase', 'message']

/** The node types by category. The search sits in the field, its matches listed right under it; click or drag to add. */
export default function Palette({ onAdd, onAddNote, disabled }: { onAdd: (type: string) => void; onAddNote?: () => void; disabled?: boolean }) {
  const [q, setQ] = useState('')
  const tw = useTranslations('controller.workflows')
  const words = useNodeText()
  const entries = useMemo(() => paletteEntries(words), [words])
  const t = q.trim().toLowerCase()
  const match = (e: (typeof entries)[number]) => !t || e.type.includes(t) || [e.label, e.description, ...e.english].some(s => s.toLowerCase().includes(t))
  // The Agent section: the AI Agent first, then the tools that are not catalog ones (http, workflow), then the catalog tools by area.
  // i18n-keys: controller.workflows.palette.toolArea.*
  const subGroups = useMemo(() => {
    const subs = entries.filter(e => e.subNode && match(e))
    const area = (e: (typeof entries)[number]) => (e.subNode === 'tool' ? toolArea(e.type) : null)
    const areas = [...new Set(subs.map(area).filter((a): a is string => !!a))]
    const groups = [
      { key: 'agent', title: '', list: subs.filter(e => e.subNode === 'agent') },
      { key: 'custom', title: tw('palette.customTools'), list: subs.filter(e => e.subNode === 'tool' && !area(e)) },
      ...areas.map(a => ({ key: a, title: tw.has(`palette.toolArea.${a}`) ? tw(`palette.toolArea.${a}`) : a, list: subs.filter(e => area(e) === a) })),
    ]
    return groups.filter(g => g.list.length)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, t, tw])
  const speech = entries.filter(e => (e.subNode === 'stt' || e.subNode === 'tts') && match(e))
  // i18n-keys: controller.workflows.palette.builders.*
  const builders = Object.entries(BUILDERS)
    .map(([type, b]) => {
      const k = `palette.builders.${type.slice(type.indexOf('.') + 1)}`
      return { type, label: tw.has(`${k}.label`) ? tw(`${k}.label`) : b.label, description: tw.has(`${k}.description`) ? tw(`${k}.description`) : b.description, english: [b.label, b.description] }
    })
    .filter(b => !t || b.type.includes(t) || [b.label, b.description, ...b.english].some(s => s.toLowerCase().includes(t)))
  const item = (e: (typeof entries)[number]) => {
    const Icon = CATEGORY_ICON[e.category]
    return (
      <li key={e.type}>
        <button
          type="button"
          draggable={!disabled}
          disabled={disabled}
          title={[e.label, e.description].filter(Boolean).join(': ')}
          onDragStart={ev => {
            ev.dataTransfer.setData(DRAG_TYPE, e.type)
            ev.dataTransfer.effectAllowed = 'move'
          }}
          onClick={() => onAdd(e.type)}
          className="flex h-control w-full items-center gap-2 rounded-lg border border-border-default bg-surface px-3 text-left text-sm text-foreground hover:bg-surface-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 disabled:opacity-50"
        >
          <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded ${CATEGORY_STYLE[e.category].tile}`}>
            <Icon size={12} aria-hidden />
          </span>
          <span className="truncate">{e.label}</span>
        </button>
      </li>
    )
  }
  const list = (key: string, title: string, items: (typeof entries)[number][]) =>
    items.length ? (
      <section key={key} data-testid={`palette-${key}`}>
        <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{title}</h3>
        <ul className="space-y-1">{items.map(e => item(e))}</ul>
      </section>
    ) : null
  const agentSection = subGroups.length > 0 && (
    <section key="agent" data-testid="palette-agents-tools">
      <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{tw('palette.section.agent')}</h3>
      <div className="space-y-2">
        {subGroups.map(g => (
          <div key={g.key}>
            {g.title && <h4 className="mb-1 truncate text-[10px] font-medium text-foreground-muted" title={g.title}>{g.title}</h4>}
            <ul className="space-y-1">{g.list.map(e => item(e))}</ul>
          </div>
        ))}
      </div>
    </section>
  )
  const buildersSection = builders.length > 0 && (
    <section key="builders" data-testid="palette-builders">
      <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{tw('palette.buildersTitle')}</h3>
      <ul className="space-y-1">
        {builders.map(b => (
          <li key={b.type}>
            <button
              type="button"
              draggable={!disabled}
              disabled={disabled}
              title={`${b.label}: ${b.description}`}
              onDragStart={ev => {
                ev.dataTransfer.setData(DRAG_TYPE, b.type)
                ev.dataTransfer.effectAllowed = 'move'
              }}
              onClick={() => onAdd(b.type)}
              className="flex h-control w-full items-center gap-2 rounded-lg border border-dashed border-violet-400/60 bg-surface px-3 text-left text-sm text-foreground hover:bg-surface-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 disabled:opacity-50"
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                <Boxes size={12} aria-hidden />
              </span>
              <span className="truncate">{b.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
  return (
    <div className="space-y-3" data-testid="palette">
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-foreground-muted" aria-hidden />
        <TextInput aria-label={tw('palette.searchAria')} className="pl-8" placeholder={tw('palette.searchPlaceholder')} value={q} onChange={e => setQ(e.target.value)} />
      </div>
      {onAddNote && !t && (
        <button type="button" disabled={disabled} onClick={onAddNote} title={tw('palette.stickyNote')} className="flex h-control w-full items-center gap-2 rounded-lg border border-dashed border-border-default bg-surface px-3 text-left text-sm text-foreground hover:bg-surface-secondary disabled:opacity-50">
          <StickyNote size={14} aria-hidden className="shrink-0" /> <span className="truncate">{tw('palette.stickyNote')}</span>
        </button>
      )}
      {SECTIONS.map(sec => {
        if (sec === 'builders') return buildersSection
        if (sec === 'agent') return agentSection
        if (sec === 'voice') return list('voice', tw('palette.section.voice'), speech)
        const cat = sec === 'calls' ? 'voice' : sec
        const mains = entries.filter(e => e.category === cat && !e.subNode && match(e))
        return list(sec, tw(sec === 'calls' ? 'palette.section.calls' : sec === 'trigger' ? 'palette.section.triggers' : `categories.${cat}`), mains)
      })}
      {NODE_CATEGORIES.filter(cat => !SECTION_CATEGORIES.includes(cat)).map(cat => list(cat, tw(`categories.${cat}`), entries.filter(e => e.category === cat && !e.subNode && match(e))))}
      {t && !entries.some(match) && !builders.length && <p className="text-xs text-foreground-muted">{tw('palette.noMatch')}</p>}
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

'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ArrowDown, ArrowUp, Columns3, GripVertical } from 'lucide-react'
import { arrangeColumns, columnId, encodeColumnChoice, type ArrangedColumn, type ListColumnMeta } from '@jeffi/list-filters/client'
import Toggle from '@/components/ui/Toggle'
import { useIsMobile } from '@/hooks/useIsMobile'
import { Dialog } from './dialog'
import { useActionToast } from './toast'
import { useColumnLabel, useListColumnsState, type StandardColumn } from './own-columns'

// The Columns icon of a list's filter row: tick the columns to show, drag (or move) them into order,
// "Standard" brings back the list's own. Saved for the person on the server; shown only where a
// table of the list offers its columns (DataTable `ownColumns`). On a phone a switch per column and
// up / down, no dragging.

interface Row extends ArrangedColumn {
  label: string
}

function rowsOf(std: StandardColumn[], choice: string[] | undefined, extra: ListColumnMeta[], label: (m: ListColumnMeta) => string) {
  const keys = std.map(c => c.key)
  const extras = new Set(extra.map(m => m.key))
  // A hidden column keeps the place it would have if shown; extras not chosen follow at the end.
  const order = arrangeColumns(
    keys,
    choice?.map(e => e.replace(/^-/, '')),
    new Set(),
    extras
  )
  const shown = new Set(arrangeColumns(keys, choice, new Set(), extras).map(columnId))
  for (const m of extra) if (!order.some(o => o.extra && o.key === m.key)) order.push({ key: m.key, extra: true })
  const rows: Row[] = order.map(c => ({ ...c, label: c.extra ? label(extra.find(m => m.key === c.key)!) : (std.find(s => s.key === c.key)?.label ?? c.key) }))
  return { rows, shown }
}

function ColumnRow({ row, index, count, on, onToggle, onMove, phone }: { row: Row; index: number; count: number; on: boolean; onToggle: () => void; onMove: (d: -1 | 1) => void; phone: boolean }) {
  const t = useTranslations('admin.kit')
  const id = columnId(row)
  const { setNodeRef, setActivatorNodeRef, listeners, attributes, transform, transition, isDragging } = useSortable({ id })
  const iconBtn = 'control-sm control-icon text-foreground-muted hover:bg-surface-secondary hover:text-foreground disabled:opacity-30'
  const moves = (
    <>
      <button type="button" className={iconBtn} disabled={index === 0} onClick={() => onMove(-1)} aria-label={t('listTools.columns.moveUp', { column: row.label })}>
        <ArrowUp className="h-3.5 w-3.5" />
      </button>
      <button type="button" className={iconBtn} disabled={index === count - 1} onClick={() => onMove(1)} aria-label={t('listTools.columns.moveDown', { column: row.label })}>
        <ArrowDown className="h-3.5 w-3.5" />
      </button>
    </>
  )
  if (phone)
    return (
      <li ref={setNodeRef} data-column-row={id} className="flex items-center gap-2 rounded-lg border border-border-default bg-surface-elevated px-3 py-1">
        <span className="min-w-0 flex-1 text-sm text-foreground [overflow-wrap:anywhere]">{row.label}</span>
        {moves}
        <Toggle checked={on} onChange={onToggle} ariaLabel={row.label} />
      </li>
    )
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`flex items-center gap-2 rounded-lg border border-border-default bg-surface-elevated px-2 py-1 ${isDragging ? 'relative z-10 shadow-lg' : ''}`}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={t('listTools.columns.drag', { column: row.label })}
        className="flex h-control w-5 shrink-0 cursor-grab items-center justify-center text-foreground-muted active:cursor-grabbing"
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>
      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-sm text-foreground">
        <input type="checkbox" checked={on} onChange={onToggle} />
        <span className="truncate">{row.label}</span>
      </label>
      {moves}
    </li>
  )
}

export function ColumnsMenu({ list }: { list: string }) {
  const st = useListColumnsState()
  const std = st?.standard[list]
  if (!st || !std?.length) return null
  return <ColumnsMenuButton list={list} std={std} />
}

function ColumnsMenuButton({ list, std }: { list: string; std: StandardColumn[] }) {
  const t = useTranslations('admin.kit')
  const st = useListColumnsState()!
  const label = useColumnLabel()
  const toast = useActionToast()
  const phone = useIsMobile()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [rows, setRows] = useState<Row[]>([])
  const [shown, setShown] = useState<Set<string>>(new Set())
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))
  const chosen = !!st.choices[list]?.length
  // Edits made while the stored choice loads are kept.
  const touched = useRef(false)

  const fill = (choice: string[] | undefined, extra: ListColumnMeta[]) => {
    const r = rowsOf(std, choice, extra, label)
    setRows(r.rows)
    setShown(r.shown)
  }
  const openMenu = async () => {
    const known = st.choices[list]
    touched.current = false
    fill(known, st.meta[list] ?? [])
    setOpen(true)
    const got = await st.loadMeta(list, true)
    if (!touched.current) fill(got.columns === undefined ? known : (got.columns ?? undefined), got.extra)
  }
  const move = (i: number, d: -1 | 1) => {
    touched.current = true
    setRows(r => arrayMove(r, i, i + d))
  }
  const onDragEnd = (e: DragEndEvent) => {
    const from = rows.findIndex(r => columnId(r) === e.active.id)
    const to = e.over ? rows.findIndex(r => columnId(r) === e.over!.id) : -1
    if (from < 0 || to < 0 || from === to) return
    touched.current = true
    setRows(r => arrayMove(r, from, to))
  }
  const toggle = (id: string) => {
    touched.current = true
    setShown(s => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  }
  const save = async (columns: string[] | null) => {
    setBusy(true)
    try {
      const res = await fetch('/api/admin/list-columns', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ list, columns }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || t('listTools.columns.failed'))
        return
      }
      st.setChoice(list, j.columns ?? null)
      setOpen(false)
      toast.success(t('listTools.columns.saved'))
    } finally {
      setBusy(false)
    }
  }
  const standard = () => {
    touched.current = true
    fill(undefined, st.meta[list] ?? [])
  }
  const nothing = !rows.some(r => shown.has(columnId(r)))

  return (
    <>
      <button
        type="button"
        onClick={openMenu}
        aria-label={t('listTools.columns.open')}
        title={t('listTools.columns.open')}
        aria-haspopup="dialog"
        className={`control-md control-icon shrink-0 border ${chosen ? 'border-accent-500/50 bg-accent-500/5 text-accent-600' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
      >
        <Columns3 className="h-4 w-4" />
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t('listTools.columns.title')}
        description={phone ? t('phoneLists.columnsHint') : t('listTools.columns.hint')}
        size="sm"
        footer={
          <div className="flex w-full flex-wrap items-center gap-2">
            <button type="button" onClick={standard} disabled={busy} className="control-md border border-border-default text-foreground hover:bg-surface-secondary">
              {t('listTools.columns.standard')}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="control-md ms-auto border border-border-default text-foreground hover:bg-surface-secondary">
              {t('listTools.columns.cancel')}
            </button>
            <button
              type="button"
              disabled={busy || nothing}
              onClick={() =>
                save(
                  encodeColumnChoice(
                    rows,
                    shown,
                    std.map(c => c.key)
                  )
                )
              }
              className="control-md bg-accent-600 text-white hover:bg-accent-700 disabled:opacity-50"
            >
              {t('listTools.columns.save')}
            </button>
          </div>
        }
      >
        <DndContext id={`columns-${list}`} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={rows.map(columnId)} strategy={verticalListSortingStrategy}>
            <ul className="space-y-1.5" aria-label={t('listTools.columns.title')}>
              {rows.map((r, i) => (
                <ColumnRow key={columnId(r)} row={r} index={i} count={rows.length} on={shown.has(columnId(r))} onToggle={() => toggle(columnId(r))} onMove={d => move(i, d)} phone={phone} />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      </Dialog>
    </>
  )
}

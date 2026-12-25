'use client'

import { useState } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, Pencil, Plus, Trash2 } from 'lucide-react'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton } from '@/components/admin/kit/form'
import { useConfirm } from '@/contexts/ConfirmContext'
import { newWidgetId } from '@/lib/dashboards/layout'
import { MAX_WIDGETS, type WidgetConfig } from '@/lib/dashboards/types'
import { useCatalog, useWidgetText } from './stores'
import { WidgetForm, type BuiltinInfo } from './WidgetForm'

// Customise one area (or a whole dashboard): a list to reorder, add and remove widgets, then one
// widget's form at a time, which suits a phone. Nothing is saved until Save.

export interface WidgetEditorProps {
  open: boolean
  onClose: () => void
  title: string
  kind: 'kpis' | 'blocks'
  widgets: WidgetConfig[]
  /** Id of the widget whose form opens first. */
  start?: string
  /** The page's own widgets, to add back after removing them. */
  builtins?: BuiltinInfo[]
  pageRange?: 'page' | 'dashboard'
  onSave: (widgets: WidgetConfig[]) => Promise<string | null>
  /** Drops this admin's own layout (shown when there is one). */
  onReset?: () => Promise<string | null>
  /** Saves the layout as every team member's default. */
  onPublish?: (widgets: WidgetConfig[]) => Promise<string | null>
  /** Removes the team default (shown when there is one). */
  onUnpublish?: () => Promise<string | null>
}

const complete = (w: WidgetConfig) => !!w.builtin || !!w.series?.length

export function WidgetEditor({ open, onClose, title, kind, widgets, start, builtins = [], pageRange = 'page', onSave, onReset, onPublish, onUnpublish }: WidgetEditorProps) {
  const text = useWidgetText()
  const { t } = text
  const { catalog } = useCatalog()
  const confirm = useConfirm()
  const [draft, setDraft] = useState<WidgetConfig[]>(widgets)
  const [editing, setEditing] = useState<number | null>(() => {
    const i = widgets.findIndex((w) => w.id === start)
    return i < 0 ? null : i
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const builtinOf = (w: WidgetConfig) => (w.builtin ? builtins.find((b) => b.id === w.builtin) : undefined)
  const nameOf = (w: WidgetConfig) => w.title || builtinOf(w)?.label || (w.builtin ? t('pageItem') : w.series?.[0] ? text.measure(w.series[0].measure) : t('newWidget'))
  const hidden = builtins.filter((b) => !draft.some((w) => w.builtin === b.id))
  const move = (i: number, d: number) => setDraft((l) => {
    const n = [...l]
    ;[n[i], n[i + d]] = [n[i + d], n[i]]
    return n
  })

  const run = async (fn: () => Promise<string | null>) => {
    setBusy(true)
    setError(null)
    const err = await fn()
    setBusy(false)
    if (err) setError(err)
    else onClose()
  }
  const ready = draft.filter(complete)

  const add = () => {
    const w: WidgetConfig = kind === 'kpis' ? { id: newWidgetId(), type: 'tile', w: 1, h: 1, series: [] } : { id: newWidgetId(), type: 'line', w: 2, h: 2, series: [] }
    setDraft((l) => [...l, w])
    setEditing(draft.length)
  }

  const cur = editing != null ? draft[editing] : null
  const footer = cur ? (
    <div className="flex w-full justify-end">
      <FormButton type="button" onClick={() => setEditing(null)} disabled={!complete(cur)}>
        {t('done')}
      </FormButton>
    </div>
  ) : (
    <div className="flex w-full flex-wrap items-center gap-2">
      {onReset && (
        <FormButton type="button" variant="secondary" disabled={busy} onClick={() => run(onReset)}>
          {t('resetDefault')}
        </FormButton>
      )}
      {onUnpublish && (
        <FormButton type="button" variant="secondary" disabled={busy} onClick={async () => (await confirm({ message: t('unpublishConfirm'), confirmLabel: t('unpublish') })) && run(onUnpublish)}>
          {t('unpublish')}
        </FormButton>
      )}
      <span className="flex-1" />
      {onPublish && (
        <FormButton
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={async () => (await confirm({ title: t('publish'), message: t('publishConfirm'), confirmLabel: t('publish') })) && run(() => onPublish(ready))}
        >
          {t('publish')}
        </FormButton>
      )}
      <FormButton type="button" pending={busy} onClick={() => run(() => onSave(ready))}>
        {t('saveForMe')}
      </FormButton>
    </div>
  )

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      dismissible={!busy}
      title={cur ? nameOf(cur) : title}
      description={cur ? undefined : t('editorHint')}
      headerActions={
        cur ? (
          <button type="button" onClick={() => setEditing(null)} aria-label={t('back')} title={t('back')} className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-secondary">
            <ChevronLeft className="w-4 h-4" />
          </button>
        ) : undefined
      }
      footer={footer}
    >
      {cur && editing != null ? (
        catalog ? (
          <WidgetForm cfg={cur} kind={kind} catalog={catalog} builtin={builtinOf(cur)} pageRange={pageRange} onChange={(cfg) => setDraft((l) => l.map((w, j) => (j === editing ? cfg : w)))} />
        ) : (
          <div className="h-40 rounded-lg bg-surface-secondary animate-pulse" />
        )
      ) : (
        <div className="space-y-4">
          {draft.length === 0 && <p className="text-sm text-foreground-muted">{t('emptyArea')}</p>}
          <ul className="divide-y divide-border-default rounded-lg border border-border-default">
            {draft.map((w, i) => (
              <li key={w.id} className="flex items-center gap-1 px-2 py-1.5">
                <div className="min-w-0 flex-1 px-1">
                  <p className={`truncate text-sm ${complete(w) ? 'text-foreground' : 'text-foreground-muted italic'}`}>{nameOf(w)}</p>
                  <p className="text-xs text-foreground-muted">{w.builtin ? t('pageItem') : t(`types.${w.type}`)}</p>
                </div>
                <IconBtn label={t('moveUp')} disabled={i === 0} onClick={() => move(i, -1)} icon={ArrowUp} />
                <IconBtn label={t('moveDown')} disabled={i === draft.length - 1} onClick={() => move(i, 1)} icon={ArrowDown} />
                <IconBtn label={t('edit')} onClick={() => setEditing(i)} icon={Pencil} />
                <IconBtn label={t('remove')} onClick={() => setDraft((l) => l.filter((_, j) => j !== i))} icon={Trash2} />
              </li>
            ))}
          </ul>
          {draft.length < MAX_WIDGETS && (
            <button type="button" onClick={add} className="inline-flex items-center gap-1.5 text-sm font-medium text-accent-500 hover:text-accent-600">
              <Plus className="w-4 h-4" />
              {t('addWidget')}
            </button>
          )}
          {hidden.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs font-medium text-foreground-secondary">{t('hiddenDefaults')}</p>
              <div className="flex flex-wrap gap-2">
                {hidden.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setDraft((l) => [...l, { id: b.id, builtin: b.id, type: b.kpi ? 'tile' : 'number', w: kind === 'kpis' ? 1 : 2, h: 2 }])}
                    className="inline-flex items-center gap-1 rounded-full border border-border-default px-2.5 py-1 text-xs text-foreground-secondary hover:bg-surface-secondary"
                  >
                    <Plus className="w-3 h-3" />
                    {b.label || t('pageItem')}
                  </button>
                ))}
              </div>
            </div>
          )}
          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        </div>
      )}
    </Dialog>
  )
}

function IconBtn({ label, onClick, icon: Icon, disabled }: { label: string; onClick: () => void; icon: typeof Pencil; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="h-9 w-9 sm:h-8 sm:w-8 shrink-0 inline-flex items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-secondary hover:text-foreground disabled:opacity-30 disabled:pointer-events-none">
      <Icon className="w-4 h-4" />
    </button>
  )
}

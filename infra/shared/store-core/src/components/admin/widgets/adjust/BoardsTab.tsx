'use client'

import { useState, type FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { FormButton, FormField, TextInput } from '@/components/admin/kit/form'
import type { SheetQuestion } from '@/components/admin/kit/in-sheet'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { TEMPLATES } from '@/lib/dashboards/templates'
import type { DashboardAccess, WidgetConfig } from '@/lib/dashboards/types'
import { useBoardActions, useBoards } from '../boards'

// The named boards of a section: a new one (from these cards, none or a ready-made set), and the one shown: its
// name, who on the team may see or change it, and removing it.

/** Whose work each ready-made set is for. */
export const ROLE_OF: Record<string, string> = { sales: 'owner', fulfilment: 'warehouse', customers: 'support', traffic: 'marketing', marketing: 'marketing', finance: 'accounts', inventory: 'catalogue', pricing: 'owner', growth: 'catalogue' }

interface Props {
  area: string
  kind: 'kpis' | 'blocks'
  /** The cards as they stand in the settings. */
  draft: WidgetConfig[]
  onSaveAs: (name: string, list: WidgetConfig[]) => Promise<string | null>
  onDone: () => void
  /** Asks inside the settings' sheet on a phone (kit/in-sheet). */
  ask: (q: SheetQuestion) => Promise<boolean>
}

export function BoardsTab({ area, kind, draft, onSaveAs, onDone, ask }: Props) {
  // i18n-keys: admin.adjust.cardKit.boards.roles.* admin.analytics.templates.*
  const t = useTranslations('admin.adjust.cardKit.boards')
  const names = useTranslations('admin.analytics.templates')
  const boards = useBoards(area)
  const act = useBoardActions()
  const board = boards.active
  const [name, setName] = useState(() => t('defaultName', { n: boards.list.length + 1 }))
  const [from, setFrom] = useState('cards')
  const [rename, setRename] = useState(board?.name ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async (fn: () => Promise<string | null>, close = false) => {
    setBusy(true)
    setError(null)
    const err = await fn()
    setBusy(false)
    if (err) setError(err)
    else if (close) onDone()
  }
  const create = () =>
    run(() => {
      const n = name.trim().slice(0, 80)
      if (from === 'cards') return onSaveAs(n, draft)
      if (from === 'none') return act.create(area, { name: n, kind, layout: { v: 1, widgets: [] } })
      return act.create(area, { name: n, kind, template: from })
    }, true)
  const canRename = !!board && !!rename.trim() && rename.trim() !== board.name
  // A form each, so the keyboard's own key renames or makes the board.
  const submit = (fn: () => void) => (e: FormEvent) => {
    e.preventDefault()
    if (!busy) fn()
  }
  const remove = async () => {
    if (board && (await ask({ message: t('deleteConfirm', { name: board.name }), confirmLabel: t('delete') }))) run(() => act.remove(board.id), true)
  }
  const sources = [
    { value: 'cards', label: board ? t('fromBoard', { name: board.name }) : t('fromCards') },
    { value: 'none', label: t('fromNone') },
    ...TEMPLATES.filter((x) => ROLE_OF[x.key]).map((x) => ({ value: x.key, label: t('fromSet', { name: names(`${x.key}.name`), role: t(`roles.${ROLE_OF[x.key]}`) }) })),
  ]

  return (
    <div className="space-y-6">
      <p className="text-sm text-foreground-secondary">{t('hint')}</p>
      {board && (
        <section className="space-y-4" aria-label={t('current')}>
          <h3 className="text-sm font-semibold text-foreground">{t('current')}</h3>
          {board.mine || board.canEdit ? (
            <FormField label={t('name')}>
              <form className="flex gap-2" onSubmit={submit(() => canRename && run(() => act.rename(board.id, rename.trim())))}>
                <TextInput aria-label={t('name')} enterKeyHint="done" value={rename} maxLength={80} onChange={(e) => setRename(e.target.value)} />
                <FormButton variant="secondary" disabled={busy || !canRename}>
                  {t('rename')}
                </FormButton>
              </form>
            </FormField>
          ) : (
            <p className="text-sm text-foreground-secondary">{t('viewOnly', { name: board.ownerName ?? '' })}</p>
          )}
          {board.mine && (
            <FormField label={t('team')} hint={t('teamHint')}>
              <SegmentedControl<DashboardAccess>
                ariaLabel={t('team')}
                value={board.teamAccess}
                disabled={busy}
                options={(['none', 'view', 'edit'] as const).map((v) => ({ value: v, label: t(`access.${v}`) }))}
                onChange={(v) => run(() => act.share(board.id, v))}
              />
            </FormField>
          )}
          {board.mine && (
            <FormButton type="button" variant="secondary" disabled={busy} onClick={remove}>
              {t('delete')}
            </FormButton>
          )}
        </section>
      )}
      <form className="space-y-4" aria-label={t('new')} onSubmit={submit(() => name.trim() && create())}>
        <h3 className="text-sm font-semibold text-foreground">{t('new')}</h3>
        <FormField label={t('name')}>
          <TextInput aria-label={t('newName')} enterKeyHint="go" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField label={t('startFrom')}>
          <AdminSelect ariaLabel={t('startFrom')} value={from} options={sources} onChange={setFrom} />
        </FormField>
        <FormButton disabled={busy || !name.trim()}>{t('create')}</FormButton>
      </form>
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  )
}

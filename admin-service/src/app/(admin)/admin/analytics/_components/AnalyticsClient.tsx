'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Copy, Pencil, Plus, SlidersHorizontal, Trash2, Users } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { api } from '@/components/admin/kit/core'
import { PageHeader } from '@/components/admin/kit/layout'
import { ErrorState } from '@/components/admin/kit/states'
import { useActionToast } from '@/components/admin/kit/toast'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useWidgetText } from '@/components/admin/widgets/stores'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { DashboardDoc } from '@/lib/dashboards/types'
import { DashboardView } from './DashboardView'
import { NewDashboardDialog, RenameDialog } from './DashboardDialogs'
import { ShareDialog } from './ShareDialog'

// Analytics: pick one of your dashboards (or one shared with you), change its dates and filters, and
// customise it with the same editor the page KPI rows use.

const LAST_KEY = 'jeffi.analytics.last'
const BASE = '/api/admin/analytics/dashboards'

export default function AnalyticsClient() {
  const { t } = useWidgetText()
  const confirm = useConfirm()
  const toast = useActionToast()
  // Only the first address counts: picking a dashboard writes it there, and that is no reason to load again.
  const params = useSearchParams()
  const [linked] = useState(() => params.get('d'))
  // Your own dashboards need only Dashboard access; sharing one needs dashboard:write.
  const canShare = useCanWrite('dashboard')
  const [list, setList] = useState<DashboardDoc[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [dialog, setDialog] = useState<'new' | 'rename' | 'share' | null>(null)
  // Opens the dashboard's settings: the header's "…" row on phones (DashboardView keeps its own button from md up).
  const customise = useRef<(() => void) | null>(null)

  // Counts what changed the list: an answer asked for before that is old and left alone.
  const turn = useRef(0)
  const load = useCallback(async () => {
    const mine = ++turn.current
    const { ok, data } = await api<{ dashboards: DashboardDoc[] }>(BASE)
    if (mine !== turn.current) return
    if (!ok) return setError(data.error ?? t('api.loadFailed'))
    setList(data.dashboards)
    setSelected((cur) => {
      const want = cur ?? linked ?? (typeof window !== 'undefined' ? localStorage.getItem(LAST_KEY) : null)
      return data.dashboards.some((d) => d.id === want) ? want : (data.dashboards[0]?.id ?? null)
    })
  }, [linked, t])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!selected) return
    try {
      localStorage.setItem(LAST_KEY, selected)
    } catch {}
    const url = new URL(window.location.href)
    if (url.searchParams.get('d') !== selected) {
      url.searchParams.set('d', selected)
      window.history.replaceState(null, '', url)
    }
  }, [selected])

  const current = list?.find((d) => d.id === selected) ?? null
  const replace = (doc: DashboardDoc) => setList((l) => (l ? l.map((d) => (d.id === doc.id ? doc : d)) : l))
  const added = (doc: DashboardDoc) => {
    turn.current++
    setList((l) => [doc, ...(l ?? [])])
    setSelected(doc.id)
    setDialog(null)
    // Made before the first list was here: that answer is dropped, so ask again for the others.
    if (!list) load()
  }

  const duplicate = async () => {
    if (!current) return
    const { ok, data } = await api<{ dashboard: DashboardDoc }>(BASE, { method: 'POST', json: { name: t('copyName', { name: current.name }).slice(0, 80), copyOf: current.id } })
    if (ok) added(data.dashboard)
    else toast.error(data.error ?? t('api.saveFailed'))
  }
  const remove = async () => {
    if (!current || !(await confirm({ title: t('deleteTitle'), message: t('deleteConfirm', { name: current.name }), confirmLabel: t('delete'), variant: 'danger' }))) return
    const { ok, data } = await api(`${BASE}/${current.id}`, { method: 'DELETE' })
    if (!ok) return toast.error(data.error ?? t('api.saveFailed'))
    turn.current++
    const rest = (list ?? []).filter((d) => d.id !== current.id)
    setList(rest)
    setSelected(rest[0]?.id ?? null)
  }

  const icon = (label: string, Icon: typeof Plus, onClick: () => void, danger?: boolean, phoneRow?: boolean) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      data-fold-always={phoneRow ? '' : undefined}
      className={`${phoneRow ? 'md:hidden ' : ''}h-9 max-md:h-control w-9 max-md:w-control inline-flex items-center justify-center rounded-lg border border-border-default bg-surface-elevated hover:bg-surface-secondary ${danger ? 'text-red-600 dark:text-red-400' : 'text-foreground-secondary hover:text-foreground'}`}
    >
      <Icon className="w-4 h-4" />
    </button>
  )

  const mine = (list ?? []).filter((d) => d.mine)
  const shared = (list ?? []).filter((d) => !d.mine)
  const options = [
    ...mine.map((d) => ({ value: d.id, label: d.name })),
    ...shared.map((d) => ({ value: d.id, label: t('sharedBy', { name: d.name, owner: d.ownerName || t('teamMember') }) })),
  ]

  return (
    <>
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          <div className="flex items-center gap-1.5 max-md:contents">
            {current?.canEdit && icon(t('customizeDashboard'), SlidersHorizontal, () => customise.current?.(), false, true)}
            {current?.canEdit && icon(t('rename'), Pencil, () => setDialog('rename'))}
            {current?.mine && canShare && icon(t('share'), Users, () => setDialog('share'))}
            {current && icon(t('duplicate'), Copy, duplicate)}
            {current?.mine && icon(t('delete'), Trash2, remove, true)}
            {icon(t('newDashboard'), Plus, () => setDialog('new'))}
          </div>
        }
      />
      {error && list === null && (
        <ErrorState
          body={error}
          actionNode={
            <button
              type="button"
              onClick={() => {
                setError(null)
                load()
              }}
              className="control-md border border-border-default bg-surface-elevated hover:bg-surface-secondary font-medium"
            >
              {t('retry')}
            </button>
          }
        />
      )}
      {list === null && !error && (
        <div className="space-y-4 animate-pulse" aria-busy="true">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-[84px] rounded-xl border border-border-default bg-surface-elevated" />
            ))}
          </div>
          <div className="h-72 rounded-xl border border-border-default bg-surface-elevated" />
        </div>
      )}
      {list && list.length === 0 && (
        <div className="rounded-xl border border-dashed border-border-default bg-surface-elevated p-8 text-center">
          <p className="text-sm font-medium text-foreground">{t('noDashboards')}</p>
          <p className="mt-1 text-sm text-foreground-muted">{t('noDashboardsHint')}</p>
          <button type="button" onClick={() => setDialog('new')} className="mt-4 control-md bg-accent-500 text-white hover:bg-accent-600 font-medium">
            <Plus className="w-4 h-4" />
            {t('newDashboard')}
          </button>
        </div>
      )}
      {current && (
        <>
          {/* A phone chooses the board in the sheet of the view's one line. */}
          {options.length > 1 && (
            <div className="max-w-sm max-md:hidden">
              <AdminSelect label={t('dashboard')} value={current.id} options={options} onChange={setSelected} />
            </div>
          )}
          <DashboardView key={current.id} doc={current} onChange={replace} opener={customise} boards={options} onBoard={setSelected} />
        </>
      )}
      {dialog === 'new' && <NewDashboardDialog onClose={() => setDialog(null)} onCreated={added} />}
      {dialog === 'rename' && current && (
        <RenameDialog
          doc={current}
          onClose={() => setDialog(null)}
          onSaved={(doc) => {
            replace(doc)
            setDialog(null)
          }}
        />
      )}
      {dialog === 'share' && current && <ShareDialog doc={current} onClose={() => setDialog(null)} onChange={replace} />}
    </>
  )
}

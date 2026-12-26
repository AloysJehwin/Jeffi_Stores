'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { Dialog, FormButton, FormField, SegmentedControl } from '@/components/admin/kit'
import Toggle from '@/components/ui/Toggle'
import type { DashboardGadget, TaskProject } from '@/lib/tasks/types'
import ProjectPicker from '../common/ProjectPicker'
import { PERIODS, gadgetRows, moveRow, type GadgetRow, type Period } from './dashboard-logic'

// Which gadgets show and in what order, the project they cover and the period.

export interface DashboardSettings {
  gadgets: DashboardGadget[]
  projectId: string | null
  days: Period
}

const iconBtn = 'control-sm control-icon relative hit-44 text-foreground-muted hover:bg-surface-secondary hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500'

export default function DashboardConfigDialog({
  open,
  settings,
  projects,
  onClose,
  onSave,
}: {
  open: boolean
  settings: DashboardSettings
  projects: TaskProject[]
  onClose: () => void
  onSave: (next: DashboardSettings) => void
}) {
  const t = useTranslations('admin.tasks')
  const [rows, setRows] = useState<GadgetRow[]>(() => gadgetRows(settings.gadgets))
  const [projectId, setProjectId] = useState<string | null>(settings.projectId)
  const [days, setDays] = useState<Period>(settings.days)
  const buttons = useRef(new Map<string, HTMLButtonElement | null>())
  const refocus = useRef<{ id: DashboardGadget; dir: 'up' | 'down' } | null>(null)
  const wasOpen = useRef(open)

  // A fresh draft each time it opens.
  useEffect(() => {
    if (open && !wasOpen.current) {
      setRows(gadgetRows(settings.gadgets))
      setProjectId(settings.projectId)
      setDays(settings.days)
    }
    wasOpen.current = open
  }, [open, settings])

  // Focus stays on the moved gadget's arrow (or its other arrow once it reaches an end).
  useEffect(() => {
    const want = refocus.current
    if (!want) return
    refocus.current = null
    const same = buttons.current.get(`${want.id}:${want.dir}`)
    const other = buttons.current.get(`${want.id}:${want.dir === 'up' ? 'down' : 'up'}`)
    ;(same && !same.disabled ? same : other)?.focus()
  }, [rows])

  const openProjects = projects.filter(p => !p.archivedAt)
  const defaultId = (openProjects.find(p => p.isDefault) ?? openProjects[0])?.id ?? null
  const name = (id: DashboardGadget) => t(`dashboard.gadgets.${id}`)
  const move = (i: number, dir: 'up' | 'down') => {
    refocus.current = { id: rows[i].id, dir }
    setRows(r => moveRow(r, i, dir === 'up' ? -1 : 1))
  }
  const save = () => onSave({ gadgets: rows.filter(r => r.on).map(r => r.id), projectId, days })

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('dashboard.config.title')}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>
            {t('dashboard.config.cancel')}
          </FormButton>
          <FormButton type="button" onClick={save}>
            {t('dashboard.config.save')}
          </FormButton>
        </>
      }
    >
      <div className="space-y-5 max-md:space-y-4">
        <FormField label={t('dashboard.config.gadgets')} hint={t('dashboard.config.gadgetsHint')}>
          <ul className="divide-y divide-border-default rounded-lg border border-border-default">
            {rows.map((row, i) => (
              <li key={row.id} className="flex items-center gap-2 px-3 py-1.5">
                <div className="min-w-0 flex-1">
                  <Toggle size="sm" checked={row.on} label={name(row.id)} onChange={on => setRows(r => r.map(x => (x.id === row.id ? { ...x, on } : x)))} />
                </div>
                <button
                  type="button"
                  ref={el => {
                    buttons.current.set(`${row.id}:up`, el)
                  }}
                  disabled={i === 0}
                  onClick={() => move(i, 'up')}
                  aria-label={t('dashboard.config.up', { name: name(row.id) })}
                  title={t('dashboard.config.up', { name: name(row.id) })}
                  className={iconBtn}
                >
                  <ArrowUp className="h-4 w-4" aria-hidden />
                </button>
                <button
                  type="button"
                  ref={el => {
                    buttons.current.set(`${row.id}:down`, el)
                  }}
                  disabled={i === rows.length - 1}
                  onClick={() => move(i, 'down')}
                  aria-label={t('dashboard.config.down', { name: name(row.id) })}
                  title={t('dashboard.config.down', { name: name(row.id) })}
                  className={iconBtn}
                >
                  <ArrowDown className="h-4 w-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </FormField>

        {openProjects.length > 1 && (
          <FormField label={t('dashboard.config.project')} hint={t('dashboard.config.projectHint')}>
            <SegmentedControl
              ariaLabel={t('dashboard.config.project')}
              value={projectId ? 'one' : 'all'}
              onChange={v => setProjectId(v === 'all' ? null : (projectId ?? defaultId))}
              options={[
                { value: 'all', label: t('dashboard.config.allProjects') },
                { value: 'one', label: t('dashboard.config.oneProject') },
              ]}
            />
            {projectId && (
              <div className="mt-2">
                <ProjectPicker value={projectId} onChange={setProjectId} />
              </div>
            )}
          </FormField>
        )}

        <FormField label={t('dashboard.config.period')}>
          <SegmentedControl
            ariaLabel={t('dashboard.config.period')}
            value={String(days)}
            onChange={v => setDays(Number(v) as Period)}
            options={PERIODS.map(p => ({ value: String(p), label: t('dashboard.config.days', { count: p }) }))}
          />
        </FormField>
      </div>
    </Dialog>
  )
}

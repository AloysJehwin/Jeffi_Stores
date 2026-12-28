'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { SlidersHorizontal } from 'lucide-react'
import { EmptyState, ErrorState, FormButton, api, useActionToast, useDaysPeriod } from '@/components/admin/kit'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { DashboardGadget, DashboardPayload, TaskPreferences, TaskProject, TaskStatus } from '@/lib/tasks/types'
import { useProjectName } from '../ui'
import { dashboardUrl, periodOf, visibleGadgets, type Period } from './dashboard-logic'
import DashboardConfigDialog, { type DashboardSettings } from './DashboardConfigDialog'
import { onDashboardSettings } from './open-settings'
import { AssignedGadget, DueGadget } from './IssueGadgets'
import { BurndownGadget, CreatedResolvedGadget, StatusGadget } from './ChartGadgets'
import { ActivityGadget, WorkloadGadget } from './TeamGadgets'

// "My dashboard": the viewer's chosen gadgets over one project (or all) and a period.

const iconBtn = 'control-sm control-icon relative hit-44 text-foreground-muted hover:bg-surface-secondary hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500'

export default function DashboardClient() {
  const t = useTranslations('admin.tasks')
  const projectName = useProjectName()
  const toast = useActionToast()
  const router = useRouter()
  const pathname = usePathname()
  const sp = useSearchParams()

  const [ready, setReady] = useState(false)
  const [gadgets, setGadgets] = useState<DashboardGadget[]>(() => visibleGadgets(null))
  const [projectId, setProjectId] = useState<string | null>(null)
  const [days, setDays] = useState<Period>(30)
  const [projects, setProjects] = useState<TaskProject[]>([])
  const [data, setData] = useState<DashboardPayload | null>(null)
  const [failed, setFailed] = useState(false)
  const [configOpen, setConfigOpen] = useState(false)
  const seq = useRef(0)
  const fellBack = useRef(false)

  useEffect(() => {
    let live = true
    Promise.all([api<TaskPreferences & { preferences?: TaskPreferences }>('/api/admin/tasks/preferences'), api<{ projects: TaskProject[] }>('/api/admin/tasks/projects?all=1')])
      .then(([prefs, list]) => {
        if (!live) return
        const dashboard = prefs.ok ? ((prefs.data.preferences ?? prefs.data).dashboard ?? {}) : {}
        setGadgets(visibleGadgets(dashboard))
        setProjectId(typeof dashboard.projectId === 'string' ? dashboard.projectId : null)
        setDays(periodOf(dashboard.days))
        if (list.ok) setProjects(list.data.projects ?? [])
      })
      .catch(() => {})
      .finally(() => live && setReady(true))
    return () => {
      live = false
    }
  }, [])
  // Phones open the settings from the page header's "…" menu.
  useEffect(() => (ready ? onDashboardSettings(() => setConfigOpen(true)) : undefined), [ready])

  const load = useCallback(async () => {
    const mine = ++seq.current
    try {
      const { ok, data: body } = await api<DashboardPayload>(dashboardUrl(projectId, days))
      if (mine !== seq.current) return
      if (!ok || !Array.isArray(body.assigned)) throw new Error(body.error)
      setData(body)
      setFailed(false)
    } catch {
      if (mine !== seq.current) return
      // A saved project may be gone: fall back to every project once.
      if (projectId && !fellBack.current) {
        fellBack.current = true
        setProjectId(null)
        return
      }
      setFailed(true)
    }
  }, [projectId, days])

  useEffect(() => {
    if (ready) void load()
  }, [ready, load])

  // The side panel may have changed an issue: refresh when it closes.
  const issueParam = sp.get('issue')
  const lastIssue = useRef(issueParam)
  useEffect(() => {
    if (lastIssue.current && !issueParam && ready) void load()
    lastIssue.current = issueParam
  }, [issueParam, load, ready])

  const openIssue = useCallback(
    (key: string) => {
      const p = new URLSearchParams(sp.toString())
      p.set('issue', key)
      router.replace(`${pathname}?${p}`, { scroll: false })
    },
    [sp, router, pathname]
  )

  const statuses = useMemo(() => new Map<string, TaskStatus>(projects.flatMap(p => p.statuses ?? []).map(s => [s.id, s])), [projects])
  const statusOf = useCallback((id: string | null) => (id ? statuses.get(id) : undefined), [statuses])
  const settings = useMemo<DashboardSettings>(() => ({ gadgets, projectId, days }), [gadgets, projectId, days])
  // Changed cards follow the dashboard's days (the project they don't).
  const cardPeriod = useDaysPeriod(days)

  /** Optimistic: the dashboard changes at once and goes back if the preferences refuse. */
  const save = async (next: DashboardSettings) => {
    const prev = settings
    setConfigOpen(false)
    if (next.projectId !== prev.projectId || next.days !== prev.days) setData(null)
    fellBack.current = false
    setGadgets(next.gadgets)
    setProjectId(next.projectId)
    setDays(next.days)
    if (JSON.stringify(next.gadgets) === JSON.stringify(prev.gadgets) && next.projectId === prev.projectId && next.days === prev.days) return
    let error = ''
    try {
      const { ok, data: body } = await api('/api/admin/tasks/preferences', { method: 'PATCH', json: { dashboard: { gadgets: next.gadgets, projectId: next.projectId, days: next.days } } })
      if (ok) return
      error = body.error ?? ''
    } catch {}
    setGadgets(prev.gadgets)
    setProjectId(prev.projectId)
    setDays(prev.days)
    if (next.projectId !== prev.projectId || next.days !== prev.days) setData(null)
    toast.error(error || t('dashboard.errors.save'))
  }

  if (!data && failed) {
    return (
      <ErrorState
        body={t('dashboard.errors.load')}
        actionNode={
          <FormButton type="button" onClick={() => { setFailed(false); void load() }}>
            {t('dashboard.retry')}
          </FormButton>
        }
      />
    )
  }

  const project = projectId ? projects.find(p => p.id === projectId) : null
  const scope = !projectId ? t('dashboard.scope.all') : project ? projectName(project) : t('dashboard.scope.oneProject')
  const gadget = (id: DashboardGadget) => {
    switch (id) {
      case 'assigned':
        return <AssignedGadget key={id} data={data} statusOf={statusOf} onOpen={openIssue} />
      case 'due':
        return <DueGadget key={id} data={data} onOpen={openIssue} />
      case 'created_resolved':
        return <CreatedResolvedGadget key={id} data={data} days={days} />
      case 'burndown':
        return <BurndownGadget key={id} data={data} />
      case 'workload':
        return <WorkloadGadget key={id} data={data} />
      case 'status_pie':
        return <StatusGadget key={id} data={data} days={days} />
      case 'activity':
        return <ActivityGadget key={id} data={data} onOpen={openIssue} />
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-xs text-foreground-muted">{ready ? t('dashboard.scope.line', { project: scope, days }) : ''}</p>
        <button type="button" onClick={() => setConfigOpen(true)} disabled={!ready} aria-label={t('dashboard.configure')} title={t('dashboard.configure')} className={`${iconBtn} max-md:hidden`}>
          <SlidersHorizontal className="h-4 w-4" aria-hidden />
        </button>
      </div>
      {failed && <p className="text-xs text-red-600 dark:text-red-400">{t('dashboard.errors.load')}</p>}

      {gadgets.length ? (
        <WidgetArea area="tasks.dashboard.gadgets" period={cardPeriod} kind="blocks" cols={2} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {gadgets.map(gadget)}
        </WidgetArea>
      ) : (
        <EmptyState
          title={t('dashboard.noGadgets.title')}
          body={t('dashboard.noGadgets.body')}
          actionNode={
            <FormButton type="button" onClick={() => setConfigOpen(true)}>
              {t('dashboard.noGadgets.action')}
            </FormButton>
          }
        />
      )}

      <DashboardConfigDialog open={configOpen} settings={settings} projects={projects} onClose={() => setConfigOpen(false)} onSave={next => void save(next)} />
    </div>
  )
}

'use client'

import { useEffect } from 'react'
import dynamic from 'next/dynamic'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { canonicalQuery } from '@jeffi/list-filters/client'
import { TabActionsHost, Tabs } from '@/components/admin/channels/ui'
import { tabHref } from '@/lib/admin/filter-url'
import { TASK_FIELDS, TASK_LIST_PRESET, TASK_SEARCH } from '@/lib/filters/fields/tasks'
import TasksOverview from './TasksOverview'
import IssuePanelHost from './_components/issue/IssuePanelHost'

const TabLoading = () => <div className="h-64 animate-pulse rounded-xl bg-surface-secondary" />
const DashboardClient = dynamic(() => import('./_components/dashboard/DashboardClient'), { loading: TabLoading })
const BoardClient = dynamic(() => import('./_components/board/BoardClient'), { loading: TabLoading })
const BacklogClient = dynamic(() => import('./_components/backlog/BacklogClient'), { loading: TabLoading })
const SettingsClient = dynamic(() => import('./_components/settings/SettingsClient'), { loading: TabLoading })

const VIEWS = ['overview', 'dashboard', 'board', 'backlog', 'list', 'settings'] as const
type View = (typeof VIEWS)[number]

const listQuery = (sp: URLSearchParams) =>
  canonicalQuery(sp, TASK_FIELDS, { search: TASK_SEARCH.param, omit: ['from', 'to'] })

// Overview is the default tab. ?tab= (or the old ?view=) picks explicitly, an old sub-tab value opens
// the list, and so does any list filter (old URLs and links).
export function viewFor(sp: URLSearchParams): View {
  const v = sp.get('tab') ?? sp.get('view')
  if (v && (VIEWS as readonly string[]).includes(v)) return v as View
  return v || listQuery(sp) ? 'list' : 'overview'
}

export default function TasksTabs({ children }: { children: React.ReactNode }) {
  const t = useTranslations('admin.tasks')
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const params = new URLSearchParams(sp.toString())
  const view = viewFor(params)
  const project = params.get('project')
  // Old links: ?scope=all / ?status=all meant no filter.
  useEffect(() => {
    const p = new URLSearchParams(sp.toString())
    const stale = ['scope', 'status'].filter(k => p.get(k) === 'all')
    if (!stale.length) return
    stale.forEach(k => p.delete(k))
    if (!p.get('tab')) p.set('tab', 'list')
    router.replace(`${pathname}?${p}`, { scroll: false })
  }, [sp, router, pathname])
  // Tabs keep the filters; the list opens on my open tasks unless filters came along.
  const set = (v: View) => {
    params.delete('view')
    const href = tabHref(pathname, v, params, TASK_FIELDS, { search: TASK_SEARCH.param })
    router.replace(v === 'list' && !listQuery(params) ? `${href}&${TASK_LIST_PRESET}` : href, { scroll: false })
  }
  return (
    <TabActionsHost>
      <div className="space-y-4">
        <div data-tour="tasks.tabs">
          {/* i18n-keys: admin.tasks.tabs.* */}
          <Tabs tabs={VIEWS.map(id => ({ id, label: t(`tabs.${id}`) }))} value={view} onChange={set} />
        </div>
        <div className="pt-1">
          {view === 'overview' && (
            <div data-tour="tasks.overview">
              <TasksOverview />
            </div>
          )}
          {view === 'dashboard' && <DashboardClient />}
          {view === 'board' && <BoardClient projectId={project} />}
          {view === 'backlog' && <BacklogClient projectId={project} />}
          {view === 'list' && children}
          {view === 'settings' && <SettingsClient />}
        </div>
      </div>
      <IssuePanelHost />
    </TabActionsHost>
  )
}

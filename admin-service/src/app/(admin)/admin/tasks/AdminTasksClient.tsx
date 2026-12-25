'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { canonicalQuery } from '@jeffi/list-filters/client'
import { api } from '@/components/admin/kit/core'
import { EmptyState, ErrorState } from '@/components/admin/kit/states'
import { useActionToast } from '@/components/admin/kit/toast'
import { InfiniteFooter, fetchJson, useInfiniteList } from '@/components/admin/kit/infinite'
import { ListFilters } from '@/components/admin/kit/list-filters'
import { LoadingTable } from '@/components/admin/kit/skeleton'
import { useExportRows } from '@/components/admin/export/export-rows'
import { useHasScope } from '@/contexts/AdminScopesContext'
import { TASK_FIELDS, TASK_SEARCH } from '@/lib/filters/fields/tasks'
import type { BulkAction, Person, Sprint, TaskProject } from '@/lib/tasks/types'
import IssueTable from './_components/list/IssueTable'
import ListBulkBar from './_components/list/ListBulkBar'
import { MAX_BULK, toggleSelection, toListRow, type ApiTaskRow } from './_components/list/list-logic'

// The Tasks list: the filter bar (URL = filters, saved views, export), issue rows that open the side
// panel (?issue=KEY), and for writers a selection with a bulk bar.

export default function AdminTasksClient() {
  const t = useTranslations('admin.tasks')
  const toast = useActionToast()
  const router = useRouter()
  const pathname = usePathname()
  const sp = useSearchParams()
  const canWrite = useHasScope('tasks:write')
  const query = canonicalQuery(sp, TASK_FIELDS, { search: TASK_SEARCH.param })
  const search = new URLSearchParams(query).get(TASK_SEARCH.param) || ''

  const [projects, setProjects] = useState<TaskProject[]>([])
  const [sprints, setSprints] = useState<Sprint[]>([])
  const [people, setPeople] = useState<Person[]>([])
  useEffect(() => {
    let live = true
    api<{ projects: TaskProject[] }>('/api/admin/tasks/projects')
      .then(async ({ ok, data }) => {
        const list = ok ? (data.projects ?? []) : []
        if (!live) return
        setProjects(list)
        const all = await Promise.all(list.map(p => api<{ sprints: Sprint[] }>(`/api/admin/tasks/projects/${p.id}/sprints`).then(r => (r.ok ? (r.data.sprints ?? []) : []), () => [])))
        if (live) setSprints(all.flat())
      })
      .catch(() => {})
    api<{ people: Person[] }>('/api/admin/tasks/people')
      .then(({ ok, data }) => live && ok && setPeople(data.people ?? []))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  // The API defaults to my open tasks; no Tasks / Status choice here means all of them.
  const list = useInfiniteList<ApiTaskRow>({
    key: query,
    pageSize: 25,
    getKey: r => r.id,
    fetchPage: async (pg, signal) => {
      const params = new URLSearchParams(query)
      if (!params.has('scope')) params.set('scope', 'all')
      if (!params.has('status')) params.set('status', 'all')
      params.set('page', String(pg))
      const data = await fetchJson(`/api/admin/tasks?${params}`, signal)
      return { rows: data.tasks || [], total: data.total || 0, hasMore: pg < (data.totalPages || 1) }
    },
  })
  const rows = useMemo(() => list.rows.map(toListRow), [list.rows])
  const total = list.total ?? 0

  // Edits in the panel or a new issue show once the panel or dialog closes.
  const overlay = !!(sp.get('issue') || sp.get('create'))
  const wasOpen = useRef(overlay)
  const { reload } = list
  useEffect(() => {
    if (wasOpen.current && !overlay) reload()
    wasOpen.current = overlay
  }, [overlay, reload])

  const [selected, setSelected] = useState<Set<string>>(new Set())
  const anchor = useRef<string | null>(null)
  useEffect(() => {
    setSelected(new Set())
    anchor.current = null
  }, [query])
  const ids = rows.map(r => r.id)
  useExportRows('tasks', ids, canWrite ? [...selected] : undefined)

  const open = useCallback(
    (key: string) => {
      const p = new URLSearchParams(window.location.search)
      p.set('issue', key)
      router.replace(`${pathname}?${p}`, { scroll: false })
    },
    [router, pathname]
  )

  const sprintName = (id: string | null) => (id ? (sprints.find(s => s.id === id)?.name ?? null) : null)

  const [busy, setBusy] = useState(false)
  const runBulk = async (action: BulkAction, value: string | string[] | null) => {
    const chosen = [...selected]
    if (!chosen.length) return
    if (chosen.length > MAX_BULK) return toast.error(t('list.bulk.tooMany', { max: MAX_BULK }))
    setBusy(true)
    try {
      const { ok, data } = await api<{ updated: number }>('/api/admin/tasks/bulk', { method: 'POST', json: { ids: chosen, action, value } })
      if (!ok) return toast.error(data.error || t('backlog.bulk.failed'))
      const n = data.updated ?? 0
      if (action === 'delete') toast.success(t('list.bulk.deleted', { count: n }))
      else if (n < chosen.length) toast.info(t('list.bulk.partial', { updated: n, total: chosen.length }))
      else toast.success(t('backlog.bulk.updated', { count: n }))
      setSelected(new Set())
      reload()
    } catch {
      toast.error(t('backlog.bulk.failed'))
    } finally {
      setBusy(false)
    }
  }

  const clearSearch = () => {
    const p = new URLSearchParams(sp.toString())
    p.delete(TASK_SEARCH.param)
    router.replace(`${pathname}?${p}`, { scroll: false })
  }

  const columns = [t('list.col.key'), t('list.col.title'), t('list.col.status'), t('list.col.priority'), t('list.col.assignee'), t('list.col.due')]

  return (
    <div className="space-y-4">
      <div data-tour="tasks.filters">
        <ListFilters entity="tasks" cards="tasks.list.kpis" fields={TASK_FIELDS} search={TASK_SEARCH} noun={t('list.noun')} tab="list" exportable />
      </div>

      {!list.loading && total > 0 && <p className="text-xs text-foreground-muted">{t('list.count', { count: total, n: formatNumber(total) })}</p>}

      {list.loading ? (
        <LoadingTable columns={columns} rows={8} />
      ) : list.error && !rows.length ? (
        <ErrorState body={list.error} actionNode={<button type="button" onClick={reload} className="control-sm border border-border-default text-foreground hover:bg-surface-secondary">{t('list.retry')}</button>} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={search ? t('list.empty.search', { search }) : t('list.empty.none')}
          actionNode={
            search ? (
              <button type="button" onClick={clearSearch} className="text-xs text-accent-500 hover:text-accent-600">
                {t('list.clearSearch')}
              </button>
            ) : undefined
          }
        />
      ) : (
        <div data-tour="tasks.list">
          <IssueTable
            rows={rows}
            projects={projects}
            sprintName={sprintName}
            onOpen={open}
            selection={
              canWrite
                ? {
                    selected,
                    onToggle: (id, range) => {
                      setSelected(s => toggleSelection(s, ids, id, anchor.current, range))
                      anchor.current = id
                    },
                    onToggleAll: () => setSelected(s => (ids.length && ids.every(id => s.has(id)) ? new Set() : new Set(ids))),
                  }
                : undefined
            }
          />
        </div>
      )}

      {!list.loading && rows.length > 0 && <InfiniteFooter shown={rows.length} control={list} noun={t('list.nounLower')} />}

      {canWrite && selected.size > 0 && <ListBulkBar count={selected.size} projects={projects} sprints={sprints} people={people} busy={busy} onRun={runBulk} onClear={() => setSelected(new Set())} />}
    </div>
  )
}

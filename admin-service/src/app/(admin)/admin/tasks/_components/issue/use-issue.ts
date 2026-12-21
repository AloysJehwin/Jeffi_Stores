'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { api, useActionToast } from '@/components/admin/kit'
import { useHasScope } from '@/contexts/AdminScopesContext'
import type { Issue, IssueInput, Person, Sprint, TaskProject } from '@/lib/tasks/types'

// One issue as the panel and the page edit it: the issue, its project (workflow, components), open sprints and people.

export interface IssueControl {
  issue: Issue
  project: TaskProject | null
  sprints: Sprint[]
  people: Person[]
  /** The viewer's admin id. */
  me: string
  canWrite: boolean
  /** PATCHes only `input`; `optimistic` shows at once and goes back if the server says no. */
  patch: (input: IssueInput, optimistic?: Partial<Issue>) => Promise<boolean>
  update: (fn: (issue: Issue) => Issue) => void
  reload: () => Promise<void>
  /** Opens another issue: the panel swaps to it, the page links to it. */
  openIssue?: (key: string) => void
}

export function useIssue(issueRef: string, openIssue?: (key: string) => void): { ctl: IssueControl | null; error: string | null; retry: () => void } {
  const t = useTranslations('admin.tasks')
  const toast = useActionToast()
  const canWrite = useHasScope('tasks:write')
  const [issue, setIssue] = useState<Issue | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [project, setProject] = useState<TaskProject | null>(null)
  const [sprints, setSprints] = useState<Sprint[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [me, setMe] = useState('')
  const current = useRef<Issue | null>(null)
  current.current = issue
  const words = useRef({ load: '', save: '' })
  words.current = { load: t('issue.loadFailed'), save: t('issue.saveFailed') }
  const seq = useRef(0)

  const load = useCallback(async () => {
    const mine = ++seq.current
    try {
      const { ok, data } = await api<{ issue: Issue }>(`/api/admin/tasks/issues/${encodeURIComponent(issueRef)}`)
      if (mine !== seq.current) return
      if (ok && data.issue) {
        setIssue(data.issue)
        setError(null)
      } else setError(data.error || words.current.load)
    } catch {
      if (mine === seq.current) setError(words.current.load)
    }
  }, [issueRef])

  useEffect(() => {
    setIssue(null)
    setError(null)
    void load()
  }, [load])

  useEffect(() => {
    let live = true
    api<{ people: Person[]; me?: string }>('/api/admin/tasks/people')
      .then(({ ok, data }) => {
        if (!live || !ok) return
        setPeople(data.people ?? [])
        setMe(data.me ?? '')
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  const projectId = issue?.projectId
  useEffect(() => {
    if (!projectId) return
    let live = true
    Promise.all([api<{ project: TaskProject }>(`/api/admin/tasks/projects/${projectId}`), api<{ sprints: Sprint[] }>(`/api/admin/tasks/projects/${projectId}/sprints`)])
      .then(([p, s]) => {
        if (!live) return
        setProject(p.ok ? (p.data.project ?? null) : null)
        setSprints(s.ok ? (s.data.sprints ?? []).filter(x => x.state !== 'closed') : [])
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [projectId])

  const patch = useCallback(
    async (input: IssueInput, optimistic: Partial<Issue> = {}) => {
      const cur = current.current
      if (!cur) return false
      const keys = Object.keys(optimistic) as (keyof Issue)[]
      const before = Object.fromEntries(keys.map(k => [k, cur[k]])) as Partial<Issue>
      if (keys.length) setIssue(i => (i ? { ...i, ...optimistic } : i))
      let message = words.current.save
      try {
        const { ok, data } = await api<{ issue: Issue }>(`/api/admin/tasks/issues/${cur.id}`, { method: 'PATCH', json: input })
        if (ok && data.issue) {
          setIssue(data.issue)
          return true
        }
        message = data.error || message
      } catch {
        message = words.current.save
      }
      setIssue(i => (i ? { ...i, ...before } : i))
      toast.error(message)
      return false
    },
    [toast]
  )

  const update = useCallback((fn: (i: Issue) => Issue) => setIssue(i => (i ? fn(i) : i)), [])

  const ctl = useMemo<IssueControl | null>(
    () => (issue ? { issue, project, sprints, people, me, canWrite, patch, update, reload: load, openIssue } : null),
    [issue, project, sprints, people, me, canWrite, patch, update, load, openIssue]
  )
  return { ctl, error, retry: () => void load() }
}

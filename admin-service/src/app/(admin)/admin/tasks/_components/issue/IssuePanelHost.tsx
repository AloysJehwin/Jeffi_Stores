'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { api } from '@/components/admin/kit'
import { CreateIssueDialog, type CreateIssuePrefill } from '@/components/admin/tasks/CreateIssueDialog'
import { useHasScope } from '@/contexts/AdminScopesContext'
import { ISSUE_TYPES, type Issue, type IssueType } from '@/lib/tasks/types'
import IssueDetail from './IssueDetail'
import IssueDrawer from './IssueDrawer'

// Mounted once on the tasks page. ?issue=KEY opens the side panel; ?create=1 (with type, title,
// record=kind:id, customer, parent) opens the create dialog and then the new issue.

const CREATE_PARAMS = ['create', 'type', 'title', 'record', 'customer', 'parent']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The create dialog's prefill from the query; parent is a key the host resolves to an id. */
export function prefillFrom(sp: URLSearchParams): CreateIssuePrefill {
  const out: CreateIssuePrefill = {}
  const type = sp.get('type')
  if (type && (ISSUE_TYPES as readonly string[]).includes(type)) out.type = type as IssueType
  const title = sp.get('title')?.trim()
  if (title) out.title = title.slice(0, 255)
  const record = sp.get('record')
  const at = record?.indexOf(':') ?? -1
  if (record && at > 0 && UUID.test(record.slice(at + 1))) out.record = { kind: record.slice(0, at), id: record.slice(at + 1) }
  const customer = sp.get('customer')
  if (customer && UUID.test(customer)) out.customerId = customer
  const project = sp.get('project')
  if (project && UUID.test(project)) out.projectId = project
  return out
}

export default function IssuePanelHost() {
  const t = useTranslations('admin.tasks')
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const canWrite = useHasScope('tasks:write')
  const issueKey = sp.get('issue')
  const creating = sp.get('create') === '1' && canWrite
  const parentKey = creating ? sp.get('parent') : null
  const query = sp.toString()

  const go = useCallback(
    (change: (p: URLSearchParams) => void) => {
      const p = new URLSearchParams(window.location.search)
      change(p)
      const qs = p.toString()
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
    },
    [router, pathname]
  )
  const close = useCallback(() => go(p => p.delete('issue')), [go])
  const open = useCallback((key: string) => go(p => p.set('issue', key)), [go])
  const closeCreate = useCallback(() => go(p => CREATE_PARAMS.forEach(k => p.delete(k))), [go])

  // A parent key becomes its id and project (sub-task by default); the dialog waits for it.
  const [parent, setParent] = useState<{ key: string; id: string; projectId: string } | null>(null)
  useEffect(() => {
    if (!parentKey) return setParent(null)
    let live = true
    api<{ issue: Issue }>(`/api/admin/tasks/issues/${encodeURIComponent(parentKey)}`)
      .then(({ ok, data }) => live && setParent(ok && data.issue ? { key: parentKey, id: data.issue.id, projectId: data.issue.projectId } : { key: parentKey, id: '', projectId: '' }))
      .catch(() => live && setParent({ key: parentKey, id: '', projectId: '' }))
    return () => {
      live = false
    }
  }, [parentKey])

  const prefill = useMemo<CreateIssuePrefill>(() => {
    const base = prefillFrom(new URLSearchParams(query))
    if (!parent?.id) return base
    return { ...base, parentId: parent.id, projectId: parent.projectId, type: base.type ?? 'subtask' }
  }, [query, parent])
  const ready = creating && (!parentKey || parent?.key === parentKey)

  return (
    <>
      <IssueDrawer open={!!issueKey && !creating} onClose={close} label={t('issue.panelLabel', { key: issueKey ?? '' })}>
        {issueKey && <IssueDetail key={issueKey} issueRef={issueKey} variant="panel" onClose={close} onDeleted={close} onOpenIssue={open} />}
      </IssueDrawer>
      {ready && (
        <CreateIssueDialog
          open
          prefill={prefill}
          onClose={closeCreate}
          onCreated={issue =>
            go(p => {
              CREATE_PARAMS.forEach(k => p.delete(k))
              p.set('issue', issue.key)
            })
          }
        />
      )}
    </>
  )
}

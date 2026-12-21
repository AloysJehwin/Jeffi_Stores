'use client'

import { useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { ap } from '@/lib/shared/admin-path'
import IssueDetail from './IssueDetail'

// The issue on its own page: linked issues open as pages, a delete goes back to the list.

export default function IssuePage({ issueKey }: { issueKey: string }) {
  const router = useRouter()
  const open = useCallback((key: string) => router.push(ap(`/admin/tasks/${encodeURIComponent(key)}`)), [router])
  return <IssueDetail issueRef={issueKey} variant="page" onOpenIssue={open} onDeleted={() => router.push(ap('/admin/tasks?tab=list'))} />
}

'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Paperclip } from 'lucide-react'
import { api, FileButton, useActionToast } from '@/components/admin/kit'
import type { Attachment } from '@/lib/tasks/types'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { fileSize } from './issue-logic'
import { Muted, RemoveButton, Section } from './parts'
import type { IssueControl } from './use-issue'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

// Files on the issue: upload (multipart, 25 MB), open through the signed redirect, delete.

const MAX_BYTES = 25 * 1024 * 1024

export default function AttachmentsSection({ ctl }: { ctl: IssueControl }) {
  const t = useTranslations('admin.tasks')
  const sf = useStoreFormatters()
  const toast = useActionToast()
  const { issue } = ctl
  const canWrite = useCanWrite('tasks')
  const [list, setList] = useState<Attachment[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState<Attachment | null>(null)

  const [liveTick, setLiveTick] = useState(0)
  useLiveRefresh(() => setLiveTick(n => n + 1))
  useEffect(() => {
    let live = true
    // A live refresh that fails keeps the list shown.
    const quiet = liveTick > 0
    api<{ attachments: Attachment[] }>(`/api/admin/tasks/issues/${issue.id}/attachments`)
      .then(({ ok, data }) => live && (ok || !quiet) && setList(ok ? (data.attachments ?? []) : []))
      .catch(() => live && !quiet && setList([]))
    return () => {
      live = false
    }
  }, [issue.id, liveTick])

  const upload = async (file: File | undefined) => {
    if (!file) return
    if (file.size > MAX_BYTES) return toast.error(t('issue.attachments.tooBig'))
    setBusy(true)
    try {
      const form = new FormData()
      form.append('file', file)
      const res = await fetch(`/api/admin/tasks/issues/${issue.id}/attachments`, { method: 'POST', body: form, credentials: 'include', headers: { 'x-requested-with': 'fetch' } })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.attachment) return toast.error(data.error || t('issue.attachments.failed'))
      setList(l => [...(l ?? []), data.attachment as Attachment])
    } catch {
      toast.error(t('issue.attachments.failed'))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (a: Attachment) => {
    setAsking(null)
    const before = list
    setList(l => (l ?? []).filter(x => x.id !== a.id))
    try {
      const { ok, data } = await api(`/api/admin/tasks/attachments/${a.id}`, { method: 'DELETE' })
      if (ok) return
      toast.error(data.error || t('issue.attachments.failed'))
    } catch {
      toast.error(t('issue.attachments.failed'))
    }
    setList(before)
  }

  const files = list ?? []
  if (list && !files.length && !canWrite) return null
  return (
    <Section title={t('issue.attachments.title')} count={files.length}>
      {canWrite && (
        <div className="mb-2">
          <FileButton aria-label={t('issue.attachments.upload')} label={busy ? t('issue.attachments.uploading') : t('issue.attachments.upload')} disabled={busy} onFile={f => void upload(f)} />
        </div>
      )}
      {files.length ? (
        <ul className="divide-y divide-border-default rounded-lg border border-border-default">
          {files.map(a => (
            <li key={a.id} className="flex min-w-0 items-center gap-2 px-3 py-1.5">
              <Paperclip className="h-4 w-4 shrink-0 text-foreground-muted" aria-hidden />
              <a href={`/api/admin/tasks/attachments/${a.id}`} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-sm text-accent-600 hover:underline">
                {a.name}
              </a>
              <span className="hidden shrink-0 text-xs text-foreground-muted sm:inline">
                {[fileSize(a.sizeBytes), a.uploadedBy?.name, sf.date(a.createdAt, { dateStyle: 'medium' })].filter(Boolean).join(' · ')}
              </span>
              {canWrite && (asking?.id === a.id ? (
                <span className="flex shrink-0 items-center gap-1 text-xs">
                  <button type="button" onClick={() => void remove(a)} className="rounded px-1.5 py-0.5 font-semibold text-red-600 hover:bg-surface-secondary">
                    {t('issue.attachments.confirmDelete')}
                  </button>
                  <button type="button" onClick={() => setAsking(null)} className="rounded px-1.5 py-0.5 text-foreground-muted hover:bg-surface-secondary">
                    {t('issue.attachments.keep')}
                  </button>
                </span>
              ) : (
                <RemoveButton label={t('issue.attachments.remove', { name: a.name })} onClick={() => setAsking(a)} />
              ))}
            </li>
          ))}
        </ul>
      ) : (
        list && <Muted>{t('issue.attachments.none')}</Muted>
      )}
    </Section>
  )
}

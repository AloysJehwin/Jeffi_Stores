'use client'

import { Fragment, useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatRelativeTime } from '@jeffi/i18n'
import { Pencil, Trash2 } from 'lucide-react'
import { api, ConfirmDialog, FormButton, useActionToast } from '@/components/admin/kit'
import { renderTextWithLinks } from '@/components/ui/Linkify'
import type { Comment } from '@/lib/tasks/types'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { Avatar } from '../ui'
import { mentionIds, mentionSegments } from './issue-logic'
import MentionInput from './MentionInput'
import { iconBtn, Muted } from './parts'
import type { IssueControl } from './use-issue'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

// Comments, oldest first: add with @mentions; authors edit or delete their own.

export function CommentBody({ body }: { body: string }) {
  return (
    <div className="whitespace-pre-wrap break-words text-sm text-foreground">
      {mentionSegments(body).map((s, i) =>
        'mention' in s ? (
          <span key={i} className="font-medium text-accent-600">
            @{s.mention}
          </span>
        ) : (
          <Fragment key={i}>{renderTextWithLinks(s.text)}</Fragment>
        )
      )}
    </div>
  )
}

export default function CommentsTab({ ctl }: { ctl: IssueControl }) {
  const t = useTranslations('admin.tasks')
  const tc = useTranslations('common')
  const locale = useLocale()
  const sf = useStoreFormatters()
  const toast = useActionToast()
  const { issue, people, me, update } = ctl
  const canWrite = useCanWrite('tasks')
  const [list, setList] = useState<Comment[] | null>(null)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null)
  const [deleting, setDeleting] = useState<Comment | null>(null)

  useEffect(() => {
    let live = true
    api<{ comments: Comment[] }>(`/api/admin/tasks/issues/${issue.id}/comments`)
      .then(({ ok, data }) => live && setList(ok ? (data.comments ?? []) : []))
      .catch(() => live && setList([]))
    return () => {
      live = false
    }
  }, [issue.id])

  const send = async () => {
    const body = draft.trim()
    if (!body || busy) return
    setBusy(true)
    try {
      const { ok, data } = await api<{ comment: Comment }>(`/api/admin/tasks/issues/${issue.id}/comments`, { method: 'POST', json: { body, mentions: mentionIds(body) } })
      if (!ok || !data.comment) return toast.error(data.error || t('issue.comments.failed'))
      setList(l => [...(l ?? []), data.comment])
      update(i => ({ ...i, commentCount: i.commentCount + 1 }))
      setDraft('')
    } catch {
      toast.error(t('issue.comments.failed'))
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    const e = editing
    const body = e?.body.trim()
    if (!e || !body) return
    setBusy(true)
    try {
      const { ok, data } = await api<{ comment: Comment }>(`/api/admin/tasks/comments/${e.id}`, { method: 'PATCH', json: { body, mentions: mentionIds(body) } })
      if (!ok || !data.comment) return toast.error(data.error || t('issue.comments.failed'))
      setList(l => (l ?? []).map(c => (c.id === e.id ? data.comment : c)))
      setEditing(null)
    } catch {
      toast.error(t('issue.comments.failed'))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (c: Comment) => {
    const before = list
    setList(l => (l ?? []).filter(x => x.id !== c.id))
    try {
      const { ok, data } = await api(`/api/admin/tasks/comments/${c.id}`, { method: 'DELETE' })
      if (ok) return update(i => ({ ...i, commentCount: Math.max(0, i.commentCount - 1) }))
      toast.error(data.error || t('issue.comments.failed'))
    } catch {
      toast.error(t('issue.comments.failed'))
    }
    setList(before)
  }

  return (
    <div className="space-y-4">
      {list == null ? (
        <Muted>{t('issue.loading')}</Muted>
      ) : list.length ? (
        <ul className="space-y-4">
          {list.map(c => {
            const mine = canWrite && !!c.author && c.author.id === me
            return (
              <li key={c.id} className="flex gap-3">
                <Avatar person={c.author} size="h-7 w-7 text-[11px]" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-foreground">{c.author?.name ?? t('issue.someone')}</span>
                    <time dateTime={c.createdAt} title={sf.date(c.createdAt, { dateStyle: 'medium', timeStyle: 'short' })} className="shrink-0 text-xs text-foreground-muted">
                      {formatRelativeTime(c.createdAt, locale)}
                    </time>
                    {c.editedAt && <span className="shrink-0 text-xs text-foreground-muted">{t('issue.comments.edited')}</span>}
                    {mine && editing?.id !== c.id && (
                      <span className="ms-auto flex shrink-0 items-center">
                        <button type="button" onClick={() => setEditing({ id: c.id, body: c.body })} aria-label={t('issue.comments.edit')} title={t('issue.comments.edit')} className={iconBtn}>
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" onClick={() => setDeleting(c)} aria-label={t('issue.comments.delete')} title={t('issue.comments.delete')} className={`${iconBtn} hover:text-red-600`}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    )}
                  </div>
                  {editing?.id === c.id ? (
                    <div className="mt-1 space-y-2">
                      <MentionInput autoFocus label={t('issue.comments.edit')} value={editing.body} people={people} onChange={body => setEditing({ id: c.id, body })} onSubmit={save} onCancel={() => setEditing(null)} />
                      <div className="flex gap-2">
                        <FormButton type="button" onClick={save} pending={busy} disabled={!editing.body.trim()}>
                          {tc('actions.save')}
                        </FormButton>
                        <FormButton type="button" variant="secondary" onClick={() => setEditing(null)}>
                          {tc('actions.cancel')}
                        </FormButton>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-0.5">
                      <CommentBody body={c.body} />
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      ) : (
        <Muted>{t('issue.comments.none')}</Muted>
      )}

      {canWrite && (
        <div className="space-y-2">
          <MentionInput label={t('issue.comments.add')} placeholder={t('issue.comments.placeholder')} value={draft} people={people} disabled={busy} onChange={setDraft} onSubmit={send} />
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-foreground-muted">{t('issue.comments.hint')}</p>
            <FormButton type="button" onClick={send} pending={busy} disabled={!draft.trim()}>
              {t('issue.comments.send')}
            </FormButton>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!deleting}
        variant="danger"
        title={t('issue.comments.deleteTitle')}
        message={t('issue.comments.deleteMessage')}
        onClose={ok => {
          const c = deleting
          setDeleting(null)
          if (ok && c) void remove(c)
        }}
      />
    </div>
  )
}

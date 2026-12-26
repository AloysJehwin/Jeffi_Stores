'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { formatDate, formatNumber } from '@jeffi/i18n'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { NOTE_TAGS, type CustomerNote } from '@/lib/shared/customer-notes-shared'
import NoteAttachments from './NoteAttachments'
import IconButton from '@/components/ui/IconButton'
import { ACTION_ICONS } from '@/components/admin/action-icons'
import { badgeCls } from '@/components/admin/kit/tones'
import { EyeOff, ListPlus, Share2 } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'

interface CustomerNotesProps {
  customerId: string
  initialNotes: CustomerNote[]
  canWrite?: boolean
  orderId?: string | null
  returnRequestId?: string | null
}

// phone-controls: keep (also on the textarea; admin inputs get the control height from globals.css)
const inputClass =
  'w-full px-3 py-2 border border-border-secondary rounded-lg bg-surface text-foreground text-sm placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent'

export default function CustomerNotes({
  customerId,
  initialNotes,
  canWrite: canWriteProp = false,
  orderId = null,
  returnRequestId = null,
}: CustomerNotesProps) {
  const router = useRouter()
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const region = useStoreConfig().region
  // i18n-keys: admin.customers.notes.tags.*
  const tagLabel = (tag: string) => (t.has(`notes.tags.${tag}`) ? t(`notes.tags.${tag}`) : tag)
  const confirm = useConfirm()
  const canWriteScope = useCanWrite('customers:write')
  const canWrite = canWriteProp && canWriteScope
  const [notes, setNotes] = useState<CustomerNote[]>(initialNotes)
  // A refresh (e.g. after an approved agent change) brings new notes.
  useEffect(() => setNotes(initialNotes), [initialNotes])
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [tags, setTags] = useState<string[]>([])
  const [shared, setShared] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const toast = useActionToast()
  const setError = (text: string) => void (text && toast.error(text))
  const fileRef = useRef<HTMLInputElement>(null)

  const listUrl = () => {
    const p = new URLSearchParams()
    if (orderId) p.set('orderId', orderId)
    if (returnRequestId) p.set('returnRequestId', returnRequestId)
    const qs = p.toString()
    return `/api/admin/customers/${customerId}/notes${qs ? `?${qs}` : ''}`
  }

  async function reload() {
    const list = await fetch(listUrl(), { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null)
    if (Array.isArray(list?.notes)) setNotes(list.notes)
    router.refresh()
  }

  async function add() {
    if (!title.trim() && !body.trim() && files.length === 0) return
    setBusy(true)
    try {
      const fd = new FormData()
      fd.set('title', title.trim())
      fd.set('body', body.trim())
      tags.forEach(tag => fd.append('tags', tag))
      if (orderId) fd.set('orderId', orderId)
      if (returnRequestId) fd.set('returnRequestId', returnRequestId)
      fd.set('shared', shared ? 'true' : 'false')
      files.forEach(f => fd.append('files', f))
      const res = await fetch(`/api/admin/customers/${customerId}/notes`, {
        method: 'POST',
        body: fd,
        credentials: 'include',
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || t('notes.saveFailed'))
      if (Array.isArray(data.warnings) && data.warnings.length)
        toast.warning(t('notes.savedWithSkips', { warnings: data.warnings.join('; ') }))
      setTitle('')
      setBody('')
      setTags([])
      setShared(false)
      setFiles([])
      if (fileRef.current) fileRef.current.value = ''
      await reload()
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function remove(noteId: string) {
    const ok = await confirm({
      message: t('notes.deleteConfirm'),
      variant: 'danger',
      confirmLabel: t('notes.delete'),
    })
    if (!ok) return
    setBusy(true)
    try {
      await fetch(`/api/admin/customers/${customerId}/notes?noteId=${noteId}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      setNotes(prev => prev.filter(n => n.id !== noteId))
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  async function toggleShare(n: CustomerNote) {
    const next = !n.sharedWithCustomer
    if (next) {
      const ok = await confirm({
        message: t('notes.shareConfirm'),
        confirmLabel: t('notes.share'),
      })
      if (!ok) return
    }
    const res = await fetch(`/api/admin/customers/${customerId}/notes`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ noteId: n.id, shared: next }),
    })
    if (res.ok) setNotes(prev => prev.map(x => (x.id === n.id ? { ...x, sharedWithCustomer: next } : x)))
  }

  async function createTask(n: CustomerNote) {
    // i18n-ignore: saved as the task title
    const taskTitle = (n.title || n.body || 'Follow up on customer note').slice(0, 255)
    const res = await fetch(`/api/admin/customers/${customerId}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ title: taskTitle, description: n.body || null, priority: 'medium' }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      setError(data.error || t('notes.taskFailed'))
      return
    }
    toast.success(t('notes.taskCreated'))
    router.refresh()
  }

  function toggleTag(tag: string) {
    setTags(prev => (prev.includes(tag) ? prev.filter(x => x !== tag) : [...prev, tag]))
  }

  return (
    <div>
      {canWrite && (
        <div className="space-y-3 mb-4">
          <input
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder={t('notes.titlePlaceholder')}
            className={inputClass}
            maxLength={200}
          />
          <textarea
            value={body}
            onChange={e => setBody(e.target.value)}
            rows={3}
            placeholder={t('notes.bodyPlaceholder')}
            className={inputClass}
            maxLength={4000}
          />
          <div className="flex flex-wrap gap-1.5">
            {NOTE_TAGS.map(tag => (
              <button
                key={tag}
                type="button"
                onClick={() => toggleTag(tag)}
                className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors max-md:relative max-md:min-h-control max-md:hit-44 ${tags.includes(tag) ? 'bg-accent-500 text-white border-accent-500' : 'bg-surface border-border-secondary text-foreground-secondary hover:bg-surface-secondary'}`}
              >
                {tagLabel(tag)}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs text-foreground-secondary cursor-pointer">
              <span className="px-3 h-control rounded-lg border border-border-secondary bg-surface hover:bg-surface-secondary inline-flex items-center">
                {t('notes.attach')}
              </span>
              <input
                ref={fileRef}
                type="file"
                accept="image/*,audio/*"
                multiple
                className="hidden"
                onChange={e => setFiles(Array.from(e.target.files || []).slice(0, 8))}
              />
            </label>
            {files.length > 0 && (
              <span className="text-xs text-foreground-muted">
                {t('notes.filesSelected', { count: files.length, n: formatNumber(files.length) })}
              </span>
            )}
            <label className="flex items-center gap-2 text-xs text-foreground-secondary ms-auto">
              <input type="checkbox" checked={shared} onChange={e => setShared(e.target.checked)} className="rounded" />
              {t('notes.shareWithCustomer')}
            </label>
            <button
              type="button"
              onClick={add}
              disabled={busy || (!title.trim() && !body.trim() && files.length === 0)}
              className="px-4 h-control-sm whitespace-nowrap bg-accent-500 hover:bg-accent-600 text-white rounded-lg text-sm font-semibold disabled:opacity-50"
            >
              {busy ? t('notes.saving') : t('notes.add')}
            </button>
          </div>
        </div>
      )}

      {notes.length === 0 ? (
        <p className="text-sm text-foreground-muted">{t('notes.empty')}</p>
      ) : (
        <ul className="space-y-3">
          {notes.map(n => (
            <li key={n.id} className="border border-border-default rounded-lg p-3 bg-surface">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  {n.title && <p className="text-sm font-semibold text-foreground break-words">{n.title}</p>}
                  {n.body && <p className="text-sm text-foreground-secondary whitespace-pre-wrap break-words">{n.body}</p>}
                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                    {n.tags.map(tag => (
                      <span
                        key={tag}
                        className="px-2 py-0.5 rounded-full text-[11px] bg-surface-secondary text-foreground-secondary"
                      >
                        {tagLabel(tag)}
                      </span>
                    ))}
                    {n.source === 'staff_form' && (
                      <span className={badgeCls('blue')}>
                        {t('notes.staffForm')}
                      </span>
                    )}
                    {n.sharedWithCustomer && (
                      <span className={badgeCls('green')}>
                        {t('notes.sharedBadge')}
                      </span>
                    )}
                    {n.orderNumber && !orderId && (
                      <span className="text-[11px] text-foreground-muted font-mono">{t('notes.order', { number: n.orderNumber })}</span>
                    )}
                    {n.returnRequestId && (
                      <span className={badgeCls('amber')}>
                        {t('notes.returnBadge')}
                      </span>
                    )}
                  </div>
                </div>
                {canWrite && (
                  <div className="flex items-center gap-1 shrink-0">
                    <IconButton
                      icon={n.sharedWithCustomer ? EyeOff : Share2}
                      label={n.sharedWithCustomer ? t('notes.unshare') : t('notes.share')}
                      size="sm"
                      onClick={() => toggleShare(n)}
                    />
                    <IconButton icon={ListPlus} label={t('notes.task')} size="sm" onClick={() => createTask(n)} />
                    <IconButton
                      icon={ACTION_ICONS.delete.icon}
                      label={t('notes.delete')}
                      variant="danger"
                      size="sm"
                      onClick={() => remove(n.id)}
                      disabled={busy}
                    />
                  </div>
                )}
              </div>
              <NoteAttachments attachments={n.attachments} size="sm" />
              <p className="text-[11px] text-foreground-muted mt-2">
                {n.adminUsername ? `${n.adminUsername} · ` : ''}
                {formatDate(n.createdAt, locale, { day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }, region?.timeZone, region?.country)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

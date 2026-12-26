'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import AIEnrichButton, { controllerEnrichEndpoint } from '@/components/admin/AIEnrichButton'
import { Dialog } from '@/components/admin/kit/dialog'
import { EmptyState, ErrorState } from '@/components/admin/kit/states'
import { FormButton, FormField, TextArea, TextInput } from '@/components/admin/kit/form'
import { MAX_BODY, type CannedReply } from '@controller/lib/owner-support/types'
import type { Translate } from './text'
import { useLiveRefresh } from '@/lib/client/live-refresh'

const AI_ENDPOINT = controllerEnrichEndpoint('support')
const BASE = '/api/admin/ecom/support/canned'

async function errorOf(t: Translate, r: Response) {
  const d = await r.json().catch(() => null)
  return d?.error || t('support.requestFailed', { status: r.status })
}

export default function CannedReplies() {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const [replies, setReplies] = useState<CannedReply[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<CannedReply | 'new' | null>(null)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await fetch(BASE).catch(() => null)
    if (!r?.ok) {
      setError(r ? await errorOf(t, r) : t('support.canned.loadError'))
      return
    }
    setError(null)
    setReplies((await r.json()).replies ?? [])
  }, [t])
  useEffect(() => {
    void load()
  }, [load])
  // A teammate's change shows on a live refresh; a failed answer keeps the list.
  useLiveRefresh(async () => {
    const r = await fetch(BASE).catch(() => null)
    const d = r?.ok ? await r.json().catch(() => null) : null
    if (d) setReplies(d.replies ?? [])
  })

  const open = (r: CannedReply | 'new') => {
    setEditing(r)
    setTitle(r === 'new' ? '' : r.title)
    setBody(r === 'new' ? '' : r.body)
    setFormError(null)
  }

  const save = async () => {
    if (!editing) return
    setSaving(true)
    setFormError(null)
    const isNew = editing === 'new'
    const r = await fetch(isNew ? BASE : `${BASE}/${editing.id}`, {
      method: isNew ? 'POST' : 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: title.trim(), body: body.trim() }),
    }).catch(() => null)
    setSaving(false)
    if (!r?.ok) {
      setFormError(r ? await errorOf(t, r) : t('support.canned.saveError'))
      return
    }
    const { reply } = (await r.json()) as { reply: CannedReply }
    setReplies(prev => (isNew ? [reply, ...(prev ?? [])] : (prev ?? []).map(x => (x.id === reply.id ? reply : x))))
    setEditing(null)
  }

  const remove = async (id: string) => {
    const r = await fetch(`${BASE}/${id}`, { method: 'DELETE' }).catch(() => null)
    setConfirmId(null)
    if (!r?.ok) {
      setError(r ? await errorOf(t, r) : t('support.canned.deleteError'))
      return
    }
    setReplies(prev => (prev ?? []).filter(x => x.id !== id))
  }

  const addBtn = (
    <FormButton type="button" onClick={() => open('new')}>
      <Plus className="w-4 h-4 me-1" /> {t('support.canned.add')}
    </FormButton>
  )

  return (
    <div className="space-y-3 max-w-3xl">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-foreground-muted">{t('support.canned.intro')}</p>
        {replies && replies.length > 0 && addBtn}
      </div>
      {error && <ErrorState title={t('support.canned.errorTitle')} body={error} bare />}
      {replies && replies.length === 0 && <EmptyState title={t('support.canned.emptyTitle')} body={t('support.canned.emptyBody')} actionNode={addBtn} />}
      {replies && replies.length > 0 && (
        <ul className="divide-y divide-border-default rounded-xl border border-border-default bg-surface-elevated">
          {replies.map(r => (
            <li key={r.id} className="px-4 py-3 flex flex-wrap gap-3 items-start">
              <div className="min-w-0 flex-1 basis-48">
                <p className="break-words text-sm font-medium text-foreground">{r.title}</p>
                <p dir="auto" title={r.body} className="mt-0.5 text-xs text-foreground-muted line-clamp-2 whitespace-pre-wrap break-words">{r.body}</p>
              </div>
              <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-2 text-xs">
                {confirmId === r.id ? (
                  <>
                    <span className="text-foreground-muted">{t('support.canned.deleteConfirm')}</span>
                    <button type="button" onClick={() => remove(r.id)} className="text-red-600 dark:text-red-400 font-medium hover:underline">
                      {t('support.canned.confirmDelete')}
                    </button>
                    <button type="button" onClick={() => setConfirmId(null)} className="text-foreground-muted hover:text-foreground">
                      {tc('actions.cancel')}
                    </button>
                  </>
                ) : (
                  <>
                    <div className="flex gap-1">
                      <IconButton icon={Pencil} label={t('support.canned.editReply', { title: r.title })} size="sm" variant="accent" onClick={() => open(r)} />
                      <IconButton icon={Trash2} label={t('support.canned.deleteReply', { title: r.title })} size="sm" variant="danger" onClick={() => setConfirmId(r.id)} />
                    </div>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? t('support.canned.newTitle') : t('support.canned.editTitle')}
        footer={
          <>
            <FormButton type="button" variant="secondary" onClick={() => setEditing(null)}>
              {tc('actions.cancel')}
            </FormButton>
            <FormButton type="button" pending={saving} pendingLabel={tc('status.saving')} disabled={!title.trim() || !body.trim()} onClick={save}>
              {tc('actions.save')}
            </FormButton>
          </>
        }
      >
        <div className="space-y-3">
          <FormField label={t('support.canned.title')} htmlFor="canned-title">
            <TextInput id="canned-title" value={title} maxLength={120} onChange={e => setTitle(e.target.value)} />
          </FormField>
          <FormField label={t('support.canned.reply')} htmlFor="canned-body">
            <AIEnrichButton fieldLabel={t('support.canned.reply')} value={body} onChange={setBody} scope="settings:write" endpoint={AI_ENDPOINT} format="plain" multiline write maxLength={MAX_BODY} context={`A saved canned reply the Jeffi Stores support team inserts into replies to store owners (the platform's customers, in India). Reply title: ${title}`}>
              <TextArea id="canned-body" dir="auto" rows={6} value={body} maxLength={MAX_BODY} onChange={e => setBody(e.target.value)} />
            </AIEnrichButton>
          </FormField>
          {formError && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-400">
              {formError}
            </p>
          )}
        </div>
      </Dialog>
    </div>
  )
}

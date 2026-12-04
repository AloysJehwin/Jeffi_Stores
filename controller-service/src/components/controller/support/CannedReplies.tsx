'use client'

import { useCallback, useEffect, useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { Dialog } from '@/components/admin/kit/dialog'
import { EmptyState, ErrorState } from '@/components/admin/kit/states'
import { FormButton, FormField, TextArea, TextInput } from '@/components/admin/kit/form'
import { MAX_BODY, type CannedReply } from '@controller/lib/owner-support/types'

const BASE = '/api/admin/ecom/support/canned'

async function errorOf(r: Response) {
  const d = await r.json().catch(() => null)
  return d?.error || `Request failed (${r.status})`
}

export default function CannedReplies() {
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
      setError(r ? await errorOf(r) : 'Could not load canned replies.')
      return
    }
    setError(null)
    setReplies((await r.json()).replies ?? [])
  }, [])
  useEffect(() => {
    void load()
  }, [load])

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
      setFormError(r ? await errorOf(r) : 'Could not save.')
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
      setError(r ? await errorOf(r) : 'Could not delete.')
      return
    }
    setReplies(prev => (prev ?? []).filter(x => x.id !== id))
  }

  const addBtn = (
    <FormButton type="button" onClick={() => open('new')}>
      <Plus className="w-4 h-4 mr-1" /> Add reply
    </FormButton>
  )

  return (
    <div className="space-y-3 max-w-3xl">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-foreground-muted">Saved replies the team can insert from the conversation composer.</p>
        {replies && replies.length > 0 && addBtn}
      </div>
      {error && <ErrorState title="Something went wrong" body={error} bare />}
      {replies && replies.length === 0 && <EmptyState title="No canned replies yet" body="Add the answers you give most often." actionNode={addBtn} />}
      {replies && replies.length > 0 && (
        <ul className="divide-y divide-border-default rounded-xl border border-border-default bg-surface-elevated">
          {replies.map(r => (
            <li key={r.id} className="px-4 py-3 flex gap-3 items-start">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">{r.title}</p>
                <p title={r.body} className="mt-0.5 text-xs text-foreground-muted line-clamp-2 whitespace-pre-wrap">{r.body}</p>
              </div>
              <div className="shrink-0 flex flex-wrap items-center justify-end gap-2 text-xs">
                {confirmId === r.id ? (
                  <>
                    <span className="text-foreground-muted">Delete this reply?</span>
                    <button type="button" onClick={() => remove(r.id)} className="text-red-600 dark:text-red-400 font-medium hover:underline">
                      Confirm delete
                    </button>
                    <button type="button" onClick={() => setConfirmId(null)} className="text-foreground-muted hover:text-foreground">
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    <div className="flex gap-1">
                      <IconButton icon={Pencil} label={`Edit ${r.title}`} size="sm" variant="accent" onClick={() => open(r)} />
                      <IconButton icon={Trash2} label={`Delete ${r.title}`} size="sm" variant="danger" onClick={() => setConfirmId(r.id)} />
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
        title={editing === 'new' ? 'New canned reply' : 'Edit canned reply'}
        footer={
          <>
            <FormButton type="button" variant="secondary" onClick={() => setEditing(null)}>
              Cancel
            </FormButton>
            <FormButton type="button" pending={saving} pendingLabel="Saving..." disabled={!title.trim() || !body.trim()} onClick={save}>
              Save
            </FormButton>
          </>
        }
      >
        <div className="space-y-3">
          <FormField label="Title" htmlFor="canned-title">
            <TextInput id="canned-title" value={title} maxLength={120} onChange={e => setTitle(e.target.value)} />
          </FormField>
          <FormField label="Reply" htmlFor="canned-body">
            <TextArea id="canned-body" rows={6} value={body} maxLength={MAX_BODY} onChange={e => setBody(e.target.value)} />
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

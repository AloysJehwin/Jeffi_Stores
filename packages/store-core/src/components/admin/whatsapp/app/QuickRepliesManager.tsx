'use client'

import { useCallback, useEffect, useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { btnGhost, btnPrimary, inputCls, useActionToast } from '@/components/admin/kit'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { WaQuickReply } from '@/lib/support/inbox-types'
import { waApi } from './api'
import { cleanShortcut } from './thread/composer/quick-replies'

interface Draft {
  shortcut: string
  body: string
}

function Fields({ draft, onChange, onSave, onCancel, busy, error, saveLabel }: { draft: Draft; onChange: (d: Draft) => void; onSave: () => void; onCancel?: () => void; busy: boolean; error: string | null; saveLabel: string }) {
  const ok = draft.shortcut.length > 0 && draft.body.trim().length > 0
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5">
        <span className="text-sm text-foreground-muted">/</span>
        <input aria-label="Shortcut" className={`${inputCls} max-w-48`} maxLength={32} placeholder="shortcut" value={draft.shortcut} onChange={e => onChange({ ...draft, shortcut: cleanShortcut(e.target.value) })} />
      </div>
      <textarea aria-label="Reply text" className={`${inputCls} min-h-20`} maxLength={4096} rows={3} placeholder="Reply text. {name} fills the customer's first name." value={draft.body} onChange={e => onChange({ ...draft, body: e.target.value })} />
      {error && <p role="alert" className="text-xs text-red-500">{error}</p>}
      <div className="flex gap-2">
        <button type="button" className={btnPrimary} disabled={busy || !ok} onClick={onSave}>{busy ? 'Saving…' : saveLabel}</button>
        {onCancel && <button type="button" className={btnGhost} disabled={busy} onClick={onCancel}>Cancel</button>}
      </div>
    </div>
  )
}

/** The team's "/" quick replies: add, edit in place, delete with an inline confirm. */
export default function QuickRepliesManager() {
  const toast = useActionToast()
  const canWrite = useCanWrite('whatsapp')
  const [list, setList] = useState<WaQuickReply[] | null>(null)
  const [adding, setAdding] = useState<Draft>({ shortcut: '', body: '' })
  const [editId, setEditId] = useState<string | null>(null)
  const [editing, setEditing] = useState<Draft>({ shortcut: '', body: '' })
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const r = await waApi<{ replies?: WaQuickReply[] }>('quick-replies')
    if (r.ok) setList(r.data.replies ?? [])
    else {
      setList([])
      setError(r.error)
    }
  }, [])
  useEffect(() => void load(), [load])

  const add = async () => {
    setBusy(true)
    setError(null)
    const r = await waApi<{ reply: WaQuickReply }>('quick-replies', 'POST', { shortcut: adding.shortcut, body: adding.body.trim() })
    setBusy(false)
    if (!r.ok) return void setError(r.error)
    setAdding({ shortcut: '', body: '' })
    toast.success('Quick reply added')
    await load()
  }
  const saveEdit = async () => {
    setBusy(true)
    setError(null)
    const r = await waApi(`quick-replies/${editId}`, 'PATCH', { shortcut: editing.shortcut, body: editing.body.trim() })
    setBusy(false)
    if (!r.ok) return void setError(r.error)
    setEditId(null)
    toast.success('Quick reply saved')
    await load()
  }
  const remove = async (id: string) => {
    setBusy(true)
    const r = await waApi(`quick-replies/${id}`, 'DELETE')
    setBusy(false)
    setDeleteId(null)
    if (!r.ok) return void toast.error(r.error ?? 'Could not delete')
    toast.success('Quick reply deleted')
    await load()
  }

  return (
    <section aria-label="Quick replies" className="border-b border-border-default px-4 py-4">
      <h3 className="text-sm font-semibold text-foreground">Quick replies</h3>
      <p className="mt-0.5 text-xs text-foreground-muted">Shared with your team. Type / in a message to insert one.</p>

      <ul className="mt-3 space-y-2">
        {(list ?? []).map(r =>
          editId === r.id ? (
            <li key={r.id} className="rounded-lg border border-border-default p-2.5">
              <Fields draft={editing} onChange={setEditing} onSave={saveEdit} onCancel={() => { setEditId(null); setError(null) }} busy={busy} error={error} saveLabel="Save" />
            </li>
          ) : (
            <li key={r.id} className="rounded-lg border border-border-default px-2.5 py-2">
              <div className="flex items-start gap-2">
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold text-foreground">/{r.shortcut}</span>
                  <span className="block whitespace-pre-wrap break-words text-xs text-foreground-secondary line-clamp-3">{r.body}</span>
                </span>
                {canWrite && deleteId !== r.id && (
                  <>
                    <button type="button" aria-label={`Edit /${r.shortcut}`} onClick={() => { setEditId(r.id); setEditing({ shortcut: r.shortcut, body: r.body }); setError(null) }} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-foreground-muted hover:bg-surface-secondary">
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" aria-label={`Delete /${r.shortcut}`} onClick={() => setDeleteId(r.id)} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-red-500 hover:bg-surface-secondary">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
              {deleteId === r.id && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-foreground">Delete /{r.shortcut}?</span>
                  <button type="button" disabled={busy} onClick={() => remove(r.id)} className="h-7 rounded-lg bg-red-600 px-2.5 font-medium text-white hover:bg-red-700 disabled:opacity-50">Yes, delete</button>
                  <button type="button" disabled={busy} onClick={() => setDeleteId(null)} className="h-7 rounded-lg border border-border-default px-2.5 text-foreground-secondary hover:bg-surface-secondary">Keep it</button>
                </div>
              )}
            </li>
          )
        )}
        {list && !list.length && <li className="text-xs text-foreground-muted">No quick replies yet.</li>}
      </ul>

      {canWrite ? (
        <div className="mt-3">
          <p className="mb-1.5 inline-flex items-center gap-1 text-xs font-medium text-foreground-secondary"><Plus className="h-3.5 w-3.5" /> New quick reply</p>
          <Fields draft={adding} onChange={setAdding} onSave={add} busy={busy && !editId} error={editId ? null : error} saveLabel="Add quick reply" />
        </div>
      ) : (
        <p className="mt-3 text-xs text-foreground-muted">You can view quick replies but not change them.</p>
      )}
    </section>
  )
}

'use client'

import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { api, useActionToast } from '@/components/admin/kit'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton } from '@/components/admin/kit/form'

type What = 'mine' | 'all'

/** Deletes a chat's content: the viewer's own messages, or everyone's where they may. */
export default function ClearChat({ apiBase, channelId, name, canClearAll }: { apiBase: string; channelId: string; name: string; canClearAll: boolean }) {
  const toast = useActionToast()
  const [open, setOpen] = useState(false)
  const [what, setWhat] = useState<What>('mine')
  const [busy, setBusy] = useState(false)
  const choices: { id: What; label: string; hint: string }[] = [
    { id: 'mine', label: 'My messages', hint: 'Your messages and files. The others keep theirs.' },
    ...(canClearAll ? [{ id: 'all' as const, label: 'Everything, for everyone', hint: 'All messages, files and threads in this chat.' }] : []),
  ]
  const run = async () => {
    setBusy(true)
    const r = await api(`${apiBase}/channels/${channelId}/messages`, { method: 'DELETE', json: { what } })
    setBusy(false)
    if (!r.ok) return void toast.error(r.data.error ?? 'Could not delete')
    setOpen(false)
    toast.success('Deleted')
  }
  return (
    <section className="border-t border-border-default px-4 py-3">
      <button
        type="button"
        onClick={() => {
          setWhat('mine')
          setOpen(true)
        }}
        className="flex items-center gap-2 text-sm font-medium text-red-600 hover:underline max-md:min-h-control dark:text-red-400"
      >
        <Trash2 className="h-4 w-4" aria-hidden /> Delete chat content
      </button>
      <Dialog
        open={open}
        onClose={() => !busy && setOpen(false)}
        title="Delete chat content"
        description={`The chat with ${name} stays; what you choose is deleted for good.`}
        size="sm"
        footer={
          <>
            <FormButton type="button" variant="secondary" onClick={() => setOpen(false)} disabled={busy}>Cancel</FormButton>
            <button type="button" onClick={() => void run()} disabled={busy} className="control-md bg-red-600 font-semibold text-white hover:bg-red-700 disabled:opacity-50">
              Delete
            </button>
          </>
        }
      >
        <div role="radiogroup" aria-label="What to delete" className="space-y-2">
          {choices.map(c => (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={what === c.id}
              onClick={() => setWhat(c.id)}
              className={`flex w-full items-start gap-3 rounded-lg border p-3 text-start ${what === c.id ? 'border-primary-500 bg-primary-500/5' : 'border-border-default hover:bg-surface-secondary'}`}
            >
              <span aria-hidden className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${what === c.id ? 'border-primary-500' : 'border-border-secondary'}`}>
                {what === c.id && <span className="h-2 w-2 rounded-full bg-primary-500" />}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">{c.label}</span>
                <span className="block text-xs text-foreground-muted">{c.hint}</span>
              </span>
            </button>
          ))}
        </div>
      </Dialog>
    </section>
  )
}

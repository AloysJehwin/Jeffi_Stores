'use client'

import { useState } from 'react'
import { TIME_ZONE, addZonedDays, startOfZonedDay } from '@jeffi/i18n'
import { api, useActionToast } from '@/components/admin/kit'
import { FormButton, FormField, TextArea, TextInput } from '@/components/admin/kit/form'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import type { ThreadMessage } from './MessageBubble'
import PaneHeader from './PaneHeader'
import { RecordChip } from './RecordCards'

/** The task a message becomes: title from the message, an assignee from the chat, a due date, notes. */
export default function TaskPane({ apiBase, channelId, message, members, me, onBack, onClose, onCreated }: { apiBase: string; channelId: string; message: ThreadMessage; members: { adminId: string; name: string }[]; me: string; onBack: () => void; onClose: () => void; onCreated: () => void }) {
  const zone = useStoreConfig().region?.timeZone ?? TIME_ZONE
  const toast = useActionToast()
  const firstLine = message.body.trim().split('\n')[0]
  const [title, setTitle] = useState((firstLine || message.attachments?.[0]?.name || '').slice(0, 200))
  const [assignee, setAssignee] = useState(members.some(m => m.adminId === me) ? me : members[0]?.adminId ?? '')
  const [due, setDue] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const record = message.records?.[0] ?? null

  const create = async () => {
    setBusy(true)
    const r = await api(`${apiBase}/tasks`, {
      method: 'POST',
      json: {
        channelId,
        messageId: message.id,
        title: title.trim(),
        assigneeId: assignee,
        // Due at 23:59 that day on the store's clock.
        ...(due ? { dueAt: new Date(+startOfZonedDay(zone, addZonedDays(zone, due, 1)) - 60_000).toISOString() } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        ...(record ? { record } : {}),
      },
    })
    setBusy(false)
    if (!r.ok) return toast.error(r.data.error ?? 'Could not create the task')
    toast.success('Task created')
    onCreated()
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <PaneHeader title="Make a task" subtitle={`From ${message.authorName}'s message`} onBack={onBack} onClose={onClose} />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <FormField label="Title" htmlFor="task-title" required>
          <TextInput id="task-title" maxLength={200} value={title} onChange={e => setTitle(e.target.value)} />
        </FormField>
        <FormField label="Assign to" htmlFor="task-assignee">
          <AdminSelect id="task-assignee" ariaLabel="Assign to" value={assignee} onChange={setAssignee} options={members.map(m => ({ value: m.adminId, label: m.adminId === me ? `${m.name} (you)` : m.name }))} />
        </FormField>
        <FormField label="Due date" htmlFor="task-due">
          <DatePicker value={due} onChange={setDue} clearable aria-label="Due date" placeholder="No due date" />
        </FormField>
        <FormField label="Notes" htmlFor="task-notes">
          <TextArea id="task-notes" rows={3} maxLength={2000} value={notes} onChange={e => setNotes(e.target.value)} />
        </FormField>
        {record && (
          <FormField label="Linked record">
            <RecordChip record={record} />
          </FormField>
        )}
      </div>
      <div className="flex shrink-0 justify-end gap-2 border-t border-border-default p-3">
        <FormButton type="button" variant="secondary" onClick={onBack}>
          Cancel
        </FormButton>
        <FormButton type="button" disabled={!title.trim() || !assignee} pending={busy} pendingLabel="Creating" onClick={() => void create()}>
          Create task
        </FormButton>
      </div>
    </div>
  )
}

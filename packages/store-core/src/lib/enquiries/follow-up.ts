import { query, queryOne } from '@/lib/shared/db'
import { createIssue, updateIssue } from '@/lib/tasks/issues'
import { issuesForRecord } from '@/lib/tasks/records'
import { addReminder } from '@/lib/tasks/reminders'
import type { TeamViewer } from '@/lib/team-hub/types'
import { TOUCHED } from './change'
import { sourceName } from './sources'

// "Remind me" on an enquiry: a task of the staff member's own, linked to the enquiry, with a reminder at that time. The
// job of the task reminders delivers it.

export interface FollowUp {
  key: string
  remindAt: string
}

/** `titleOf` words the task in the caller's language; the buyer's name stays out, since more people read tasks. */
export async function remindOfEnquiry(
  id: string,
  viewer: TeamViewer,
  input: { remindAt: string; note?: string | null },
  titleOf: (source: string, product: string | null) => Promise<string>
): Promise<FollowUp | null> {
  const e = await queryOne<{ source: string; product: string | null }>(`SELECT source, COALESCE(product_name, category_name) AS product FROM channel_enquiries WHERE id = $1::uuid`, [id])
  if (!e) return null
  const title = (await titleOf(sourceName(e.source), e.product)).slice(0, 200)
  const mine = (await issuesForRecord('enquiry', id)).find(t => t.title === title && t.assignee?.id === viewer.id && t.statusCategory !== 'done')
  const task = mine
    ? await updateIssue(viewer.id, mine.key, { dueAt: input.remindAt }, viewer)
    : await createIssue(viewer.id, { title, assigneeId: viewer.id, dueAt: input.remindAt, records: [{ kind: 'enquiry', id }] }, viewer)
  const r = await addReminder(viewer.id, task.key, input)
  await query(`UPDATE channel_enquiries SET ${TOUCHED} WHERE id = $1::uuid`, [id])
  return { key: task.key, remindAt: r.remindAt }
}

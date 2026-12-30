import { openDm, requireMember } from './channels'
import { insertMessage } from './messages'
import { requireReadable } from './records'
import { ADMIN_TEAM_SCOPE, type TeamScope } from './scope'
import { TeamHubError, type RecordRef, type TeamMessage, type TeamViewer } from './types'

/** Posts one record (with an optional note) to a channel or a member's DM; every other member is notified. */
export async function shareRecord(
  adminId: string,
  viewer: TeamViewer,
  input: { record: RecordRef; channelId?: string | null; adminId?: string | null; note?: string | null },
  s: TeamScope = ADMIN_TEAM_SCOPE
): Promise<{ channelId: string; message: TeamMessage }> {
  if (!!input.channelId === !!input.adminId) throw new TeamHubError(400, 'Pick one place to share it')
  const note = (input.note ?? '').trim()
  const records = await requireReadable(viewer, [input.record], s)
  const channelId = input.channelId ?? (await openDm(adminId, input.adminId!, s)).channelId
  const m = await requireMember(channelId, adminId, s)
  const message = await insertMessage(adminId, channelId, m, { body: note, records }, s, { notifyShare: true })
  return { channelId, message }
}

/** Posts a link (title + URL, with an optional note) to a channel or a member's DM; every other member is notified. */
export async function shareLink(
  adminId: string,
  input: { link: { url: string; title?: string | null }; channelId?: string | null; adminId?: string | null; note?: string | null },
  s: TeamScope = ADMIN_TEAM_SCOPE
): Promise<{ channelId: string; message: TeamMessage }> {
  if (!!input.channelId === !!input.adminId) throw new TeamHubError(400, 'Pick one place to share it')
  const note = (input.note ?? '').trim()
  const title = (input.link.title ?? '').trim()
  const body = [note, title ? `${title}\n${input.link.url}` : input.link.url].filter(Boolean).join('\n\n')
  const channelId = input.channelId ?? (await openDm(adminId, input.adminId!, s)).channelId
  const m = await requireMember(channelId, adminId, s)
  const message = await insertMessage(adminId, channelId, m, { body, records: [] }, s, { notifyShare: true })
  return { channelId, message }
}

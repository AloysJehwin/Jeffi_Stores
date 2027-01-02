import * as channels from '@/lib/team-hub/channels'
import * as messages from '@/lib/team-hub/messages'
import * as meetings from '@/lib/team-hub/meetings'
import * as google from '@/lib/team-hub/google-account'
import * as directory from '@/lib/team-hub/directory'
import * as email from '@/lib/team-hub/email'
import * as presence from '@/lib/team-hub/presence'
import * as reminders from '@/lib/team-hub/reminders'
import * as uploads from '@/lib/team-hub/uploads'
import { subscribeScoped } from '@/lib/team-hub/events'
import type { TeamEvent } from '@/lib/team-hub/types'
import { CONTROLLER_TEAM_SCOPE as S } from './scope'

// The shared team-hub functions bound to the controller's scope, so the routes read like the store admin's.

export { CONTROLLER_TEAM_SCOPE } from './scope'

export const listChannels = (id: string) => channels.listChannels(id, S)
export const openDm = (id: string, other: string) => channels.openDm(id, other, S)
export const createGroup = (id: string, input: Parameters<typeof channels.createGroup>[1]) => channels.createGroup(id, input, S)
export const updateGroup = (channelId: string, actor: string, patch: Parameters<typeof channels.updateGroup>[2]) => channels.updateGroup(channelId, actor, patch, S)
export const addMembers = (channelId: string, actor: string, ids: string[]) => channels.addMembers(channelId, actor, ids, S)
export const removeMember = (channelId: string, actor: string, target: string) => channels.removeMember(channelId, actor, target, S)

export const listMessages = (id: string, channelId: string, opts: Parameters<typeof messages.listMessages>[2]) => messages.listMessages(id, channelId, opts, S)
export const postMessage = (id: string, channelId: string, input: Parameters<typeof messages.postMessage>[2]) => messages.postMessage(id, channelId, input, S)
export const editMessage = (id: string, messageId: string, body: string) => messages.editMessage(id, messageId, body, S)
export const deleteMessage = (id: string, messageId: string, moderator: boolean) => messages.deleteMessage(id, messageId, S, moderator)
export const clearChannel = (id: string, channelId: string, what: 'mine' | 'all', moderator: boolean) => messages.clearChannel(id, channelId, what, S, moderator)
export const toggleReaction = (id: string, messageId: string, emoji: string) => messages.toggleReaction(id, messageId, emoji, S)
export const markRead = (id: string, channelId: string) => messages.markRead(id, channelId, S)

export const createMeeting = (id: string, input: Parameters<typeof meetings.createMeeting>[1]) => meetings.createMeeting(id, input, S)
export const listMeetings = (id: string, opts?: Parameters<typeof meetings.listMeetings>[1]) => meetings.listMeetings(id, opts, S)
export const updateMeeting = (id: string, meetingId: string, patch: Parameters<typeof meetings.updateMeeting>[2]) => meetings.updateMeeting(id, meetingId, patch, S)
export const cancelMeeting = (id: string, meetingId: string) => meetings.cancelMeeting(id, meetingId, S)
export const googleUpcoming = (id: string) => meetings.googleUpcoming(id, S)

export const googleStatus = (id: string) => google.googleStatus(id, S)
export const saveGoogleAccount = (id: string, x: Parameters<typeof google.saveGoogleAccount>[1]) => google.saveGoogleAccount(id, x, S)
export const disconnectGoogle = (id: string) => google.disconnectGoogle(id, S)

export const listMembers = () => directory.listMembers(S)
export const sendTeamEmail = (id: string, input: Parameters<typeof email.sendTeamEmail>[1]) => email.sendTeamEmail(id, input, S)
export const touchMember = (id: string) => presence.touchMember(id, {}, S)
export const sendMeetingReminders = () => reminders.sendMeetingReminders(S)
export const subscribeTeamEvents = (id: string, fn: (e: TeamEvent) => void) => subscribeScoped(S, id, fn)
export const storeUpload = (id: string, file: File) => uploads.storeTeamUpload(id, file, S)
export { presignAttachments } from '@/lib/team-hub/messages'

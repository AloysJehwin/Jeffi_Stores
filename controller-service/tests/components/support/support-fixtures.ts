import type { ChannelState, InboxPerson, PersonDetail, PersonMessage, StartTarget } from '@controller/lib/owner-support/inbox-types'
import type { OwnerConversation, OwnerMessage, SupportChannel } from '@controller/lib/owner-support/types'
import type { TeamWaContactPane, TeamWaConversation, TeamWaMessage } from '@controller/lib/team-whatsapp/types'
import type { TemplateOption } from '@/lib/support/inbox-types'

// Made-up people for the Support inbox tests: an owner (c1, o1, store t1) and a lead (w1).

const now = () => new Date().toISOString()

export const ownerConv = (o: Partial<OwnerConversation> = {}): OwnerConversation => ({
  id: 'c1', ownerId: 'o1', ownerName: 'Test Owner', ownerEmail: 'owner@example.test', tenantId: 't1', tenantName: 'Test Store', tenantSlug: 'test-store',
  channel: 'chat', subject: null, contactName: null, contactPhone: null, contactEmail: null, status: 'open',
  assigneeId: null, assigneeName: null, waWindowOpen: false, unread: 0, lastMessageAt: now(), lastMessage: null, createdAt: now(), ...o,
})

export const teamConv = (o: Partial<TeamWaConversation> = {}): TeamWaConversation => ({
  id: 'w1', phone: '+15555550142', contactId: 'k1', contactName: 'Lead Person', businessName: 'Lead Shop', status: 'open',
  assigneeRole: null, assigneeId: null, assigneeName: null, handoffReason: null, handoffAt: null,
  takenOverAt: null, takenOverBy: null, takenOverByName: null, waWindowOpen: true, waWindowExpiresAt: null, block: null,
  unread: 0, lastMessageAt: now(), lastPreview: null, createdAt: now(), ...o,
})

export const contactPane = (o: Partial<TeamWaContactPane> = {}): TeamWaContactPane => ({
  contactId: 'k1', businessName: 'Lead Shop', ownerName: 'Lead Person', category: 'Hardware', city: 'Testville', language: 'en', status: 'interested',
  consentWhatsappAt: '2026-12-20T10:00:00Z', optedOutAt: null, flags: { interested: true },
  lastCall: { id: 'call1', startedAt: '2026-12-20T09:00:00Z', durationS: 95, outcome: 'interested', summary: 'Asked for a callback', transcript: [{ role: 'agent', text: 'Hello' }, { role: 'user', text: 'Hi' }] },
  showcase: { siteId: 's1', url: 'https://lead-shop.example.test' },
  href: '/outreach/contacts/k1',
  ...o,
})

/** A channel the person can be written on; WhatsApp from the ecom number with its window open. */
export const channelState = (channel: SupportChannel, o: Partial<ChannelState> = {}): ChannelState => ({
  channel, reachable: true, refusal: null, number: channel === 'whatsapp' ? 'ecom' : null, windowOpen: channel === 'whatsapp', windowExpiresAt: null, marketing: false, ...o,
})

/** The owner with one Help chat conversation, linked to their store. */
export const personDetail = (o: Partial<PersonDetail> = {}): PersonDetail => ({
  key: 'owner:o1', id: 'c1', name: 'Test Owner', store: 'Test Store', phone: null, email: 'owner@example.test', ownerId: 'o1', tenantId: 't1',
  status: 'open', automated: false, assigneeId: null, assigneeName: null, assigneeRole: null, unread: 0,
  conversations: [{ id: 'c1', kind: 'owner', status: 'open', unread: 0 }],
  owner: ownerConv(), ownerConversationIds: ['c1'], team: null, teamConversationIds: [], contact: null,
  channels: [channelState('chat')], replyChannel: 'chat',
  ...o,
})

/** The lead behind a Team WhatsApp chat (no owner). */
export const leadPerson = (o: Partial<PersonDetail> = {}): PersonDetail =>
  personDetail({
    key: 'phone:5555550142', id: 'w1', name: 'Lead Person', store: 'Lead Shop', phone: '+15555550142', email: null, ownerId: null, tenantId: null,
    conversations: [{ id: 'w1', kind: 'team', status: 'open', unread: 0 }],
    owner: null, ownerConversationIds: [], team: teamConv(), teamConversationIds: ['w1'], contact: contactPane(),
    channels: [channelState('whatsapp', { number: 'team' })], replyChannel: 'whatsapp',
    ...o,
  })

export const inboxPerson = (o: Partial<InboxPerson> = {}): InboxPerson => ({
  key: 'owner:o1', id: 'c1', name: 'Test Owner', store: 'Test Store', phone: null, email: 'owner@example.test', ownerId: 'o1', tenantId: 't1',
  status: 'open', automated: false, takenOver: false, assigneeId: null, assigneeName: null, assigneeRole: null, unread: 0,
  channels: ['chat'], lastAt: now(), lastChannel: 'chat', preview: { text: 'My store is slow', from: 'them', authorId: null },
  ...o,
})

export const ownerMsg = (o: Partial<OwnerMessage> = {}): OwnerMessage => ({
  id: 'm1', conversationId: 'c1', sender: 'owner', kind: 'message', channel: 'chat', body: 'Hello', authorId: null, authorName: null,
  status: 'received', error: null, aiDrafted: false, viaTemplate: false, attachments: [], createdAt: now(), ...o,
})

export const teamMsg = (o: Partial<TeamWaMessage> = {}): TeamWaMessage => ({
  id: 'x1', conversationId: 'w1', direction: 'in', kind: 'text', body: 'Hello', templateSlug: null, media: null, status: 'received', error: null,
  authorId: null, authorName: null, sender: 'customer', workflowId: null, workflowName: null, runId: null, runHref: null, call: null, createdAt: now(), ...o,
})

/** Timeline entries as the person's messages API returns them. */
export const fromOwner = (m: OwnerMessage): PersonMessage => ({ id: m.id, at: m.createdAt, channel: m.channel, number: m.channel === 'whatsapp' ? 'ecom' : null, owner: m })
export const fromTeam = (m: TeamWaMessage): PersonMessage => ({ id: m.id, at: m.createdAt, channel: 'whatsapp', number: 'team', team: m })

export const startTarget = (o: Partial<StartTarget> = {}): StartTarget => ({
  kind: 'owner', id: 'o1', name: 'Test Owner', store: 'Test Store', phone: '+15555550123', email: 'owner@example.test', existingId: null,
  whatsapp: { number: 'ecom', refusal: null, marketing: false },
  ...o,
})

/** One number's templates: Support's own reply template, three approved ones and one still waiting. */
export const TEMPLATES: TemplateOption[] = [
  { slug: 'support/reply', name: 'Support reply template', body: 'Message from Support: {{1}}', variables: ['message'], category: 'UTILITY', header: null, approved: true },
  { slug: 'support/thanks', name: 'Thanks note', body: 'Thanks for writing to us.', variables: [], category: 'UTILITY', header: null, approved: true },
  { slug: 'support/follow', name: 'Follow up', body: 'Hi {{1}}, any news on your order?', variables: ['customer_name'], category: 'UTILITY', header: null, approved: true },
  { slug: 'promo/sale', name: 'Sale offer', body: 'Big sale this week.', variables: [], category: 'MARKETING', header: null, approved: true },
  { slug: 'support/pending', name: 'Pending one', body: 'Not approved yet.', variables: [], category: 'UTILITY', header: null, approved: false },
]

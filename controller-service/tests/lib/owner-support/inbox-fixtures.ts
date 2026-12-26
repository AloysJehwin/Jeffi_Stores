// Made-up people, conversations and Team chats shared by the inbox tests.
export const ME = '44444444-4444-4444-8444-444444444444'
export const me = { id: ME, role: 'support' }
export const OWNER = '77777777-7777-4777-8777-777777777777'
export const TENANT = '55555555-5555-4555-8555-555555555555'
export const MEMBER = '99999999-9999-4999-8999-999999999999'
export const CONTACT = '88888888-8888-4888-8888-888888888888'
export const O1 = '11111111-1111-4111-8111-111111111111'
export const O2 = '12222222-2222-4222-8222-222222222222'
export const T1 = '21111111-1111-4111-8111-111111111111'
export const CURSOR = '66666666-6666-4666-8666-666666666666'
export const SOON = new Date(Date.now() + 3_600_000).toISOString()
export const LATER = new Date(Date.now() + 7_200_000).toISOString()

// A people row as the page query returns it.
export const row = (over: Record<string, unknown> = {}) => ({
  person_key: 'o:' + OWNER,
  anchor_id: O1,
  sort_at: '2026-12-20T10:00:00.000Z',
  sort_key: '2026-12-20T10:00:00.000000Z',
  unread: 0,
  status: 'open',
  automated: false,
  taken_over: false,
  ch_chat: false,
  ch_whatsapp: true,
  ch_email: false,
  owner_id: null,
  tenant_id: null,
  name: null,
  business: null,
  phone: null,
  email: null,
  owner_name: null,
  owner_email: null,
  tenant_name: null,
  assignee_id: null,
  assignee_name: null,
  assignee_email: null,
  assignee_role: null,
  last_src: 'owner',
  last_channel: 'whatsapp',
  preview: null,
  preview_sender: null,
  preview_kind: null,
  preview_author: null,
  ...over,
})

// One conversation of a person (the items CTE), either kind.
export const item = (over: Record<string, unknown>) => ({
  src: 'owner',
  id: O1,
  person_key: 'o:' + OWNER,
  sort_at: '2026-12-20T10:00:00.000Z',
  unread: 0,
  status: 'open',
  assignee_id: null,
  assignee_role: null,
  automated: false,
  taken_over: false,
  ch_chat: false,
  ch_whatsapp: false,
  ch_email: false,
  owner_id: null,
  tenant_id: null,
  name: null,
  business: null,
  phone: null,
  email: null,
  last_channel: 'whatsapp',
  ...over,
})

// A Team WhatsApp chat row (team store CONV_SELECT).
export const teamRow = (over: Record<string, unknown> = {}) => ({
  id: T1,
  phone: '+15555550123',
  contact_id: CONTACT,
  contact_name: null,
  owner_name: 'Test Owner',
  business_name: 'Lead Business',
  status: 'open',
  assignee_role: null,
  assignee_id: null,
  unread: 0,
  contact_status: 'contacted',
  consent_whatsapp_at: null,
  opted_out_at: null,
  suppressed: false,
  last_inbound_at: '2026-12-20T09:00:00.000Z',
  consent_at: null,
  wa_window_expires_at: null,
  taken_over_at: null,
  last_message_at: '2026-12-20T09:00:00.000Z',
  created_at: '2026-12-01T00:00:00.000Z',
  ...over,
})

export const ownerConv = (over: Record<string, unknown> = {}) => ({
  id: O1,
  ownerId: OWNER,
  ownerName: 'Test Owner',
  ownerEmail: 'owner@example.test',
  contactEmail: null,
  tenantId: TENANT,
  tenantName: 'Test Store',
  waWindowOpen: false,
  ...over,
})

export const closed = (channel: string, refusal: string) => ({ channel, reachable: false, refusal, number: null, windowOpen: false, windowExpiresAt: null, marketing: false })
export const open = (channel: string) => ({ ...closed(channel, ''), reachable: true, refusal: null })

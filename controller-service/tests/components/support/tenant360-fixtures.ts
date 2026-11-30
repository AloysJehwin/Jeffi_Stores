import type { Tenant360 } from '@controller/lib/owner-support/types'

export const tenant360 = (over: Partial<Tenant360> = {}): Tenant360 => ({
  tenant: {
    id: 't1',
    slug: 'latte-cafe',
    name: 'Latte Cafe',
    status: 'active',
    plan: 'Growth',
    services: ['store'],
    createdAt: '2026-11-01T00:00:00Z',
    storeUrl: 'https://latte.example.com',
    adminUrl: 'https://latte-admin.example.com',
    region: 'ap-south-1',
  },
  owners: [{ id: 'o1', email: 'asha@latte.example', name: 'Asha Rao', phone: '+919900000001' }],
  health: { status: 'degraded', serversRunning: null, podsReady: 3, podsTotal: 5, note: 'One pod restarting' },
  provisioning: {
    job: { id: 'j1', status: 'failed', step: 'dns', attempts: 3, lastError: 'Zone not found', nextAttemptAt: '2026-11-29T10:00:00Z', updatedAt: null },
    runStatus: 'failed',
    progress: { done: 1, total: 3 },
    steps: [
      { id: 'db', label: 'Create database', status: 'success', startedAt: null, durationMs: 1500, attempts: 1, detail: null },
      { id: 'dns', label: 'Point DNS', status: 'failed', startedAt: null, durationMs: null, attempts: 3, detail: 'Zone not found' },
      { id: 'tls', label: 'Issue certificate', status: 'pending', startedAt: null, durationMs: null, attempts: 0, detail: null },
    ],
    canRetry: true,
  },
  billing: {
    subscription: { status: 'active', interval: 'monthly', amountPaise: 99900, currentEnd: '2026-12-15T00:00:00Z', paymentMethod: 'UPI' },
    monthlyPaise: 149900,
    lines: [{ id: 'l1', kind: 'service', label: 'Store', status: 'active', amountPaise: 99900, trialEndsAt: null }],
    trials: [
      { id: 'l2', kind: 'service', label: 'Messaging trial', trialEndsAt: '2026-12-01T00:00:00Z', onSubscription: false },
      { id: 'l3', kind: 'service', label: 'Documents trial', trialEndsAt: '2026-12-05T00:00:00Z', onSubscription: true },
    ],
  },
  wallet: { balance: 40, minBalance: 100, currency: 'INR', recent: [{ type: 'debit', category: 'messaging', amount: 12.5, note: 'SMS batch', at: '2026-11-28T08:00:00Z' }] },
  kyc: { status: 'approved', businessName: 'Latte Cafe LLP', reviewedAt: '2026-11-02T00:00:00Z', reviewerNote: 'All documents match', approvals: [{ service: 'messaging', status: 'approved' }] },
  numbers: [{ channel: 'whatsapp', audience: 'customer', sender: '+18722704479', status: 'active' }],
  conversations: [
    {
      id: 'c1', ownerId: 'o1', ownerName: 'Asha Rao', ownerEmail: 'asha@latte.example', tenantId: 't1', tenantName: 'Latte Cafe', tenantSlug: 'latte-cafe',
      channel: 'whatsapp', subject: null, contactName: null, contactPhone: null, contactEmail: null, status: 'open', assigneeId: null, assigneeName: null,
      waWindowOpen: true, unread: 1, lastMessageAt: new Date().toISOString(),
      lastMessage: { sender: 'owner', kind: 'message', text: 'My domain is not working', at: new Date().toISOString() },
      createdAt: '2026-11-20T00:00:00Z',
    },
  ],
  recentMessages: null,
  emails: [
    { kind: 'welcome', available: true, reason: null },
    { kind: 'verification', available: false, reason: 'The application was not approved yet' },
  ],
  ...over,
})

import type { AttentionItem } from '@/lib/overview/attention'
import type { ActivityRow, HomeInfra, HomeRevenue, HomeStores, HomeTopStores, HomeUsage } from '@controller/lib/overviews/controller-home'

export const period = { from: '2026-11-01', to: '2026-11-07' }
const prevRange = { from: '2026-10-25', to: '2026-10-31' }

export const stores: HomeStores = {
  range: period,
  previous_range: prevRange,
  bucket: 'day',
  status: { total: 120, live: 80, setting_up: 10, provisioning: 4, in_review: 3, suspended: 5, churned: 20, rejected: 0 },
  signups: { cur: 20, prev: 16, delta: 0.25 },
  store_signups: { cur: 20, prev: 15, delta: 0.33 },
  converted: { cur: 10, prev: 6, delta: 0.66 },
  conversion: { cur: 0.5, prev: 0.4, delta: 0.25 },
  went_live: { cur: 8, prev: 5, delta: 0.6 },
  series: [
    { bucket: '2026-11-01', current: 3, previous: 2 },
    { bucket: '2026-11-02', current: 5, previous: 4 },
  ],
}

export const revenue: HomeRevenue = {
  range: period,
  previous_range: prevRange,
  bucket: 'day',
  streams: [
    { stream: 'store_plan', label: 'Store plans', group: 'subscriptions', cur: 80000, prev: 60000, delta: 0.3333 },
    { stream: 'messaging', label: 'Messaging', group: 'usage', cur: 30000, prev: 30000, delta: 0 },
    { stream: 'commission', label: 'Order commission', group: 'commission', cur: 15000, prev: 10000, delta: 0.5 },
  ],
  total: { cur: 125000, prev: 100000, delta: 0.25 },
  groups: {
    subscriptions: { cur: 80000, prev: 60000, delta: 0.3333 },
    usage: { cur: 30000, prev: 30000, delta: 0 },
    commission: { cur: 15000, prev: 10000, delta: 0.5 },
  },
  series: [
    { bucket: '2026-11-01', current: 60000, previous: 40000 },
    { bucket: '2026-11-02', current: 65000, previous: 60000 },
  ],
  mrr: 456000,
  wallet: {
    topups: { cur: 50000, prev: 40000, delta: 0.25 },
    topup_count: 7,
    spend: { cur: 20000, prev: 25000, delta: -0.2 },
    balance: 150000,
    series: [
      { bucket: '2026-11-01', topups: 20000, spend: 8000 },
      { bucket: '2026-11-02', topups: 30000, spend: 12000 },
    ],
  },
}

export const usage: HomeUsage = {
  range: period,
  previous_range: prevRange,
  bucket: 'day',
  messages: {
    total: { cur: 1250, prev: 1000, delta: 0.25 },
    sources: { stores: 1000, api: 200, flagship: 50 },
    channels: [
      { channel: 'whatsapp', stores: 1000, api: 200, flagship: 50, total: 1250, prev: 1000, delta: 0.25 },
      { channel: 'sms', stores: 0, api: 0, flagship: 0, total: 0, prev: 0, delta: null },
    ],
  },
  ai: {
    store_calls: { cur: 400, prev: 200, delta: 1 },
    store_count: 1,
    billed: { cur: 4321, prev: 4000, delta: 0.08 },
    platform_calls: { cur: 90, prev: 100, delta: -0.1 },
    platform_cost: { cur: 777, prev: 700, delta: 0.11 },
    platform_errors: 3,
    calls: { cur: 490, prev: 300, delta: 0.63 },
    by_capability: [{ capability: 'image_generation', calls: 60, cost: 555 }],
  },
  series: [
    { bucket: '2026-11-01', messages: 600, messages_prev: 500, ai: 200, ai_prev: 100 },
    { bucket: '2026-11-02', messages: 650, messages_prev: 500, ai: 290, ai_prev: 200 },
  ],
}

export const infra: HomeInfra = {
  regions: [
    { region: 'ap-south-1', stores: 10, live: 8, dedicated: 2 },
    { region: 'Not provisioned', stores: 2, live: 0, dedicated: 0 },
  ],
  stores: 12,
  dedicated: 2,
  pooled: 10,
  queue: { pending: 2, running: 1, stuck: 1, oldest_minutes: 45 },
}

export const attention: AttentionItem[] = [
  { key: 'a', severity: 'critical', title: 'Two workspaces halted', sub: 'payment failed', href: '/billing?tab=list' },
  { key: 'b', severity: 'warning', title: 'One SMS sender waiting' },
  { key: 'c', severity: 'info', title: 'A notice', href: '/approvals' },
]

export const activity: ActivityRow[] = [
  { kind: 'signup', at: '2026-11-07T06:30:00.000Z', tenant_id: 't1', name: 'Acme', amount: null, detail: 'acme.test' },
  { kind: 'signup', at: '2026-11-07T05:30:00.000Z', tenant_id: 't2', name: 'Bolt', amount: null, detail: null },
  { kind: 'live', at: '2026-11-06T06:30:00.000Z', tenant_id: 't3', name: 'Cove', amount: null, detail: null },
  { kind: 'payment', at: '2026-11-05T06:30:00.000Z', tenant_id: 't4', name: 'Dune', amount: 1999, detail: null },
  { kind: 'topup', at: '2026-11-04T06:30:00.000Z', tenant_id: 't5', name: 'Echo', amount: 500, detail: null },
]

export const top: HomeTopStores = {
  by_revenue: [{ id: 'r1', name: 'Alpha', plan: 'pro', cur: 9000, prev: 6000, delta: 0.5 }],
  by_usage: [{ id: 'u1', name: 'Beta', messages: 1500, ai: 20, total: 1520, prev: 1000, delta: 0.52 }],
}

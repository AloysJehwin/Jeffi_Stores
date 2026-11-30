import type { Income, Spend, StoreOption, StoreProfitRow } from '@controller/lib/overviews/profitability'
import type { ManualBillRow } from '@controller/lib/costs/manual'
import type { BillSource } from '@controller/lib/costs/sources'

export const period = { from: '2026-11-01', to: '2026-11-07' }
const prevRange = { from: '2026-10-25', to: '2026-10-31' }

export const STORE_A = '11111111-1111-4111-8111-111111111111'
export const STORE_B = '22222222-2222-4222-8222-222222222222'
export const STORE_C = '33333333-3333-4333-8333-333333333333'

export const income: Income = {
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
  topups: { cur: 50000, prev: 40000, delta: 0.25 },
  topup_count: 7,
  wallet_balance: 150000,
}

export const spend: Spend = {
  range: period,
  previous_range: prevRange,
  bucket: 'day',
  tenant_id: null,
  total: { cur: 42000, prev: 36400, delta: 0.1538 },
  credits: { total: { cur: 0, prev: 0, delta: null }, lines: [] },
  cash_out: { cur: 42000, prev: 36400, delta: 0.1538 },
  overhead: 0,
  groups: {
    ai: { cur: 12000, prev: 10000, delta: 0.2 },
    cloud: { cur: 20000, prev: 20000, delta: 0 },
    messaging: { cur: 8500, prev: 6400, delta: 0.3281 },
    domains: { cur: 1500, prev: 0, delta: null },
    fees: { cur: 1200, prev: 900, delta: 0.3333 },
    other: { cur: 0, prev: 0, delta: null },
  },
  basis: { billed: 1200, recorded: 14000, estimated: 28000 },
  lines: [
    { key: 'servers', label: 'Store servers (AWS)', group: 'cloud', basis: 'estimated', hint: 'server debits at the plan margin', cur: 20000, prev: 20000, delta: 0 },
    { key: 'ai:anthropic', label: 'Anthropic (Claude)', group: 'ai', basis: 'recorded', hint: '300 calls', cur: 12000, prev: 10000, delta: 0.2 },
    { key: 'messages:whatsapp', label: 'Store WhatsApp', group: 'messaging', basis: 'estimated', hint: '900 billed, less the 20% margin', cur: 8000, prev: 6000, delta: 0.3333 },
    { key: 'domains', label: 'Domain registrations', group: 'domains', basis: 'recorded', hint: '2 registered or renewed', cur: 1500, prev: 0, delta: null },
    { key: 'flagship_messages', label: 'Flagship messages', group: 'messaging', basis: 'recorded', hint: '50 sends', cur: 500, prev: 400, delta: 0.25 },
    { key: 'bill:fees:razorpay:Payment fees', label: 'Razorpay · Payment fees', group: 'fees', basis: 'billed', cur: 1200, prev: 900, delta: 0.3333 },
  ],
  ai: {
    providers: [
      { provider: 'anthropic', label: 'Anthropic (Claude)', self_hosted: false, calls: 300, cost: { cur: 12000, prev: 10000, delta: 0.2 }, billed: { cur: 11500, prev: 9800, delta: 0.1735 }, for_stores: 9000, for_platform: 3000 },
      { provider: 'ollama', label: 'Ollama (self-hosted)', self_hosted: true, calls: 1200, cost: { cur: 400, prev: 300, delta: 0.3333 }, billed: null, for_stores: 0, for_platform: 400 },
    ],
    paid: { cur: 12000, prev: 10000, delta: 0.2 },
    self_hosted: { cur: 400, prev: 300, delta: 0.3333 },
    for_stores: 9000,
    for_platform: 3000,
    features: [
      { feature: 'image_generation', label: 'Image generation', calls: 60, cost: 7000, providers: ['anthropic'] },
      { feature: 'chat', label: 'Chat', calls: 240, cost: 5000, providers: ['anthropic', 'google'] },
    ],
    series_keys: ['anthropic'],
    series: [
      { bucket: '2026-11-01', anthropic: 5000 },
      { bucket: '2026-11-02', anthropic: 7000 },
    ],
    store_dbs: { read: 3, shared: 1, failed: [{ slug: 'old-store', error: 'timeout' }] },
  },
  messaging_margin_pct: 20,
  series: [
    { bucket: '2026-11-01', out: 20000 },
    { bucket: '2026-11-02', out: 22000 },
  ],
  per_tenant: {
    [STORE_A]: { ai: 1000, servers: 2000, messaging: 500, domains: 0, fees: 0 },
    [STORE_B]: { ai: 3000, servers: 2000, messaging: 100, domains: 400, fees: 250 },
  },
}

export const storeRows: StoreProfitRow[] = [
  { id: STORE_A, name: 'Halo Audio', billed: 10000, ai: 1000, servers: 2000, messaging: 500, domains: 0, fees: 0, overhead: 0, cost: 3500, net: 6500, margin: 0.65 },
  { id: STORE_B, name: 'Glass Mint', billed: 1000, ai: 3000, servers: 2000, messaging: 100, domains: 400, fees: 250, overhead: 0, cost: 5750, net: -4750, margin: -4.75 },
]

export const storeOptions: StoreOption[] = [
  { id: STORE_A, name: 'Halo Audio', slug: 'halo-audio', status: 'active' },
  { id: STORE_B, name: 'Glass Mint', slug: 'glass-mint', status: 'suspended' },
  { id: STORE_C, name: 'Old Store', slug: 'old-store', status: 'active' },
]

export const billSources: BillSource[] = [
  {
    source: 'aws',
    label: 'AWS',
    covers: 'Cost Explorer: servers, databases, storage',
    configured: true,
    missing: [],
    notes: ['Reads Cost Explorer with the platform role.'],
    setup: [],
    sync: { source: 'aws', last_run_at: '2026-11-07T04:30:00.000Z', last_ok_at: '2026-11-07T04:30:00.000Z', last_error: null, rows: 42, range_from: '2026-11-01', range_to: '2026-11-06', amount_inr: 18500 },
  },
  {
    source: 'azure',
    label: 'Azure',
    covers: 'Cost Management: OpenAI, Speech, the cluster',
    configured: true,
    missing: [],
    notes: [],
    setup: [],
    sync: { source: 'azure', last_run_at: '2026-11-07T04:31:00.000Z', last_ok_at: null, last_error: 'Cost Management returned 429', rows: 0, range_from: null, range_to: null, amount_inr: 0 },
  },
  {
    source: 'twilio',
    label: 'Twilio',
    covers: 'Usage records: SMS, WhatsApp, voice',
    configured: false,
    missing: ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN'],
    notes: [],
    setup: ['Create a read-only API key in the Twilio console.', 'Set both values in the controller secret.'],
    sync: null,
  },
  {
    source: 'razorpay',
    label: 'Razorpay',
    covers: 'Payment fees and tax',
    configured: true,
    missing: [],
    notes: [],
    setup: [],
    sync: null,
  },
]

export const manualBills: ManualBillRow[] = [
  {
    id: 'bill-inr',
    provider: 'sarvam',
    service: 'Speech API',
    category: 'ai',
    tenant_id: null,
    from: '2026-11-01',
    to: '2026-11-07',
    amount: 2500,
    currency: 'INR',
    amount_inr: 2500,
    ref: 'INV-77',
    note: 'November invoice',
    created_by: 'admin@jeffistores.in',
    created_at: '2026-11-08T10:00:00.000Z',
  },
  {
    id: 'bill-usd',
    provider: 'google',
    service: 'Gemini API',
    category: 'ai',
    tenant_id: STORE_A,
    from: '2026-11-03',
    to: '2026-11-03',
    amount: 12.5,
    currency: 'USD',
    amount_inr: 1050,
    ref: '',
    note: null,
    created_by: null,
    created_at: '2026-11-08T11:00:00.000Z',
  },
]

/** The spend fixture with a credit applied: Rs 1,200 off, Rs 40,800 paid. */
export const spendWithCredits: Spend = {
  ...spend,
  credits: {
    total: { cur: -1200, prev: 0, delta: null },
    lines: [
      { key: 'credit:gcp:Startup credit', label: 'Google Cloud · Startup credit', provider: 'gcp', cur: -1000, prev: 0, delta: null },
      { key: 'credit:azure:Credit', label: 'Azure · Credit', provider: 'azure', cur: -200, prev: 0, delta: null },
    ],
  },
  cash_out: { cur: 40800, prev: 36400, delta: 0.1209 },
}

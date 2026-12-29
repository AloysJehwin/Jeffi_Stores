import fs from 'fs'
import { FLAGSHIP_TENANT_ID } from '@/lib/tenancy/tenant-context'
import { env, type CostCategory, type CostFetcher, type CostRow, type FetchRange } from './types'

// Azure bill via Cost Management Query (ActualCost, daily, by service and resource group). Signs in like the team-access
// connector: a client secret, or the controller pod's federated token (client-credentials token from Entra). Spend in the
// resource groups that hold Jeffi Stores' own infrastructure (COSTS_AZURE_FLAGSHIP_RESOURCE_GROUPS, default jeffi-prod-cin)
// is attributed to the flagship tenant; the rest is not attributed to a store.

const ARM = 'https://management.azure.com'
const SETTINGS = [
  ['COSTS_AZURE_TENANT_ID', 'TEAM_AZURE_TENANT_ID'],
  ['COSTS_AZURE_CLIENT_ID', 'TEAM_AZURE_CLIENT_ID'],
  ['COSTS_AZURE_SUBSCRIPTION_ID', 'TEAM_AZURE_SUBSCRIPTION_ID'],
]
const setting = (i: number) => env(SETTINGS[i][0]) || env(SETTINGS[i][1])
const tenantId = () => setting(0)
const clientId = () => setting(1)
const subscriptionId = () => setting(2)
const tokenFile = () => env('COSTS_AZURE_FEDERATED_TOKEN_FILE') || env('AZURE_FEDERATED_TOKEN_FILE')

// Azure allows a few cost queries a minute, shared by everything that reads the subscription: a 429 is common, and only
// time helps. The waits fit the job's 290 s together with the other sources.
const WAIT = { unasked: 30_000, extra: 1_000, budget: 210_000 }
/** Tests shorten the waits after a 429. */
export function _setWait(ms: Partial<typeof WAIT>) {
  Object.assign(WAIT, ms)
}

/** Lower-cased resource groups whose cost belongs to Jeffi Stores. */
export function flagshipResourceGroups(): string[] {
  return env('COSTS_AZURE_FLAGSHIP_RESOURCE_GROUPS', 'jeffi-prod-cin')
    .split(',')
    .map(g => g.trim().toLowerCase())
    .filter(Boolean)
}

/** Billing category for an Azure service name. */
export function azureCategory(service: string): CostCategory {
  return /OpenAI|Cognitive|Foundry|AI Services|Machine Learning|Speech/i.test(service) ? 'ai' : 'cloud'
}

interface QueryColumn {
  name?: string
  type?: string
}
export interface QueryProperties {
  columns?: QueryColumn[]
  rows?: unknown[][]
  nextLink?: string | null
}

/** Cost Management rows into cost rows, finding columns by name. Zero amounts are skipped. */
export function parseQueryRows(props: QueryProperties | undefined): CostRow[] {
  const cols = (props?.columns ?? []).map(c => (c.name ?? '').toLowerCase())
  const at = (...names: string[]) => cols.findIndex(c => names.includes(c))
  const cost = at('cost', 'pretaxcost', 'costusd')
  const date = at('usagedate')
  const svc = at('servicename')
  const cur = at('currency')
  const rg = at('resourcegroup', 'resourcegroupname')
  const flagshipGroups = rg >= 0 ? flagshipResourceGroups() : []
  if (cost < 0 || date < 0) return []
  const rows: CostRow[] = []
  for (const r of props?.rows ?? []) {
    const amount = Number(r[cost])
    const d = String(r[date] ?? '')
    if (!Number.isFinite(amount) || amount === 0 || !/^\d{8}$/.test(d)) continue
    const service = svc >= 0 && r[svc] ? String(r[svc]) : 'Unknown'
    rows.push({
      provider: 'azure',
      service,
      category: azureCategory(service),
      tenantId: rg >= 0 && flagshipGroups.includes(String(r[rg] ?? '').toLowerCase()) ? FLAGSHIP_TENANT_ID : null,
      day: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`,
      amount,
      currency: (cur >= 0 && r[cur] ? String(r[cur]) : 'USD').toUpperCase(),
    })
  }
  return rows
}

async function accessToken(): Promise<string> {
  const form = new URLSearchParams({ client_id: clientId(), scope: `${ARM}/.default`, grant_type: 'client_credentials' })
  const secret = env('COSTS_AZURE_CLIENT_SECRET')
  if (secret) form.set('client_secret', secret)
  else {
    const file = tokenFile()
    if (!file) throw new Error('No Azure credential: COSTS_AZURE_CLIENT_SECRET or a federated token file (the controller pod has one).')
    form.set('client_assertion_type', 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer')
    form.set('client_assertion', fs.readFileSync(file, 'utf8').trim())
  }
  const res = await fetch(`https://login.microsoftonline.com/${tenantId()}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  })
  const json: any = await res.json().catch(() => null)
  if (!res.ok || !json?.access_token) throw new Error(`Azure token request failed (${res.status}): ${json?.error_description || json?.error || res.statusText}`)
  return json.access_token
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

/** The longest wait any of Azure's limits asks for: Retry-After, or x-ms-ratelimit-microsoft.costmanagement-{qpu,entity,tenant,clienttype}-retry-after. */
function askedWait(res: Response): { limit: string; seconds: number } | null {
  const asked = [...res.headers].filter(([name]) => name.endsWith('retry-after')).map(([name, value]) => ({ limit: name.split('costmanagement-').pop()!, seconds: Number(value) }))
  return asked.filter(a => a.seconds > 0).sort((a, b) => b.seconds - a.seconds)[0] ?? null
}

async function post(url: string, token: string, body: unknown, deadline: number): Promise<QueryProperties | undefined> {
  // ClientType: a limit of our own instead of the one every unnamed caller shares.
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ClientType: 'cost-sync' }
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) })
    const asked = askedWait(res)
    const wait = (asked ? asked.seconds * 1000 : WAIT.unasked * attempt) + WAIT.extra
    if (res.status === 429 && Date.now() + wait < deadline) {
      await sleep(wait)
      continue
    }
    const text = await res.text()
    let json: any = null
    try {
      json = text ? JSON.parse(text) : null
    } catch {
      json = null
    }
    if (!res.ok) {
      const code = String(json?.error?.code || '')
      const tries = res.status === 429 ? ` (try ${attempt}${asked ? `; ${asked.limit} asks for ${asked.seconds} s` : ''})` : ''
      throw new Error(`Azure cost query failed (${res.status}${code ? ` ${code}` : ''}): ${json?.error?.message || text.slice(0, 200) || res.statusText}${tries}`)
    }
    return json?.properties
  }
}

export const azureFetcher: CostFetcher = {
  source: 'azure',
  label: 'Azure',
  covers: 'Every Azure service on the subscription, by day; the flagship resource group is Jeffi Stores’ own cost',
  status() {
    const missing = SETTINGS.filter((_, i) => !setting(i)).map(s => s[0])
    return {
      configured: missing.length === 0,
      missing,
      podOnly: missing.length === 0 && !env('COSTS_AZURE_CLIENT_SECRET') && !tokenFile(),
      notes: [env('COSTS_AZURE_CLIENT_SECRET') ? 'Signs in with a client secret.' : 'Signs in with the controller pod’s federated token (no secret), so it reads only from the pod.'],
      setup: [
        'Run `bash infra/deploy/azure/costs.sh --apply` (gives the app the Cost Management Reader role on the subscription).',
        'Put COSTS_AZURE_TENANT_ID, COSTS_AZURE_CLIENT_ID and COSTS_AZURE_SUBSCRIPTION_ID in the controller secrets (they fall back to the TEAM_AZURE_* settings).',
      ],
    }
  },

  async fetch(range: FetchRange) {
    if (SETTINGS.some((_, i) => !setting(i))) throw new Error('Azure costs are not configured: set COSTS_AZURE_TENANT_ID, COSTS_AZURE_CLIENT_ID and COSTS_AZURE_SUBSCRIPTION_ID.')
    const token = await accessToken()
    const body = {
      type: 'ActualCost',
      timeframe: 'Custom',
      timePeriod: { from: `${range.from}T00:00:00Z`, to: `${range.to}T23:59:59Z` },
      dataset: { granularity: 'Daily', aggregation: { totalCost: { name: 'Cost', function: 'Sum' } }, grouping: [{ type: 'Dimension', name: 'ServiceName' }, { type: 'Dimension', name: 'ResourceGroup' }] },
    }
    const rows: CostRow[] = []
    const deadline = Date.now() + WAIT.budget
    let url: string | null = `${ARM}/subscriptions/${subscriptionId()}/providers/Microsoft.CostManagement/query?api-version=2023-11-01`
    while (url) {
      const props = await post(url, token, body, deadline)
      rows.push(...parseQueryRows(props))
      url = props?.nextLink || null
    }
    return rows
  },
}

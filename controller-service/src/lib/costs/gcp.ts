import fs from 'fs'
import { env, missingEnv, type CostCategory, type CostFetcher, type CostRow, type FetchRange } from './types'

// Google Cloud bill via the Cloud Billing export to BigQuery (standard usage cost), by service and day. No keys: the
// controller pod's projected token is exchanged at STS (workload identity federation), then impersonates a service account
// that may only run BigQuery jobs and read the export dataset (infra/deploy/gcp/costs.sh).

const SETTINGS = ['COSTS_GCP_BILLING_TABLE', 'COSTS_GCP_WIF_AUDIENCE', 'COSTS_GCP_SERVICE_ACCOUNT']
const tokenFile = () => env('COSTS_GCP_TOKEN_FILE') || env('AWS_WEB_IDENTITY_TOKEN_FILE')
const TABLE_RE = /^[a-z0-9-]+\.[A-Za-z0-9_]+\.[A-Za-z0-9_]+$/
const BQ = 'https://bigquery.googleapis.com/bigquery/v2'
const POLL_MS = 2000
const POLL_MAX_MS = 60_000

let pollDelayMs = POLL_MS
/** Tests shorten the wait between polls. */
export function _setPollDelay(ms: number) {
  pollDelayMs = ms
}

/** `project.dataset.table` is safe to put in backticks. */
export const validTable = (t: string) => TABLE_RE.test(t)

/** Billing category for a Google Cloud service name. */
export function gcpCategory(service: string): CostCategory {
  return /Gemini|Generative Language|Vertex|AI Platform|Gemini API/i.test(service) ? 'ai' : 'cloud'
}

export interface BqResult {
  schema?: { fields?: { name?: string }[] }
  rows?: { f?: { v?: unknown }[] }[]
}

/** BigQuery result rows (`{ f: [{ v }] }`, schema order) into cost rows: a cost row per day and service, plus a credits row (negative) when there are credits. Zero amounts are skipped. */
export function parseBqRows(rows: BqResult['rows'], fields?: BqResult['schema']): CostRow[] {
  const names = (fields?.fields ?? []).map(f => f.name ?? '')
  const at = (n: string, fallback: number) => (names.length && names.indexOf(n) >= 0 ? names.indexOf(n) : fallback)
  const [iDay, iSvc, iCur, iCost, iCred] = [at('day', 0), at('service', 1), at('currency', 2), at('cost', 3), at('credits', 4)]
  const out: CostRow[] = []
  for (const r of rows ?? []) {
    const v = (r.f ?? []).map(c => c?.v)
    const day = String(v[iDay] ?? '')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue
    const service = v[iSvc] ? String(v[iSvc]) : 'Unknown'
    const currency = (v[iCur] ? String(v[iCur]) : 'USD').toUpperCase()
    const cost = Number(v[iCost])
    const credits = Number(v[iCred])
    if (Number.isFinite(cost) && cost !== 0) out.push({ provider: 'google', service, category: gcpCategory(service), tenantId: null, day, amount: cost, currency })
    if (Number.isFinite(credits) && credits !== 0) out.push({ provider: 'google', service: `${service} credits`, category: 'credits', tenantId: null, day, amount: credits, currency })
  }
  return out
}

async function call(label: string, url: string, init: RequestInit): Promise<any> {
  const res = await fetch(url, init)
  const text = await res.text()
  let json: any = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = null
  }
  if (!res.ok) throw new Error(`${label} failed (${res.status}): ${json?.error?.message || json?.error_description || json?.error || text.slice(0, 200) || res.statusText}`)
  return json
}

const postJson = (label: string, url: string, body: unknown, bearer?: string) =>
  call(label, url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) }, body: JSON.stringify(body) })

/** Pod token -> federated STS token -> short-lived access token of the cost-reader service account (BigQuery scope). */
async function accessToken(): Promise<string> {
  const file = tokenFile()
  if (!file) throw new Error('No pod token to sign in to Google Cloud with: Google Cloud costs are read from the controller pod.')
  const form = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
    audience: env('COSTS_GCP_WIF_AUDIENCE'),
    scope: 'https://www.googleapis.com/auth/cloud-platform',
    requested_token_type: 'urn:ietf:params:oauth:token-type:access_token',
    subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
    subject_token: fs.readFileSync(file, 'utf8').trim(),
  })
  const sts = await call('Google STS token exchange', 'https://sts.googleapis.com/v1/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString() })
  if (!sts?.access_token) throw new Error('Google STS token exchange returned no access token.')
  const sa = encodeURIComponent(env('COSTS_GCP_SERVICE_ACCOUNT'))
  const imp = await postJson('Google service account token', `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${sa}:generateAccessToken`, { scope: ['https://www.googleapis.com/auth/bigquery'], lifetime: '600s' }, sts.access_token)
  if (!imp?.accessToken) throw new Error('Google service account token request returned no access token.')
  return imp.accessToken
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

const sql = (table: string) =>
  `SELECT FORMAT_DATE('%F', DATE(usage_start_time)) AS day, service.description AS service, currency, SUM(cost) AS cost, ` +
  `SUM(IFNULL((SELECT SUM(c.amount) FROM UNNEST(credits) AS c), 0)) AS credits ` +
  `FROM \`${table}\` WHERE DATE(usage_start_time) BETWEEN @from AND @to GROUP BY day, service, currency`

export const gcpFetcher: CostFetcher = {
  source: 'gcp' as const,
  label: 'Google Cloud',
  covers: 'Gemini API, Vertex AI and the rest of the billing account, by service and day, from the Cloud Billing export to BigQuery',
  status() {
    const missing = missingEnv(...SETTINGS)
    const table = env('COSTS_GCP_BILLING_TABLE')
    return {
      configured: missing.length === 0,
      missing,
      podOnly: missing.length === 0 && !tokenFile(),
      notes: [
        'Signs in with the controller pod’s token through workload identity federation (no keys), so it reads only from the pod.',
        ...(table && !validTable(table) ? ['COSTS_GCP_BILLING_TABLE must look like project.dataset.table.'] : []),
      ],
      setup: [
        'In the Google Cloud console, turn on Billing > Billing export > BigQuery export (standard usage cost) for the billing account that pays for Gemini.',
        'Run `bash infra/deploy/gcp/costs.sh --apply` (workload identity pool, read-only service account).',
        'Store the printed settings with `infra/scripts/team-access-secret.sh COSTS_GCP_...=...` (COSTS_GCP_BILLING_TABLE, COSTS_GCP_WIF_AUDIENCE, COSTS_GCP_SERVICE_ACCOUNT).',
      ],
    }
  },

  async fetch(range: FetchRange) {
    const missing = missingEnv(...SETTINGS)
    if (missing.length) throw new Error(`Google Cloud costs are not configured: set ${missing.join(', ')}.`)
    const table = env('COSTS_GCP_BILLING_TABLE')
    if (!validTable(table)) throw new Error('COSTS_GCP_BILLING_TABLE must look like project.dataset.table.')
    const project = env('COSTS_GCP_JOB_PROJECT') || table.split('.')[0]
    const token = await accessToken()
    const param = (name: string, value: string) => ({ name, parameterType: { type: 'DATE' }, parameterValue: { value } })
    let res: any = await postJson(
      'BigQuery cost query',
      `${BQ}/projects/${encodeURIComponent(project)}/queries`,
      { useLegacySql: false, parameterMode: 'NAMED', queryParameters: [param('from', range.from), param('to', range.to)], timeoutMs: 30000, maxResults: 10000, query: sql(table) },
      token
    )
    const jobId: string | undefined = res?.jobReference?.jobId
    const location: string | undefined = res?.jobReference?.location
    const rows: CostRow[] = []
    const deadline = Date.now() + POLL_MAX_MS
    for (;;) {
      if (res?.jobComplete !== false) {
        rows.push(...parseBqRows(res?.rows, res?.schema))
        if (!res?.pageToken) return rows
      }
      if (!jobId) throw new Error('BigQuery cost query did not finish and returned no job id.')
      if (Date.now() > deadline) throw new Error('BigQuery cost query did not finish within 60 seconds.')
      if (res?.jobComplete === false) await sleep(pollDelayMs)
      const qs = new URLSearchParams({ maxResults: '10000' })
      if (location) qs.set('location', location)
      if (res?.jobComplete !== false && res?.pageToken) qs.set('pageToken', res.pageToken)
      res = await call('BigQuery cost query', `${BQ}/projects/${encodeURIComponent(project)}/queries/${encodeURIComponent(jobId)}?${qs}`, { headers: { Authorization: `Bearer ${token}` } })
    }
  },
}

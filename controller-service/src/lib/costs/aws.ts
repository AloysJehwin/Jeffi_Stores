import { CostExplorerClient, GetCostAndUsageCommand, type ResultByTime } from '@aws-sdk/client-cost-explorer'
import { fromTokenFile } from '@aws-sdk/credential-providers'
import { env, missingEnv, nextDay, type CostCategory, type CostFetcher, type CostRow, type FetchContext, type FetchRange } from './types'
import { awsDailyCallLimit, reserveCall } from './budget'

// AWS bill via Cost Explorer: daily UnblendedCost by service and by the tenant cost allocation tag. Signs in like the
// team-access connector: a role assumed with the controller pod's web identity token, or static keys.

/** The cost allocation tag on tenant resources (provisioning writes it; infra/deploy/aws/costs/apply.sh activates it). */
export const TENANT_TAG = env('COSTS_AWS_TENANT_TAG', 'jeffi-tenant')

const KEYS = ['COSTS_AWS_ACCESS_KEY_ID', 'COSTS_AWS_SECRET_ACCESS_KEY']
const role = () => env('COSTS_AWS_ROLE_ARN')
const tokenFile = () => env('COSTS_AWS_WEB_IDENTITY_TOKEN_FILE') || env('AWS_WEB_IDENTITY_TOKEN_FILE')
const tenantTag = () => env('COSTS_AWS_TENANT_TAG', 'jeffi-tenant')

/** Settings still missing; the credential is the role or both static keys. */
function awsMissing(): string[] {
  return !role() && missingEnv(...KEYS).length ? ['COSTS_AWS_ROLE_ARN'] : []
}

/** Billing category for an AWS service name. */
export function awsCategory(service: string): CostCategory {
  if (/Bedrock|SageMaker|Rekognition|Textract|Transcribe|Polly|Comprehend|Translate/i.test(service)) return 'ai'
  if (/End User Messaging|Pinpoint|Simple Notification|Simple Email|\bSES\b|Connect/i.test(service)) return 'messaging'
  if (/Registrar/i.test(service)) return 'domains'
  if (/^Tax$/i.test(service)) return 'other'
  return 'cloud'
}

/** The tag value in a group key (`<tag>$<value>`); '' when the resource carries no tag. */
export function tagValue(keys: string[] | undefined, tag: string): string {
  const k = (keys ?? []).find(x => x.startsWith(`${tag}$`))
  return k ? k.slice(tag.length + 1) : ''
}

/** Every distinct non-empty tenant tag value in the results. */
export function tenantTagValues(results: ResultByTime[], tag: string): string[] {
  const out = new Set<string>()
  for (const r of results) for (const g of r.Groups ?? []) {
    const v = tagValue(g.Keys, tag)
    if (v) out.add(v)
  }
  return [...out]
}

/** Cost Explorer results into rows; `tenantFor` maps a tag value to a store id (null when unknown). Zero amounts are skipped. */
export function parseCostResults(results: ResultByTime[], tag: string, tenantFor: (value: string) => string | null = () => null): CostRow[] {
  const rows: CostRow[] = []
  for (const r of results) {
    const day = r.TimePeriod?.Start
    if (!day) continue
    for (const g of r.Groups ?? []) {
      const m = g.Metrics?.UnblendedCost
      const amount = Number(m?.Amount)
      if (!Number.isFinite(amount) || amount === 0) continue
      const service = g.Keys?.[0] || 'Unknown'
      const value = tagValue(g.Keys, tag)
      rows.push({
        provider: 'aws',
        service,
        category: awsCategory(service),
        tenantId: value ? tenantFor(value) : null,
        day: day.slice(0, 10),
        amount,
        currency: (m?.Unit || 'USD').toUpperCase(),
      })
    }
  }
  return rows
}

function client(): CostExplorerClient {
  if (awsMissing().length) throw new Error('AWS costs are not configured: set COSTS_AWS_ROLE_ARN (or COSTS_AWS_ACCESS_KEY_ID and COSTS_AWS_SECRET_ACCESS_KEY).')
  if (role()) {
    if (!tokenFile()) throw new Error('No web identity token to assume COSTS_AWS_ROLE_ARN with: AWS costs are read from the controller pod.')
    return new CostExplorerClient({ region: 'us-east-1', credentials: fromTokenFile({ roleArn: role(), webIdentityTokenFile: tokenFile(), roleSessionName: 'jeffi-costs' }) })
  }
  return new CostExplorerClient({ region: 'us-east-1', credentials: { accessKeyId: env('COSTS_AWS_ACCESS_KEY_ID'), secretAccessKey: env('COSTS_AWS_SECRET_ACCESS_KEY') } })
}

/** Tag values (a tenant uuid or a store slug) to store ids. */
async function tenantMap(values: string[], ctx: FetchContext): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  if (!values.length) return map
  const { rows } = await ctx.pool.query<{ id: string; slug: string }>('SELECT id::text AS id, slug FROM tenants WHERE id::text = ANY($1) OR slug = ANY($1)', [values])
  for (const r of rows) {
    map.set(r.id, r.id)
    if (r.slug) map.set(r.slug, r.id)
  }
  return map
}

export const awsFetcher: CostFetcher = {
  source: 'aws',
  label: 'AWS',
  covers: 'Every AWS service on the account, by day; by store where a resource carries the tenant tag',
  status() {
    const missing = awsMissing()
    return {
      configured: missing.length === 0,
      missing,
      podOnly: missing.length === 0 && !!role() && !tokenFile(),
      notes: [
        role()
          ? 'Assumes COSTS_AWS_ROLE_ARN with the controller pod’s web identity token (no access keys), so it reads only from the pod.'
          : 'Uses static access keys; COSTS_AWS_ROLE_ARN (no keys) is preferred.',
        `Cost Explorer charges $0.01 per API request: a sync makes one or two, and the controller stops at ${awsDailyCallLimit()} a day (UTC).`,
      ],
      setup: [
        'Run `bash infra/deploy/aws/costs/apply.sh --apply` (creates the read-only role jeffi-cost-reader).',
        'Store the role ARN it prints: `infra/scripts/team-access-secret.sh COSTS_AWS_ROLE_ARN=<arn>`, then restart the controller.',
        `Activate the cost allocation tag ${tenantTag()} (apply.sh tries; AWS lists a tag only after a resource carries it).`,
      ],
    }
  },

  async fetch(range: FetchRange, ctx: FetchContext) {
    const ce = client()
    const tag = tenantTag()
    const results: ResultByTime[] = []
    let token: string | undefined
    const limit = awsDailyCallLimit()
    do {
      // Each request, every page included, takes one of the day's calls first; past the cap the sync stops and the
      // last good bill rows stay.
      await reserveCall(ctx.pool, 'aws', limit)
      const res = await ce.send(
        new GetCostAndUsageCommand({
          TimePeriod: { Start: range.from, End: nextDay(range.to) },
          Granularity: 'DAILY',
          Metrics: ['UnblendedCost'],
          GroupBy: [
            { Type: 'DIMENSION', Key: 'SERVICE' },
            { Type: 'TAG', Key: tag },
          ],
          NextPageToken: token,
        })
      )
      results.push(...(res.ResultsByTime ?? []))
      token = res.NextPageToken
    } while (token)
    const tenants = await tenantMap(tenantTagValues(results, tag), ctx)
    return parseCostResults(results, tag, v => tenants.get(v) ?? null)
  },
}

import Anthropic from '@anthropic-ai/sdk'
import { chunkRange, env, missingEnv, nextDay, type CostFetcher, type CostRow, type FetchContext } from './types'

const FLOOR = '2026-01-01'

/** The platform's workspaces: COSTS_ANTHROPIC_WORKSPACE_IDS, else the provisioned identities; none = whole org. */
async function workspaceIds(ctx: FetchContext): Promise<string[]> {
  const fromEnv = env('COSTS_ANTHROPIC_WORKSPACE_IDS').split(',').map(s => s.trim()).filter(Boolean)
  if (fromEnv.length) return fromEnv
  try {
    const { rows } = await ctx.pool.query(`SELECT DISTINCT workspace_id FROM ai_provider_identities WHERE provider = 'anthropic' AND workspace_id IS NOT NULL`)
    return rows.map(r => String(r.workspace_id)).filter(Boolean)
  } catch {
    return []
  }
}

export const anthropicFetcher: CostFetcher = {
  source: 'anthropic',
  label: 'Anthropic',
  covers: 'Claude API spend by model and day, from the Usage and Cost Analytics API',
  status() {
    const missing = missingEnv('COSTS_ANTHROPIC_ADMIN_KEY')
    return {
      configured: missing.length === 0,
      missing,
      notes: ['Reads cost after discounts and before credits.', 'Data lands within ~4 h (up to 24 h); days can be revised until ~7 days after month end.'],
      setup: [
        'Not used for now: an individual Console organization has no Admin API keys, so Anthropic spend is the gateway’s per-call cost. To add the Console’s monthly total, use Record a bill.',
        'To connect it later: convert to a team organization, create an Admin API key at platform.claude.com/settings/admin-keys, store it with `scripts/team-access-secret.sh COSTS_ANTHROPIC_ADMIN_KEY`, then restart the controller.',
      ],
    }
  },
  async fetch(range, ctx) {
    const apiKey = env('COSTS_ANTHROPIC_ADMIN_KEY')
    if (!apiKey) throw new Error('COSTS_ANTHROPIC_ADMIN_KEY is not set')
    const yearAgo = new Date(Date.now() - 364 * 86_400_000).toISOString().slice(0, 10)
    const floor = yearAgo > FLOOR ? yearAgo : FLOOR
    const from = range.from < floor ? floor : range.from
    if (from > range.to) return []
    const client = new Anthropic({ apiKey })
    const ids = await workspaceIds(ctx)
    const out: CostRow[] = []
    for (const chunk of chunkRange({ from, to: range.to }, 31)) {
      const page = client.beta.organization.analytics.cost.list({
        starting_at: `${chunk.from}T00:00:00Z`,
        ending_at: `${nextDay(chunk.to)}T00:00:00Z`,
        time_bucket_width: '1d',
        group_by: ['model', 'workspace_id'],
        ...(ids.length ? { workspace_ids: ids } : {}),
        limit: 1000,
      })
      for await (const row of page) {
        const cents = Number(row.cost.amount)
        if (!Number.isFinite(cents) || cents === 0) continue
        out.push({
          provider: 'anthropic',
          service: row.group.model ?? 'other',
          category: 'ai',
          day: row.starting_at.slice(0, 10),
          amount: cents / 100,
          currency: row.cost.currency,
          ref: row.group.workspace_id ?? '',
        })
      }
    }
    return out
  },
}

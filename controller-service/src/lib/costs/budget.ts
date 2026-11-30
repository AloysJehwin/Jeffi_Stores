import type { Pool } from 'pg'
import { env, type CostSource } from './types'

// A daily cap on a bill source's billed API calls (platform_cost_api_calls). Cost Explorer charges $0.01 per request,
// so AWS gets at most AWS_DAILY_CALL_CAP a UTC day: a call is reserved, atomically, before it is sent, and refused once
// the day's calls are used up, by the cron and Sync now alike. COSTS_AWS_DAILY_CALL_LIMIT can lower the cap, never raise it.

export const AWS_DAILY_CALL_CAP = 10

export function awsDailyCallLimit(): number {
  const n = Number(env('COSTS_AWS_DAILY_CALL_LIMIT', String(AWS_DAILY_CALL_CAP)))
  return Number.isInteger(n) && n >= 0 ? Math.min(n, AWS_DAILY_CALL_CAP) : AWS_DAILY_CALL_CAP
}

export class CallBudgetExceeded extends Error {
  constructor(public source: CostSource, public limit: number) {
    super(`The daily limit of ${limit} Cost Explorer calls is used up; the next sync can run after midnight UTC`)
    this.name = 'CallBudgetExceeded'
  }
}

const utcDay = (now: Date) => now.toISOString().slice(0, 10)

/** Reserves one call for today; throws CallBudgetExceeded when `limit` are already used. Returns today's count. */
export async function reserveCall(pool: Pick<Pool, 'query'>, source: CostSource, limit: number, now = new Date()): Promise<number> {
  if (limit <= 0) throw new CallBudgetExceeded(source, limit)
  const r = await pool.query(
    `INSERT INTO platform_cost_api_calls (source, day, calls) VALUES ($1, $2::date, 1)
     ON CONFLICT (source, day) DO UPDATE SET calls = platform_cost_api_calls.calls + 1
     WHERE platform_cost_api_calls.calls < $3
     RETURNING calls`,
    [source, utcDay(now), limit]
  )
  if (!r.rows[0]) throw new CallBudgetExceeded(source, limit)
  return Number(r.rows[0].calls)
}

/** Calls a source has made today (UTC). */
export async function callsToday(pool: Pick<Pool, 'query'>, source: CostSource, now = new Date()): Promise<number> {
  const r = await pool.query(`SELECT calls FROM platform_cost_api_calls WHERE source = $1 AND day = $2::date`, [source, utcDay(now)])
  return Number(r.rows[0]?.calls ?? 0)
}

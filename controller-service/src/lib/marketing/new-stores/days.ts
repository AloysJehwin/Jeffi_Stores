import 'server-only'
import { TIME_ZONE, zonedHour } from '@jeffi/i18n'
import { addDays, istToday, type Period } from '@/lib/overview/period'
import { controlPlanePool } from '@/lib/tenant-registry'
import { addNumbers, DAYS_PAGE_SIZE, emptyNumbers, WAYS, type CostGap, type KeptDays, type Numbers } from './model'
import { addOutcomes, countDays } from './numbers'
import type { NewStoreSettings } from './settings'
import type { StoreFact } from './stores'

// One row a day (new_store_days). It is written at 20:00 India time, filled up with the rest of the evening after
// midnight, and stays for good once prices, replies and corrections have had two days to arrive.

export const KEEP_HOUR = 20
export const FINAL_AFTER_DAYS = 2
/** How long a day waits for the ad platforms when they don't answer. */
export const ADS_WAIT_DAYS = 7
/** How far back a run looks for days to fill in or close. */
const RUN_DAYS = 45
const NO_ANSWER: CostGap[] = ['google_ads', 'meta_ads']

interface Row {
  day: string
  numbers: Numbers
  closed: boolean
  kept_at: Date
}

const DAYS = `
  SELECT to_char(d.day, 'YYYY-MM-DD') AS day, d.numbers, d.closed_at IS NOT NULL AS closed, d.kept_at
    FROM new_store_days d WHERE d.day BETWEEN $1::date AND $2::date ORDER BY d.day`

const between = async (from: string, to: string): Promise<Row[]> => (await controlPlanePool().query(DAYS, [from, to])).rows

/** These days' numbers: the closed days as they were kept, everything after the first open one counted now. */
export async function numbersFor(p: Period, stores: StoreFact[]): Promise<Numbers> {
  const kept = emptyNumbers()
  let open = p.from
  for (const d of (await between(p.from, p.to)).filter(r => r.closed)) {
    if (d.day !== open) break
    addNumbers(kept, d.numbers)
    open = addDays(open, 1)
  }
  if (open === p.from) return countDays(p, stores)
  if (open <= p.to) addNumbers(kept, await countDays({ from: open, to: p.to }, stores))
  for (const w of WAYS) Object.assign(kept[w], { signups: 0, live: 0, paid: 0 })
  await addOutcomes(kept, p, stores)
  return kept
}

async function write(day: string, stores: StoreFact[], today: string, now: Date): Promise<void> {
  const numbers = await countDays({ from: day, to: day }, stores)
  const waits = numbers.ads.cost.gaps.some(g => NO_ANSWER.includes(g)) ? ADS_WAIT_DAYS : FINAL_AFTER_DAYS
  await controlPlanePool().query(
    `INSERT INTO new_store_days (day, numbers, kept_at, closed_at) VALUES ($1::date, $2::jsonb, $4::timestamptz, CASE WHEN $3::boolean THEN $4::timestamptz END)
     ON CONFLICT (day) DO UPDATE SET numbers = EXCLUDED.numbers, kept_at = EXCLUDED.kept_at, closed_at = EXCLUDED.closed_at WHERE new_store_days.closed_at IS NULL`,
    [day, JSON.stringify(numbers), day <= addDays(today, -waits), now]
  )
}

/** Writes what is due now, oldest first; returns the days it wrote. */
export async function keepDays(stores: StoreFact[], settings: Pick<NewStoreSettings, 'goal'>, now = new Date()): Promise<string[]> {
  const today = istToday(now)
  const finalUpTo = addDays(today, -FINAL_AFTER_DAYS)
  const first = addDays(today, -RUN_DAYS)
  const rows = new Map((await between(first, today)).map(r => [r.day, r]))
  // From here on no day may be missing.
  const since = settings.goal?.from ?? [...rows.keys()][0]
  // Written before its last minute: the rest of the evening is missing.
  const unfinished = (r: Row) => istToday(new Date(r.kept_at)) <= r.day
  const written: string[] = []
  for (let day = first; day <= today; day = addDays(day, 1)) {
    const row = rows.get(day)
    if (row?.closed) continue
    const due = day === today
      ? !row && zonedHour(TIME_ZONE, now) >= KEEP_HOUR
      : row ? day <= finalUpTo || unfinished(row) : !!since && day >= since
    if (!due) continue
    await write(day, stores, today, now)
    written.push(day)
  }
  return written
}

/** The kept evenings, newest first. */
export async function keptDays(page: number): Promise<KeptDays> {
  const db = controlPlanePool()
  const [rows, all] = await Promise.all([
    db.query(`SELECT to_char(day, 'YYYY-MM-DD') AS day, numbers, closed_at IS NOT NULL AS closed FROM new_store_days ORDER BY new_store_days.day DESC LIMIT $1 OFFSET $2`, [DAYS_PAGE_SIZE, (page - 1) * DAYS_PAGE_SIZE]),
    db.query(`SELECT count(*)::int AS n FROM new_store_days`),
  ])
  return {
    rows: rows.rows.map(r => ({ day: r.day, closed: r.closed, numbers: addNumbers(emptyNumbers(), r.numbers) })),
    total: all.rows[0].n,
  }
}

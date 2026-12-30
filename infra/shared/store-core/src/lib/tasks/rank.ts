import { one, type Db } from './sql'

// Issue order on boards and the backlog: ascending rank, a midpoint between neighbours. When two neighbours get closer
// than MIN_GAP the project's ranks are spread out again in RANK_STEP steps.

export const RANK_STEP = 1024
export const MIN_GAP = 1e-6

/** The rank between two neighbours; either may be missing (an end of the list). */
export function rankBetween(lo: number | null, hi: number | null): number {
  if (lo == null && hi == null) return RANK_STEP
  if (lo == null) return (hi as number) - RANK_STEP
  if (hi == null) return lo + RANK_STEP
  return (lo + hi) / 2
}

export const needsRebalance = (lo: number | null, hi: number | null): boolean => lo != null && hi != null && Math.abs(hi - lo) < MIN_GAP

/** Spreads a project's ranks to RANK_STEP apart, keeping their order. */
export async function rebalanceProject(db: Db, projectId: string): Promise<void> {
  await db.query(
    `UPDATE tasks t SET rank = r.n * ${RANK_STEP}
       FROM (SELECT id, row_number() OVER (ORDER BY rank, number) AS n FROM tasks WHERE project_id = $1) r
      WHERE t.id = r.id AND t.project_id = $1`,
    [projectId]
  )
}

/**
 * The rank that puts `movingId` between `beforeId` (the issue that ends up directly above it) and `afterId` (directly
 * below). With only one neighbour the other is the project's next issue on that side, so the move is exact in any
 * subset (a column, a sprint). Null when neither neighbour is given or found.
 */
export async function placeRank(db: Db, projectId: string, movingId: string, beforeId?: string | null, afterId?: string | null, retried = false): Promise<number | null> {
  const rankOf = async (id?: string | null) =>
    id && id !== movingId ? ((await one<{ rank: number }>(db, `SELECT rank FROM tasks WHERE id = $1 AND project_id = $2`, [id, projectId]))?.rank ?? null) : null
  const [a, b] = await Promise.all([rankOf(beforeId), rankOf(afterId)])
  let lo: number | null
  let hi: number | null
  if (a != null && b != null) {
    lo = Math.min(a, b)
    hi = Math.max(a, b)
  } else if (a != null) {
    lo = a
    hi = (await one<{ r: number | null }>(db, `SELECT min(rank) AS r FROM tasks WHERE project_id = $1 AND rank > $2 AND id <> $3`, [projectId, a, movingId]))?.r ?? null
  } else if (b != null) {
    hi = b
    lo = (await one<{ r: number | null }>(db, `SELECT max(rank) AS r FROM tasks WHERE project_id = $1 AND rank < $2 AND id <> $3`, [projectId, b, movingId]))?.r ?? null
  } else return null
  if (needsRebalance(lo, hi) && !retried) {
    await rebalanceProject(db, projectId)
    return placeRank(db, projectId, movingId, beforeId, afterId, true)
  }
  return rankBetween(lo, hi)
}

/** base * 2^(attempt-1), capped, with +-20% jitter so replicas don't retry in step. */
export function backoffMs(attempt: number, baseMs: number, capMs: number, random: () => number = Math.random): number {
  const raw = Math.min(capMs, baseMs * 2 ** Math.max(0, attempt - 1))
  return Math.round(raw * (0.8 + random() * 0.4))
}

import { query, queryMany, queryOne } from '@/lib/shared/db'
import { isEnquirySource, type EnquirySource } from './sources'

// How far each source has been read, and how its last call went. A row is there while the source is connected.

export interface SourceState {
  source: EnquirySource
  connectedAt: Date
  /** Everything up to here has come in whole. */
  fetchedUntil: Date | null
  /** Older ones still to read, newest first, not before `backAfter`. */
  backFrom: Date | null
  backTo: Date | null
  backAfter: Date | null
  lastCallAt: Date | null
  pauseUntil: Date | null
  lastOkAt: Date | null
  lastPushAt: Date | null
  lastError: string | null
  lastErrorText: string | null
  lastErrorAt: Date | null
  memo: Record<string, unknown>
}

const COLUMNS = `source, connected_at, fetched_until, back_from, back_to, back_after, last_call_at, pause_until, last_ok_at, last_push_at,
  last_error, last_error_text, last_error_at, memo`

const date = (v: unknown) => (v ? new Date(v as string) : null)
const toState = (r: Record<string, any>): SourceState => ({
  source: r.source,
  connectedAt: new Date(r.connected_at),
  fetchedUntil: date(r.fetched_until),
  backFrom: date(r.back_from),
  backTo: date(r.back_to),
  backAfter: date(r.back_after),
  lastCallAt: date(r.last_call_at),
  pauseUntil: date(r.pause_until),
  lastOkAt: date(r.last_ok_at),
  lastPushAt: date(r.last_push_at),
  lastError: r.last_error,
  lastErrorText: r.last_error_text,
  lastErrorAt: date(r.last_error_at),
  memo: r.memo ?? {},
})

export async function sourceStates(): Promise<Map<EnquirySource, SourceState>> {
  const rows = await queryMany(`SELECT ${COLUMNS} FROM channel_enquiry_sources`)
  return new Map(rows.filter(r => isEnquirySource(r.source)).map(r => [r.source, toState(r)]))
}

export async function sourceState(source: EnquirySource): Promise<SourceState | null> {
  const r = await queryOne(`SELECT ${COLUMNS} FROM channel_enquiry_sources WHERE source = $1`, [source])
  return r && toState(r)
}

/** Starts (or, with a new key, goes on) reading a source from where it stood. What was not read yet is asked for once more
 *  after `backAfter`: IndiaMART shows enquiries from before a new key was made only a day later. The connection counts from
 *  the first time anything can come in. */
export async function startSource(source: EnquirySource, back?: { from: Date; after: Date | null }): Promise<void> {
  await query(
    `INSERT INTO channel_enquiry_sources (source, back_from, back_to, back_after) VALUES ($1, $2::timestamptz, CASE WHEN $2::timestamptz IS NULL THEN NULL ELSE now() END, $3::timestamptz)
     ON CONFLICT (source) DO UPDATE SET back_from = LEAST(channel_enquiry_sources.back_from, COALESCE(channel_enquiry_sources.fetched_until, EXCLUDED.back_from)),
       back_to = EXCLUDED.back_to, back_after = EXCLUDED.back_after, last_call_at = NULL, pause_until = NULL, last_error = NULL, last_error_text = NULL,
       last_error_at = NULL, memo = '{}'::jsonb, updated_at = now(),
       connected_at = CASE WHEN channel_enquiry_sources.last_push_at IS NULL AND channel_enquiry_sources.last_ok_at IS NULL THEN now() ELSE channel_enquiry_sources.connected_at END`,
    [source, back?.from ?? null, back?.after ?? null]
  )
}

export async function stopSource(source: EnquirySource): Promise<void> {
  await query(`DELETE FROM channel_enquiry_sources WHERE source = $1`, [source])
}

export async function pushed(source: EnquirySource): Promise<void> {
  await query(`UPDATE channel_enquiry_sources SET last_push_at = now(), updated_at = now() WHERE source = $1`, [source])
}

/** Takes the turn to call a source: at most once in `gapMs`, and not while it asked for a pause. Null: not yet. Somebody
 *  who asks by hand need not wait out the hour after a refused key. */
export async function claimCall(source: EnquirySource, gapMs: number, byHand = false): Promise<SourceState | null> {
  const r = await queryOne(
    `UPDATE channel_enquiry_sources SET last_call_at = now(), updated_at = now()
      WHERE source = $1 AND (pause_until IS NULL OR pause_until <= now() OR ($3::boolean AND last_error = 'key')) AND (last_call_at IS NULL OR last_call_at <= now() - $2::int * interval '1 millisecond')
      RETURNING ${COLUMNS}`,
    [source, gapMs, byHand]
  )
  return r && toState(r)
}

export interface Progress {
  fetchedUntil?: Date
  backFrom?: Date | null
  backTo?: Date | null
  backAfter?: Date | null
  memo?: Record<string, unknown>
}

/** What came in whole. The error of an earlier call is over. */
export async function saveProgress(source: EnquirySource, p: Progress): Promise<void> {
  await query(
    `UPDATE channel_enquiry_sources SET fetched_until = GREATEST(fetched_until, $2::timestamptz),
       back_from = CASE WHEN $3::boolean THEN $4::timestamptz ELSE back_from END,
       back_to = CASE WHEN $3::boolean THEN $5::timestamptz ELSE back_to END,
       back_after = CASE WHEN $6::boolean THEN $7::timestamptz ELSE back_after END,
       memo = COALESCE($8::jsonb, memo), last_ok_at = now(), pause_until = NULL, last_error = NULL, last_error_text = NULL, last_error_at = NULL, updated_at = now()
     WHERE source = $1`,
    [
      source,
      p.fetchedUntil ?? null,
      p.backTo !== undefined,
      p.backFrom ?? null,
      p.backTo ?? null,
      p.backAfter !== undefined,
      p.backAfter ?? null,
      p.memo ? JSON.stringify(p.memo) : null,
    ]
  )
}

/** A call that failed: the place where reading stands does not move. */
export async function saveProblem(source: EnquirySource, p: { problem: string; said: string | null; pauseMs?: number; memo?: Record<string, unknown> }): Promise<void> {
  await query(
    `UPDATE channel_enquiry_sources SET last_error = $2, last_error_text = $3, last_error_at = now(), memo = COALESCE($5::jsonb, memo),
       pause_until = CASE WHEN $4::int > 0 THEN now() + $4::int * interval '1 millisecond' ELSE pause_until END, updated_at = now()
     WHERE source = $1`,
    [source, p.problem, p.said, p.pauseMs ?? 0, p.memo ? JSON.stringify(p.memo) : null]
  )
}

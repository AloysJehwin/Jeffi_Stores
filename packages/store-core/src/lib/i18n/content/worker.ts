// Drains the translation queue: claims pending rows, reads the source as it is now, translates with the engine each
// row was queued for, writes guarded. A row with no engine was never asked for and is never translated.
import type { Locale } from '@jeffi/i18n'
import { query, queryMany } from '@/lib/shared/db'
import { contentEntity, fieldOf, isContentEntity, type ContentEntityName, type FieldPolicy } from './registry'
import { detectScriptLocale } from './language'
import { getContentLocales, loadSources, sourceHash } from './source'
import { CHARS_PER_CALL, translateFree } from './mt'
import type { TranslationEngine } from './queue'
import { batchItems, translateBatch, type TranslateItem } from './translate'

const CLAIM_LIMIT = 400
const MAX_ATTEMPTS = 5
const LOCK_MINUTES = 10
const GLOSSARY_LIMIT = 200

type Claimed = { id: string; entity: string; entity_id: string; field: string; locale: Locale; engine: TranslationEngine; queued_us: string; attempts: number }

type Job = TranslateItem & { row: Claimed; hash: string; from: Locale }

export type DrainResult = {
  calls: number
  translated: number
  failed: number
  /** The wallet debit of the AI calls made. */
  chargedInr: number
  /** 'wallet': AI rows were left unpaid; 'engine': the free engine was unavailable. */
  stoppedBy: 'empty' | 'budget' | 'wallet' | 'engine' | 'off'
}

export type DrainScope = { entity?: ContentEntityName; ids?: string[] }

export function defaultMaxCalls(): number {
  const n = Number(process.env.CONTENT_TRANSLATION_MAX_CALLS)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 12
}

async function claim(targets: Locale[], engines: TranslationEngine[], scope: DrainScope): Promise<Claimed[]> {
  const params: unknown[] = [CLAIM_LIMIT, targets, engines]
  let filter = ''
  if (scope.entity) {
    params.push(scope.entity)
    filter += ` AND entity = $${params.length}`
  }
  if (scope.ids?.length) {
    params.push(scope.ids)
    filter += ` AND entity_id = ANY($${params.length}::text[])`
  }
  return queryMany<Claimed>(
    `UPDATE content_translations ct
        SET locked_until = now() + interval '${LOCK_MINUTES} minutes', attempts = ct.attempts + 1
      WHERE ct.id IN (
        SELECT id FROM content_translations
         WHERE status = 'pending' AND origin = 'machine' AND (locked_until IS NULL OR locked_until < now())
           AND locale = ANY($2::text[]) AND engine = ANY($3::text[])${filter}
         ORDER BY queued_at LIMIT $1
         FOR UPDATE SKIP LOCKED)
      RETURNING ct.id, ct.entity, ct.entity_id, ct.field, ct.locale, ct.engine, ct.attempts,
                (extract(epoch from ct.queued_at) * 1000000)::bigint::text AS queued_us`,
    params
  )
}

async function brandGlossary(): Promise<string[]> {
  const rows = await queryMany<{ name: string }>(
    `SELECT name FROM brands WHERE name IS NOT NULL AND name <> '' ORDER BY name LIMIT ${GLOSSARY_LIMIT}`
  ).catch(() => [])
  return rows.map(r => r.name)
}

async function writeDone(jobs: Job[], values: Record<string, string>, model: string): Promise<number> {
  const done = jobs.filter(j => values[j.key] !== undefined)
  if (!done.length) return 0
  const res = await query(
    `UPDATE content_translations ct
        SET text = u.text, source_hash = u.hash, status = 'ready', model = $5, translated_at = now(),
            locked_until = NULL, last_error = NULL, updated_at = now()
       FROM UNNEST($1::uuid[], $2::text[], $3::text[], $4::bigint[]) AS u(id, text, hash, queued_us)
      WHERE ct.id = u.id AND ct.origin = 'machine' AND ct.status = 'pending'
        AND (extract(epoch from ct.queued_at) * 1000000)::bigint = u.queued_us`,
    [done.map(j => j.row.id), done.map(j => values[j.key]), done.map(j => j.hash), done.map(j => j.row.queued_us), model]
  )
  return res.rowCount ?? done.length
}

/** Back off and retry; after MAX_ATTEMPTS it fails and keeps the hash it failed on, so a changed source clears it. */
async function writeFailed(jobs: Job[], error: string): Promise<void> {
  if (!jobs.length) return
  await query(
    `UPDATE content_translations ct
        SET status = CASE WHEN ct.attempts >= ${MAX_ATTEMPTS} THEN 'failed' ELSE 'pending' END,
            source_hash = CASE WHEN ct.attempts >= ${MAX_ATTEMPTS} THEN u.hash ELSE ct.source_hash END,
            locked_until = now() + make_interval(mins => 2 * ct.attempts),
            last_error = left($3, 500), updated_at = now()
       FROM UNNEST($1::uuid[], $2::text[]) AS u(id, hash)
      WHERE ct.id = u.id AND ct.origin = 'machine' AND ct.status = 'pending'`,
    [jobs.map(j => j.row.id), jobs.map(j => j.hash), error]
  )
}

/** A refused wallet is not the text's fault: the claim is undone without spending an attempt. */
async function release(rows: Claimed[]): Promise<void> {
  if (!rows.length) return
  await query(
    `UPDATE content_translations SET locked_until = NULL, attempts = GREATEST(attempts - 1, 0)
      WHERE id = ANY($1::uuid[]) AND status = 'pending'`,
    [rows.map(r => r.id)]
  )
}

async function dropRows(ids: string[]): Promise<void> {
  if (ids.length) await query(`DELETE FROM content_translations WHERE id = ANY($1::uuid[]) AND origin = 'machine' AND status = 'pending'`, [ids])
}

/** Pairs each claimed row with its current source. Rows whose source is gone or empty are dropped. */
async function prepare(rows: Claimed[], locales: Locale[], written: Locale): Promise<Job[]> {
  const jobs: Job[] = []
  const drop: string[] = []
  const byEntity = new Map<ContentEntityName, Claimed[]>()
  for (const row of rows) {
    if (!isContentEntity(row.entity) || !fieldOf(row.entity, row.field)) {
      drop.push(row.id)
      continue
    }
    byEntity.set(row.entity, [...(byEntity.get(row.entity) ?? []), row])
  }
  for (const [entity, list] of byEntity) {
    const sources = new Map((await loadSources(entity, list.map(r => r.entity_id), { liveOnly: false })).map(s => [s.id, s.values]))
    list.forEach((row, i) => {
      const values = sources.get(row.entity_id)
      const text = values?.[row.field] ?? ''
      if (!text) return void drop.push(row.id)
      const own = contentEntity(entity).perRowLanguage ? detectScriptLocale(Object.values(values!).join(' '), locales, written) : null
      // A review edited into this very language needs no translation.
      if (own === row.locale) return void drop.push(row.id)
      jobs.push({ key: `k${i}`, text, kind: fieldOf(entity, row.field)!.kind, row, hash: sourceHash(text), from: own ?? written })
    })
  }
  await dropRows(drop)
  return jobs
}

/**
 * Translates up to maxCalls batches of queued rows for the current store. `entity`/`ids` narrow it (an admin's
 * request). AI calls are billed and routed by `cacheNamespace`, the store's tenant id; the free engine costs nothing.
 */
export async function drainTranslationQueue(opts: DrainScope & { cacheNamespace: string; maxCalls?: number; engine?: TranslationEngine }): Promise<DrainResult> {
  const result: DrainResult = { calls: 0, translated: 0, failed: 0, chargedInr: 0, stoppedBy: 'empty' }
  const { source, targets: storeTargets } = await getContentLocales()
  if (!storeTargets.length) return { ...result, stoppedBy: 'off' }
  // Per-row-language rows (reviews) are also translated into the content language.
  const targets = [source, ...storeTargets]
  const maxCalls = opts.maxCalls ?? defaultMaxCalls()
  const glossary = await brandGlossary()
  const { AiWalletError } = await import('@/lib/ai/billing')
  const { AiTranslateUnavailable } = await import('@/lib/shared/ai-client')
  // An engine that refuses (empty wallet, model down) is left for a later run; the other carries on.
  const open = new Set<TranslationEngine>(opts.engine ? [opts.engine] : ['free', 'ai'])
  const done = (stoppedBy: DrainResult['stoppedBy']) => ({ ...result, chargedInr: Math.round(result.chargedInr * 100) / 100, stoppedBy })
  let refused: DrainResult['stoppedBy'] = 'empty'

  while (result.calls < maxCalls && open.size) {
    const claimed = await claim(targets, [...open], opts)
    if (!claimed.length) return done(refused)
    const jobs = await prepare(claimed, targets, source)
    // Same engine, entity and language pair share a call.
    const groups = new Map<string, Job[]>()
    for (const job of jobs) {
      const entity = job.row.entity as ContentEntityName
      const key = [job.row.engine, entity, job.row.locale, fieldOf(entity, job.row.field)!.policy, job.from].join('\u0000')
      groups.set(key, [...(groups.get(key) ?? []), job])
    }
    const pending = new Set(jobs)
    for (const [key, group] of groups) {
      const [engine, entity, locale, policy, from] = key.split('\u0000') as [TranslationEngine, ContentEntityName, Locale, Exclude<FieldPolicy, 'keep'>, Locale]
      for (const batch of batchItems(group, engine === 'free' ? CHARS_PER_CALL : undefined)) {
        if (!open.has(engine)) break
        if (result.calls >= maxCalls) {
          await release([...pending].map(j => j.row))
          return done('budget')
        }
        const items = batch.map((job, i) => ({ ...job, key: `t${i}` }))
        result.calls++
        try {
          const out =
            engine === 'free'
              ? await translateFree({ source: from, locale, items, glossary })
              : await translateBatch({
                  locale,
                  policy,
                  context: contentEntity(entity).context,
                  glossary,
                  items,
                  cacheNamespace: opts.cacheNamespace,
                  noCache: items.some(j => j.row.attempts > 1),
                  from,
                })
          result.chargedInr += out.chargedInr
          result.translated += await writeDone(items, out.values, out.model)
          const rejected = items.filter(j => out.rejected.includes(j.key))
          await writeFailed(rejected, 'reply rejected: missing, changed numbers or tags, or the wrong script')
          const unread = items.filter(j => out.unread?.includes(j.key))
          await writeFailed(unread, 'reply cut off at the token limit or not JSON')
          result.failed += rejected.length + unread.length
        } catch (err) {
          if (err instanceof AiWalletError || err instanceof AiTranslateUnavailable) {
            refused = err instanceof AiWalletError ? 'wallet' : 'engine'
            open.delete(engine)
            const unrun = [...pending].filter(j => j.row.engine === engine)
            await release(unrun.map(j => j.row))
            for (const job of unrun) pending.delete(job)
            break
          }
          await writeFailed(items, err instanceof Error ? err.message : String(err))
          result.failed += items.length
        }
        for (const job of batch) pending.delete(job)
      }
    }
  }
  return done(open.size ? 'budget' : refused)
}

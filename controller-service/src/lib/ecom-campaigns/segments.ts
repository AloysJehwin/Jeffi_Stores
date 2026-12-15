import { pool } from './suppression'
import { RULE_OPS, type Contact, type Rule, type Rules, type Segment } from './types'

// Segments: filter rules over one, several or every dataset, compiled to parameterised SQL (no value is ever spliced in).

const TEXT_FIELDS = ['name', 'email', 'phone', 'company', 'city', 'consent'] as const
const CUSTOM = /^fields\.([a-z0-9_]{1,60})$/
export const MAX_CONDITIONS = 20

export class RuleError extends Error {}

/** A field a rule may use, as its SQL expression, or null. */
function fieldSql(field: string): { sql: string; kind: 'text' | 'tags' | 'bool' | 'date' | 'dataset' } | null {
  if ((TEXT_FIELDS as readonly string[]).includes(field)) return { sql: `c.${field}`, kind: 'text' }
  if (field === 'tags') return { sql: 'c.tags', kind: 'tags' }
  if (field === 'email_valid' || field === 'phone_valid') return { sql: `c.${field}`, kind: 'bool' }
  if (field === 'created_at') return { sql: 'c.created_at', kind: 'date' }
  if (field === 'dataset') return { sql: 'c.dataset_id', kind: 'dataset' }
  const m = field.match(CUSTOM)
  return m ? { sql: `(c.fields->>'${m[1]}')`, kind: 'text' } : null
}

const likeEscape = (v: string) => v.replace(/[\\%_]/g, m => `\\${m}`)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ISO_DAY = `'^\\d{4}-\\d{2}-\\d{2}'`

function conditionSql(r: Rule, p: unknown[]): string {
  const f = fieldSql(r.field)
  if (!f) throw new RuleError(`Unknown field: ${r.field}`)
  if (!(RULE_OPS as readonly string[]).includes(r.op)) throw new RuleError(`Unknown condition: ${r.op}`)
  const v = (r.value ?? '').trim().slice(0, 500)
  const arg = (x: unknown) => {
    p.push(x)
    return `$${p.length}`
  }
  const needs = () => {
    if (!v) throw new RuleError(`Give a value for ${r.field}`)
  }
  if (r.op === 'empty') return f.kind === 'tags' ? `cardinality(${f.sql}) = 0` : `COALESCE(${f.sql}::text, '') = ''`
  if (r.op === 'not_empty') return f.kind === 'tags' ? `cardinality(${f.sql}) > 0` : `COALESCE(${f.sql}::text, '') <> ''`
  if (f.kind === 'tags') {
    needs()
    if (r.op === 'has_tag') return `${arg(v.toLowerCase())} = ANY(${f.sql})`
    if (r.op === 'not_tag') return `NOT (${arg(v.toLowerCase())} = ANY(${f.sql}))`
    throw new RuleError('Tags take "has tag" or "does not have tag"')
  }
  if (f.kind === 'bool') {
    if (r.op !== 'eq' && r.op !== 'neq') throw new RuleError(`${r.field} takes "is" or "is not"`)
    return `${f.sql} ${r.op === 'eq' ? '=' : '<>'} ${arg(v !== 'false')}`
  }
  if (f.kind === 'dataset') {
    if (!UUID.test(v) || (r.op !== 'eq' && r.op !== 'neq')) throw new RuleError('Pick a dataset')
    return `${f.sql} ${r.op === 'eq' ? '=' : '<>'} ${arg(v)}::uuid`
  }
  if (r.op === 'older_than_days' || r.op === 'within_days') {
    const n = Number(v)
    if (!Number.isInteger(n) || n < 0 || n > 36500) throw new RuleError('Give a number of days')
    const cmp = r.op === 'older_than_days' ? '<' : '>='
    if (f.kind === 'date') return `${f.sql} ${cmp} now() - make_interval(days => ${arg(n)})`
    return `CASE WHEN ${f.sql} ~ ${ISO_DAY} THEN left(${f.sql}, 10)::date ${cmp} (now() AT TIME ZONE 'Asia/Kolkata')::date - ${arg(n)}::int ELSE false END`
  }
  if (f.kind === 'date') throw new RuleError('Created takes "more than N days ago" or "within N days"')
  if (r.op === 'gt' || r.op === 'lt') {
    if (!Number.isFinite(Number(v))) throw new RuleError('Give a number')
    return `CASE WHEN ${f.sql} ~ '^-?\\d+(\\.\\d+)?$' THEN ${f.sql}::numeric ${r.op === 'gt' ? '>' : '<'} ${arg(Number(v))} ELSE false END`
  }
  needs()
  if (r.op === 'eq') return `lower(${f.sql}) = lower(${arg(v)})`
  if (r.op === 'neq') return `(${f.sql} IS NULL OR lower(${f.sql}) <> lower(${arg(v)}))`
  if (r.op === 'contains') return `${f.sql} ILIKE '%' || ${arg(likeEscape(v))} || '%'`
  if (r.op === 'not_contains') return `(${f.sql} IS NULL OR ${f.sql} NOT ILIKE '%' || ${arg(likeEscape(v))} || '%')`
  throw new RuleError(`${r.op} does not apply to ${r.field}`)
}

/** WHERE clause (on alias c) for datasets + rules; params are appended to p. */
export function audienceWhere(datasetIds: string[], rules: Rules, p: unknown[]): string {
  const conds = (rules?.conditions ?? []).slice(0, MAX_CONDITIONS)
  const parts: string[] = []
  const ids = datasetIds.filter(id => UUID.test(id))
  if (ids.length) {
    p.push(ids)
    parts.push(`c.dataset_id = ANY($${p.length}::uuid[])`)
  }
  if (conds.length) {
    const sqls = conds.map(r => conditionSql(r, p))
    parts.push(`(${sqls.join(rules.match === 'any' ? ' OR ' : ' AND ')})`)
  }
  return parts.length ? parts.join(' AND ') : 'true'
}

export const SUPPRESSED_SQL = `(EXISTS (SELECT 1 FROM ecom_marketing_suppressions s WHERE (s.channel = 'email' AND s.value = c.email) OR (s.channel = 'phone' AND s.value = c.phone))
  OR EXISTS (SELECT 1 FROM outreach_suppressions o WHERE o.phone = c.phone))`

export interface AudienceStats {
  total: number
  email: number
  phone: number
  opted_in: number
  opted_out: number
  suppressed: number
  sample: Pick<Contact, 'id' | 'dataset_id' | 'name' | 'email' | 'phone' | 'company' | 'city' | 'tags' | 'consent' | 'email_valid' | 'phone_valid'>[]
}

export async function audienceStats(datasetIds: string[], rules: Rules): Promise<AudienceStats> {
  const p: unknown[] = []
  const where = audienceWhere(datasetIds, rules, p)
  const [agg, sample] = await Promise.all([
    pool().query(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE c.email_valid)::int AS email, count(*) FILTER (WHERE c.phone_valid)::int AS phone,
              count(*) FILTER (WHERE c.consent = 'opted_in')::int AS opted_in, count(*) FILTER (WHERE c.consent = 'opted_out')::int AS opted_out,
              count(*) FILTER (WHERE ${SUPPRESSED_SQL})::int AS suppressed
         FROM ecom_campaign_contacts c WHERE ${where}`,
      p
    ),
    pool().query(`SELECT c.id, c.dataset_id, c.name, c.email, c.phone, c.company, c.city, c.tags, c.consent, c.email_valid, c.phone_valid FROM ecom_campaign_contacts c WHERE ${where} ORDER BY c.created_at LIMIT 20`, p),
  ])
  return { ...agg.rows[0], sample: sample.rows }
}

export interface FieldCatalog {
  datasets: { id: string; name: string; row_count: number }[]
  custom: { key: string; count: number; samples: string[] }[]
  tags: { tag: string; count: number }[]
  cities: { city: string; count: number }[]
}

/** What the rule editor (and the AI) can filter on: custom fields with sample values, tags and cities. */
export async function fieldCatalog(datasetIds: string[] = []): Promise<FieldCatalog> {
  const ids = datasetIds.filter(id => UUID.test(id))
  const scope = ids.length ? 'c.dataset_id = ANY($1::uuid[])' : 'true'
  const p = ids.length ? [ids] : []
  const [datasets, custom, tags, cities] = await Promise.all([
    pool().query(`SELECT id, name, row_count FROM ecom_campaign_datasets ORDER BY name`),
    pool().query(
      `SELECT f.key, count(*)::int AS count, (array_agg(DISTINCT left(f.value, 60)))[1:8] AS samples
         FROM ecom_campaign_contacts c, jsonb_each_text(c.fields) f WHERE ${scope} GROUP BY f.key ORDER BY count(*) DESC LIMIT 60`,
      p
    ),
    pool().query(`SELECT t AS tag, count(*)::int AS count FROM ecom_campaign_contacts c, unnest(c.tags) t WHERE ${scope} GROUP BY t ORDER BY count(*) DESC LIMIT 40`, p),
    pool().query(`SELECT c.city, count(*)::int AS count FROM ecom_campaign_contacts c WHERE ${scope} AND c.city IS NOT NULL GROUP BY c.city ORDER BY count(*) DESC LIMIT 30`, p),
  ])
  return { datasets: datasets.rows, custom: custom.rows, tags: tags.rows, cities: cities.rows }
}

export function cleanRules(input: unknown): Rules {
  const r = (input ?? {}) as Partial<Rules>
  const conditions = Array.isArray(r.conditions) ? r.conditions.slice(0, MAX_CONDITIONS) : []
  const rules: Rules = {
    match: r.match === 'any' ? 'any' : 'all',
    conditions: conditions.map(c => ({ field: String(c?.field ?? ''), op: c?.op as Rule['op'], ...(c?.value != null ? { value: String(c.value).slice(0, 500) } : {}) })),
  }
  audienceWhere([], rules, [])
  return rules
}

export async function listSegments(): Promise<(Segment & { campaigns: number })[]> {
  const r = await pool().query(
    `SELECT s.*, (SELECT count(*)::int FROM ecom_campaigns k WHERE k.segment_id = s.id) AS campaigns FROM ecom_campaign_segments s ORDER BY s.updated_at DESC`
  )
  return r.rows
}

export async function getSegment(id: string): Promise<Segment | null> {
  const r = await pool().query(`SELECT * FROM ecom_campaign_segments WHERE id = $1`, [id])
  return r.rows[0] ?? null
}

export async function saveSegment(id: string | null, s: { name: string; description?: string | null; dataset_ids: string[]; rules: Rules }, actor: string | null): Promise<Segment | null> {
  const rules = cleanRules(s.rules)
  const ids = s.dataset_ids.filter(x => UUID.test(x))
  const r = id
    ? await pool().query(
        `UPDATE ecom_campaign_segments SET name = $2, description = $3, dataset_ids = $4, rules = $5, updated_at = now() WHERE id = $1 RETURNING *`,
        [id, s.name.slice(0, 160), s.description ?? null, ids, JSON.stringify(rules)]
      )
    : await pool().query(
        `INSERT INTO ecom_campaign_segments (name, description, dataset_ids, rules, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [s.name.slice(0, 160), s.description ?? null, ids, JSON.stringify(rules), actor]
      )
  return r.rows[0] ?? null
}

export async function deleteSegment(id: string): Promise<boolean> {
  const r = await pool().query(`DELETE FROM ecom_campaign_segments WHERE id = $1`, [id])
  return (r.rowCount ?? 0) > 0
}

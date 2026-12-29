import 'server-only'
import type { PoolClient } from 'pg'
import { controlPlanePool } from '@/lib/tenant-registry'
import type { PageDoc, ThemeTokens } from '@jeffi/site-blocks'
import type { StudioProduct } from '@/lib/site/studio/types'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import { CORRECTIONS_WEEK_SQL } from './allowance'

// The AI Site Studio (site_studio_sessions): the onboarding "Your site" step writes the store's (one per owner), the
// preview reads it and the build_site provisioning step installs it; the Showcase builder writes one per site
// (product 'showcase', site_id), published with that site. JSON columns hold the pipeline's own types
// (infra/shared/store-core/src/lib/site/studio); this module only stores them.

export type { StudioProduct }
export type StudioStatus = 'brief' | 'plan' | 'direction' | 'building' | 'ready' | 'failed'

/** One Razorpay order for a store's site design (./design-payment.ts); paid once `payment` is set. */
export interface DesignPayment {
  order: string
  kind: 'ai' | 'theme'
  theme?: string
  /** What is paid, GST included, and the GST in it (India only). */
  inr: number
  gst: number
  at: string
  payment?: string
  paidAt?: string
  /** The studio's AI spend when it was paid (₹): a paid design's budget counts from there (./allowance.ts). */
  spent?: number
  /** The owner's coupon in it (./design-coupon.ts): which benefit, and the rupees it took off. */
  coupon?: { claimId: string; index: number; code: string; inr: number }
}

/** The page a product's site cannot do without: the store's home page, a Showcase's one page. */
export const homeKeyOf = (product: StudioProduct | null | undefined) => (product === 'showcase' ? SHOWCASE_PAGE_KEY : 'store:home')

export interface StudioProgress {
  page?: string
  done: string[]
  failed: string[]
  /** Free retries used per page that failed in the free generation. */
  retries?: Record<string, number>
  total: number
  message?: string
  at: string
  /** The product-photo step: how many were made, and why it stopped when it made none. */
  pictures?: { made: number; error?: string; running?: boolean; at?: string }
  /** Pages being designed now and the section each is on, for an owner following the build from elsewhere. */
  building?: string[]
  sections?: Record<string, { index: number; total: number; label: string }>
}

export interface StudioSession {
  id: string
  owner_id: string
  product: StudioProduct
  /** A Showcase's site; null for the store's studio. */
  site_id: string | null
  status: StudioStatus
  answers: Record<string, unknown>
  brief: unknown | null
  plan: unknown | null
  directions: unknown[]
  direction: unknown | null
  catalog: unknown | null
  pages: Record<string, PageDoc>
  theme: ThemeTokens | null
  progress: StudioProgress | null
  error: string | null
  /** Platform-funded AI spend so far, ₹. */
  spent_inr: number
  /** A Showcase's spend before its site budget (2026-12-29 migration), set aside by it; null for a later one. */
  spent_before_inr?: number | null
  free_used_at: string | null
  generated_at: string | null
  tweaks_today: number
  tweaks_day: string | null
  /** The owner's free corrections used this week, across their studios (site_studio_corrections). */
  corrections_week?: number
  /** A Showcase's free generation, still unclaimed, is held back: the owner has another site never paid for. */
  free_blocked?: boolean
  tenant_id: string | null
  installed_at: string | null
  /** A store's site design, paid for in Your site (./design-payment.ts). */
  design_paid_at: string | null
  design_kind: 'ai' | 'theme' | null
  design_payments: DesignPayment[]
  /** Told before 2026-12-25 that the design was free once the plan is paid (./allowance.ts). */
  free_promised_at: string | null
  created_at: string
  updated_at: string
}

// A Showcase's free generation is per site, only while the owner has no other site never paid for (decision 13): a
// draft, or a live or paused one whose paid time ends within this of publishing (the old 30-day free month or a trial,
// with no paid month after it).
const NEVER_PAID = '31 days'

const COLS = `id, owner_id, product, site_id, status, answers, brief, plan, directions, direction, catalog, pages, theme, progress, error,
  spent_inr::float8 AS spent_inr, free_used_at, generated_at, tweaks_today, to_char(tweaks_day, 'YYYY-MM-DD') AS tweaks_day, tenant_id, installed_at,
  design_paid_at, design_kind, design_payments, free_promised_at, spent_before_inr::float8 AS spent_before_inr, created_at, updated_at,
  COALESCE((SELECT c.used FROM site_studio_corrections c WHERE c.owner_id = site_studio_sessions.owner_id
    AND c.day = ${CORRECTIONS_WEEK_SQL}), 0) AS corrections_week,
  (product = 'showcase' AND free_used_at IS NULL AND EXISTS (SELECT 1 FROM showcase_sites o
    WHERE o.owner_id = site_studio_sessions.owner_id AND o.id IS DISTINCT FROM site_studio_sessions.site_id
      AND (o.status = 'draft' OR o.paid_until IS NULL OR o.published_at IS NULL OR o.paid_until < o.published_at + interval '${NEVER_PAID}'))) AS free_blocked`

/** homeKeyOf in SQL, for the row's own product. */
const HOME_SQL = `(CASE WHEN product = 'showcase' THEN '${SHOWCASE_PAGE_KEY}' ELSE 'store:home' END)`

/** A build that has not written for this long died with its process; it may be resumed. */
export const BUILD_STALE_MS = 10 * 60_000

const pool = () => controlPlanePool()

/** NULL-safe site key, as the unique index has it (uq_site_studio_sessions_owner_site). */
const SITE_KEY = `COALESCE(site_id, '00000000-0000-0000-0000-000000000000'::uuid)`

/** The owner's store studio, or a Showcase site's (`siteId`; a Showcase without one has none). */
export async function getStudioSession(ownerId: string, product: StudioProduct = 'store', siteId: string | null = null): Promise<StudioSession | null> {
  if (product === 'showcase' && !siteId) return null
  const r = await pool().query<StudioSession>(`SELECT ${COLS} FROM site_studio_sessions WHERE owner_id = $1 AND product = $2 AND site_id IS NOT DISTINCT FROM $3`, [
    ownerId,
    product,
    product === 'showcase' ? siteId : null,
  ])
  return r.rows[0] ?? null
}

export async function getStudioSessionById(id: string): Promise<StudioSession | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const r = await pool().query<StudioSession>(`SELECT ${COLS} FROM site_studio_sessions WHERE id = $1`, [id])
  return r.rows[0] ?? null
}

/** The store studio whose design payments include this Razorpay order: how a payment is known to be a design's. */
export async function getStudioSessionByDesignOrder(orderId: string): Promise<StudioSession | null> {
  if (!orderId) return null
  const r = await pool().query<StudioSession>(
    `SELECT ${COLS} FROM site_studio_sessions
      WHERE product = 'store' AND design_payments @> jsonb_build_array(jsonb_build_object('order', $1::text)) LIMIT 1`,
    [orderId]
  )
  return r.rows[0] ?? null
}

export const buildRunning = (s: Pick<StudioSession, 'status' | 'updated_at'>) =>
  s.status === 'building' && Date.now() - Date.parse(s.updated_at) < BUILD_STALE_MS

/**
 * Claims the photo step for one request, so a second tab or a reload cannot pay for the same photos again. The claim
 * lapses after 4 minutes (the route gives up at 3) in case its process died; the step's result replaces it.
 */
export async function claimPictures(id: string): Promise<boolean> {
  const r = await pool().query(
    `UPDATE site_studio_sessions
        SET progress = jsonb_set(progress, '{pictures}', jsonb_build_object('made', 0, 'running', true, 'at', now()))
      WHERE id = $1 AND progress IS NOT NULL
        AND NOT coalesce((progress->'pictures'->>'running')::boolean AND (progress->'pictures'->>'at')::timestamptz > now() - interval '4 minutes', false)`,
    [id],
  )
  return r.rowCount === 1
}

/**
 * The owner's store studio, or a Showcase site's (`siteId`), created on first use. `restart` clears the brief and
 * everything after it; the free generation and the day's help count stay, and a site already installed into a store
 * stays installed there.
 */
export async function startStudioSession(ownerId: string, restart = false, product: StudioProduct = 'store', siteId: string | null = null): Promise<StudioSession> {
  if (product === 'showcase' && !siteId) throw new Error('A Showcase studio needs its site')
  const r = await pool().query<StudioSession>(
    `INSERT INTO site_studio_sessions (owner_id, product, site_id) VALUES ($1, $3, $4)
     ON CONFLICT (owner_id, product, ${SITE_KEY}) DO UPDATE SET
       status = 'brief', answers = '{}'::jsonb, brief = NULL, plan = NULL, directions = '[]'::jsonb, direction = NULL,
       catalog = NULL, pages = '{}'::jsonb, theme = NULL, progress = NULL, error = NULL, tenant_id = NULL,
       installed_at = NULL, updated_at = now()
     WHERE $2::boolean
     RETURNING ${COLS}`,
    [ownerId, restart, product, product === 'showcase' ? siteId : null]
  )
  return r.rows[0] ?? (await getStudioSession(ownerId, product, siteId))!
}

/** For a new application: the site a closed store wore is the owner's to use again, as Your site shows it. */
export async function releaseStoreStudio(ownerId: string): Promise<void> {
  await pool().query(
    `UPDATE site_studio_sessions SET tenant_id = NULL, installed_at = NULL, updated_at = now()
      WHERE owner_id = $1 AND product = 'store' AND tenant_id IN (SELECT id FROM tenants WHERE status = 'terminated')`,
    [ownerId]
  )
}

type Patch = Partial<
  Pick<StudioSession, 'status' | 'answers' | 'brief' | 'plan' | 'directions' | 'direction' | 'catalog' | 'pages' | 'theme' | 'progress' | 'error'>
>
const JSON_COLS = new Set(['answers', 'brief', 'plan', 'directions', 'direction', 'catalog', 'pages', 'theme', 'progress'])

export async function updateStudioSession(id: string, patch: Patch): Promise<StudioSession | null> {
  const keys = Object.keys(patch) as (keyof Patch)[]
  if (!keys.length) return getStudioSessionById(id)
  const sets = keys.map((k, i) => `${k} = $${i + 2}${JSON_COLS.has(k) ? '::jsonb' : ''}`)
  const values = keys.map(k => (JSON_COLS.has(k) ? (patch[k] == null ? null : JSON.stringify(patch[k])) : patch[k]))
  const r = await pool().query<StudioSession>(
    `UPDATE site_studio_sessions SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 RETURNING ${COLS}`,
    [id, ...values]
  )
  return r.rows[0] ?? null
}

/** Adds what one platform-funded AI run spent (lib/site/studio studioSpentInr). */
export async function addStudioSpend(id: string, inr: number): Promise<void> {
  if (!(inr > 0)) return
  await pool().query(`UPDATE site_studio_sessions SET spent_inr = spent_inr + $2 WHERE id = $1`, [id, Math.round(inr * 10_000) / 10_000])
}

/** What was paid or ordered for the design, the row locked until the transaction ends: two tabs take turns. */
export async function lockDesignPayments(id: string, q: Pick<PoolClient, 'query'>): Promise<Pick<StudioSession, 'design_payments' | 'design_paid_at' | 'design_kind'> | null> {
  const r = await q.query<StudioSession>(`SELECT design_payments, design_paid_at, design_kind FROM site_studio_sessions WHERE id = $1 FOR UPDATE`, [id])
  return r.rows[0] ?? null
}

/** Records a design order before checkout opens (./design-payment.ts). */
export async function addDesignOrder(id: string, order: DesignPayment, q: Pick<PoolClient, 'query'> = pool()): Promise<void> {
  await q.query(`UPDATE site_studio_sessions SET design_payments = design_payments || $2::jsonb WHERE id = $1`, [id, JSON.stringify([order])])
}

/** An order nobody paid yet, handed out again for another theme, buys that one: the owner's last pick. */
export async function setDesignOrderTheme(id: string, order: string, theme: string): Promise<void> {
  await pool().query(
    `UPDATE site_studio_sessions
        SET design_payments = (SELECT jsonb_agg(CASE WHEN x.e->>'order' = $2 AND x.e->>'payment' IS NULL THEN x.e || jsonb_build_object('theme', $3::text) ELSE x.e END ORDER BY x.i)
                                 FROM jsonb_array_elements(design_payments) WITH ORDINALITY AS x(e, i))
      WHERE id = $1 AND design_payments @> jsonb_build_array(jsonb_build_object('order', $2::text))`,
    [id, order, theme]
  )
}

/**
 * Marks a design order paid: the session's design is paid for (an AI one covers a theme too). Null when that order is
 * not the session's or was already marked, so a callback and the webhook racing mark it once.
 */
export async function markDesignPaid(id: string, order: string, payment: string, q: Pick<PoolClient, 'query'> = pool()): Promise<StudioSession | null> {
  const r = await q.query<StudioSession>(
    `UPDATE site_studio_sessions
        SET design_paid_at = COALESCE(design_paid_at, now()),
            design_kind = CASE WHEN design_kind = 'ai' OR o.e->>'kind' = 'ai' THEN 'ai' ELSE 'theme' END,
            design_payments = (SELECT jsonb_agg(CASE WHEN x.e->>'order' = $2 THEN x.e || jsonb_build_object('payment', $3::text, 'paidAt', now(), 'spent', spent_inr) ELSE x.e END ORDER BY x.i)
                                 FROM jsonb_array_elements(design_payments) WITH ORDINALITY AS x(e, i))
       FROM (SELECT p.e FROM site_studio_sessions w, jsonb_array_elements(w.design_payments) AS p(e)
              WHERE w.id = $1 AND p.e->>'order' = $2 AND p.e->>'payment' IS NULL LIMIT 1) o
      WHERE site_studio_sessions.id = $1
      RETURNING ${COLS}`,
    [id, order, payment]
  )
  return r.rows[0] ?? null
}

/** The store a studio's design is for: the one it was installed into, else the one its owner applied for last; null
 *  while they are still in the wizard. */
export async function storeOfStudio(s: Pick<StudioSession, 'tenant_id' | 'owner_id'>): Promise<string | null> {
  if (s.tenant_id) return s.tenant_id
  const r = await pool().query<{ id: string }>(
    `SELECT t.id FROM owner_tenants ot JOIN tenants t ON t.id = ot.tenant_id
      WHERE ot.owner_id = $1 AND t.kind = 'store' AND ('store' = ANY(t.service_types) OR t.store_request IS NOT NULL) AND t.status <> 'terminated'
        AND EXISTS (SELECT 1 FROM onboarding_drafts d WHERE d.owner_id = $1 AND d.status = 'submitted')
      ORDER BY (t.store_request IS NOT NULL) DESC, t.created_at DESC LIMIT 1`,
    [s.owner_id]
  )
  return r.rows[0]?.id ?? null
}

/** Store studios with a design order of the last week still open, or a payment whose tax invoice never went out. */
export async function studiosWithOpenPayments(): Promise<StudioSession[]> {
  const r = await pool().query<StudioSession>(
    `SELECT ${COLS} FROM site_studio_sessions
      WHERE product = 'store' AND design_payments <> '[]'::jsonb AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(design_payments) AS p(e)
         WHERE (p.e->>'payment' IS NULL AND (p.e->>'at')::timestamptz > now() - interval '7 days')
            OR (p.e->>'payment' IS NOT NULL AND (p.e->>'inr')::numeric > 0 AND NOT EXISTS (SELECT 1 FROM platform_invoices i
                  WHERE i.kind = 'site_design' AND i.external_ref = p.e->>'payment' AND i.sent_at IS NOT NULL)))
      ORDER BY updated_at DESC LIMIT 200`
  )
  return r.rows
}

/** A store's design the owner was told was free once the plan is paid: built by the store's setup (./setup.ts). */
export async function promiseFreeDesign(id: string): Promise<StudioSession | null> {
  const r = await pool().query<StudioSession>(
    `UPDATE site_studio_sessions SET free_promised_at = COALESCE(free_promised_at, now()) WHERE id = $1 RETURNING ${COLS}`,
    [id]
  )
  return r.rows[0] ?? null
}

/** A running build's progress (the sections being written); dropped once the build has ended. */
export async function saveBuildProgress(id: string, progress: StudioProgress): Promise<void> {
  await pool().query(`UPDATE site_studio_sessions SET progress = $2::jsonb, updated_at = now() WHERE id = $1 AND status = 'building'`, [id, JSON.stringify(progress)])
}

/** Saves one page as it is built, so a dropped connection keeps every finished page. */
export async function saveStudioPage(id: string, key: string, doc: PageDoc, progress?: StudioProgress): Promise<void> {
  await pool().query(
    `UPDATE site_studio_sessions SET pages = jsonb_set(pages, ARRAY[$2::text], $3::jsonb, true),
       progress = COALESCE($4::jsonb, progress), updated_at = now() WHERE id = $1`,
    [id, key, JSON.stringify(doc), progress ? JSON.stringify(progress) : null]
  )
}

/**
 * Takes the build for this request: the free generation is claimed on its first run (free_used_at), and a run that
 * never finished (generated_at unset) may resume. Null when another build is running or the free one was used up.
 */
export async function claimBuild(id: string): Promise<StudioSession | null> {
  const r = await pool().query<StudioSession>(
    `UPDATE site_studio_sessions
        SET status = 'building', free_used_at = COALESCE(free_used_at, now()), error = NULL, updated_at = now()
      WHERE id = $1 AND generated_at IS NULL AND direction IS NOT NULL
        AND (status <> 'building' OR updated_at < now() - make_interval(secs => $2))
      RETURNING ${COLS}`,
    [id, BUILD_STALE_MS / 1000]
  )
  return r.rows[0] ?? null
}

/**
 * A Showcase's paid generation (its free one is used): the whole page designed again, charged to the wallet. Takes the
 * session like claimBuild, without the once-only rule; the page built before stays until the new one replaces it.
 */
export async function claimPaidBuild(id: string): Promise<StudioSession | null> {
  const r = await pool().query<StudioSession>(
    `UPDATE site_studio_sessions SET status = 'building', error = NULL, updated_at = now()
      WHERE id = $1 AND product = 'showcase' AND direction IS NOT NULL
        AND (status <> 'building' OR updated_at < now() - make_interval(secs => $2))
      RETURNING ${COLS}`,
    [id, BUILD_STALE_MS / 1000]
  )
  return r.rows[0] ?? null
}

/** After a paid generation: ready while the page exists (the new one, or the one it failed to replace). */
export async function settlePaidBuild(id: string, error?: string): Promise<StudioSession | null> {
  const r = await pool().query<StudioSession>(
    `UPDATE site_studio_sessions SET status = CASE WHEN pages ? ${HOME_SQL} THEN 'ready' ELSE 'failed' END, error = $2, updated_at = now()
      WHERE id = $1 RETURNING ${COLS}`,
    [id, error ?? null]
  )
  return r.rows[0] ?? null
}

export async function finishBuild(id: string, ok: boolean, error?: string): Promise<StudioSession | null> {
  const r = await pool().query<StudioSession>(
    `UPDATE site_studio_sessions
        SET status = $2::varchar, generated_at = CASE WHEN $2::varchar = 'ready' THEN now() ELSE generated_at END, error = $3, updated_at = now()
      WHERE id = $1 RETURNING ${COLS}`,
    [id, ok ? 'ready' : 'failed', error ?? null]
  )
  return r.rows[0] ?? null
}

/** Takes a built site for one page's rebuild (regenerate-page, a tweak's big brother); null while anything runs. A free
 *  retry of a failed page may run before any page exists. */
export async function claimRebuild(id: string, opts: { allowEmpty?: boolean } = {}): Promise<StudioSession | null> {
  const r = await pool().query<StudioSession>(
    `UPDATE site_studio_sessions SET status = 'building', error = NULL, updated_at = now()
      WHERE id = $1 AND direction IS NOT NULL AND (${opts.allowEmpty ? 'true' : "pages <> '{}'::jsonb"})
        AND (status IN ('ready','failed') OR (status = 'building' AND updated_at < now() - make_interval(secs => $2)))
      RETURNING ${COLS}`,
    [id, BUILD_STALE_MS / 1000]
  )
  return r.rows[0] ?? null
}

/** After a page rebuild: ready while the home page exists; generated_at is left as the full build set it. A retry that
 *  brings the home page in completes the free generation (generated_at), as a full build would have. */
export async function settleRebuild(id: string, error?: string, opts: { completes?: boolean } = {}): Promise<StudioSession | null> {
  const r = await pool().query<StudioSession>(
    `UPDATE site_studio_sessions SET status = CASE WHEN pages ? ${HOME_SQL} THEN 'ready' ELSE 'failed' END, error = $2,
            generated_at = CASE WHEN $3::boolean AND generated_at IS NULL AND pages ? ${HOME_SQL} THEN now() ELSE generated_at END,
            updated_at = now()
      WHERE id = $1 RETURNING ${COLS}`,
    [id, error ?? null, !!opts.completes]
  )
  return r.rows[0] ?? null
}

/** Counts `cost` against today's design help (IST day); false when the day's allowance is spent. */
export async function spendTweaks(id: string, cost: number, perDay: number): Promise<boolean> {
  const r = await pool().query(
    `UPDATE site_studio_sessions
        SET tweaks_today = CASE WHEN tweaks_day = (now() AT TIME ZONE 'Asia/Kolkata')::date THEN tweaks_today ELSE 0 END + $2,
            tweaks_day = (now() AT TIME ZONE 'Asia/Kolkata')::date, updated_at = now()
      WHERE id = $1
        AND CASE WHEN tweaks_day = (now() AT TIME ZONE 'Asia/Kolkata')::date THEN tweaks_today ELSE 0 END + $2 <= $3
      RETURNING id`,
    [id, cost, perDay]
  )
  return (r.rowCount ?? 0) > 0
}

/** Gives back tweaks charged for work that failed. */
export async function refundTweaks(id: string, cost: number): Promise<void> {
  await pool().query(`UPDATE site_studio_sessions SET tweaks_today = GREATEST(0, tweaks_today - $2) WHERE id = $1`, [id, cost])
}

/** The site to install into a store: the owner's finished studio, unless it already went into another store. */
export async function studioSiteForTenant(tenantId: string): Promise<StudioSession | null> {
  const r = await pool().query<StudioSession>(
    `SELECT ${COLS} FROM site_studio_sessions
      WHERE owner_id IN (SELECT owner_id FROM owner_tenants WHERE tenant_id = $1) AND product = 'store'
        AND status = 'ready' AND pages <> '{}'::jsonb AND (tenant_id IS NULL OR tenant_id = $1)
      LIMIT 1`,
    [tenantId]
  )
  return r.rows[0] ?? null
}

/** The store's AI design still to be built: a look is chosen and its full generation has not finished. A ready-made
 *  theme's session matches too (it never generates); ./setup.ts leaves it out. */
export async function unbuiltStudioForTenant(tenantId: string): Promise<StudioSession | null> {
  const r = await pool().query<StudioSession>(
    `SELECT ${COLS} FROM site_studio_sessions
      WHERE owner_id IN (SELECT owner_id FROM owner_tenants WHERE tenant_id = $1) AND product = 'store'
        AND brief IS NOT NULL AND plan IS NOT NULL AND direction IS NOT NULL AND generated_at IS NULL
        AND (tenant_id IS NULL OR tenant_id = $1)
      LIMIT 1`,
    [tenantId]
  )
  return r.rows[0] ?? null
}

/** Binds the session to the store installing it (so no other store takes it), and stamps the install once done. */
export async function markStudioInstalled(id: string, tenantId: string, done: boolean): Promise<void> {
  await pool().query(
    `UPDATE site_studio_sessions SET tenant_id = $2,
       installed_at = CASE WHEN $3::boolean THEN COALESCE(installed_at, now()) ELSE installed_at END, updated_at = now()
     WHERE id = $1`,
    [id, tenantId, done]
  )
}

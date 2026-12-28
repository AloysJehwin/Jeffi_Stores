import { queryMany, resolveRequestTenant } from '@/lib/shared/db'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { cleanStockCredit, STOCK_CREDITS_SETTING, type StockCredit } from '@/lib/ai/stock-credits'

// The live store's credits line (PhotoCredits under the footer): the stock photos it still shows. Two sources: the
// store's gallery rows from stock (lib/ai/stock.ts) and the seeded sample catalogue's credits (site_settings, by URL,
// provisioning/seed.ts). A photo counts while a published page, a product or a category uses its URL.

const SQL = `WITH stock(url, credit) AS (
    SELECT image_url, credit FROM gallery_images WHERE source = 'stock' AND credit IS NOT NULL
    UNION ALL
    SELECT e.key, e.value FROM site_settings s
      CROSS JOIN LATERAL jsonb_each(CASE WHEN s.value ~ '^\\s*\\{' THEN s.value::jsonb ELSE '{}'::jsonb END) e
     WHERE s.key = $1
  ),
  -- Each published page turned into text once, not once for every stock photo.
  pages AS MATERIALIZED (SELECT published_doc::text AS doc FROM site_pages WHERE published_doc IS NOT NULL)
  SELECT DISTINCT ON (credit->>'source', lower(credit->>'name')) credit FROM stock st
   WHERE EXISTS (SELECT 1 FROM product_images pi WHERE pi.image_url = st.url)
      OR EXISTS (SELECT 1 FROM categories c WHERE c.image_url = st.url)
      OR EXISTS (SELECT 1 FROM pages p WHERE strpos(p.doc, st.url) > 0)
   LIMIT 24`

const TTL_MS = 5 * 60_000
// Older than the TTL, a store's line is still shown while one query renews it; older than this, the page waits.
const STALE_MS = 60 * 60_000
const memo = new Map<string, { at: number; credits: StockCredit[] }>()
const loading = new Map<string, Promise<StockCredit[]>>()

async function load(store: string): Promise<StockCredit[]> {
  // A failure is remembered too, so a store whose database lacks the column is not asked on every page.
  const rows = await queryMany<{ credit: unknown }>(SQL, [STOCK_CREDITS_SETTING]).catch(() => [])
  const credits = rows.map(r => cleanStockCredit(r.credit)).filter((c): c is StockCredit => !!c)
  memo.set(store, { at: Date.now(), credits })
  return credits
}

// One query per store at a time; pages arriving meanwhile share it.
function renew(store: string, run: (job: () => Promise<StockCredit[]>) => Promise<StockCredit[]> = job => job()) {
  let job = loading.get(store)
  if (!job) {
    job = run(() => load(store)).finally(() => loading.delete(store))
    loading.set(store, job)
  }
  return job
}

/** Credits for the stock photos a store shows, kept 5 minutes per store; [] when none or on any failure. */
export async function storePhotoCredits(store: string): Promise<StockCredit[]> {
  const hit = memo.get(store)
  const age = hit ? Date.now() - hit.at : Infinity
  if (hit && age < TTL_MS) return hit.credits
  if (!hit || age >= STALE_MS) return renew(store)
  // The renewal may outlive this page, so it carries the store with it.
  const tenant = await resolveRequestTenant().catch(() => null)
  void renew(store, tenant ? job => runWithTenantContext(tenant, job) : undefined)
  return hit.credits
}

/** Test hook. */
export function __resetPhotoCredits(): void {
  memo.clear()
  loading.clear()
}

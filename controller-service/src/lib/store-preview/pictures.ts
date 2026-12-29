import 'server-only'
import { seedOf, stockPicture } from '@/lib/ai/stock'
import type { StockCredit } from '@/lib/ai/stock-credits'
import type { SampleCatalog } from '@/lib/site/data/types'
import { controlPlanePool } from '@/lib/tenant-registry'
import type { ShopTrade } from '@controller/lib/outreach/shops/model'

// Free library photos for the products of a preview that have none, found after the answer. A photo an earlier preview
// found for the same product is used again, so the second shop of a trade has its pictures at once.

type Product = SampleCatalog['products'][number]
type Found = { url: string; credit: StockCredit }

const AT_ONCE = 3
/** No new search after this long. */
const TIME_MS = 90_000
/** Earlier previews looked through for a photo. */
const LOOK_BACK = 300

const wants = (p: Product) => !p.images?.length
const searchFor = (p: Product) => (p.photoQuery ?? p.name).trim().toLowerCase()
const put = (p: Product, f: Found) => {
  p.images = [f.url]
  p.imageCredit = f.credit
}

async function known(searches: string[]): Promise<Map<string, Found>> {
  if (!searches.length) return new Map()
  const r = await controlPlanePool().query(
    `SELECT DISTINCT ON (1) lower(trim(p->>'photoQuery')) AS search, p->'images'->>0 AS url, p->'imageCredit' AS credit
       FROM (SELECT catalog, created_at FROM store_previews WHERE jsonb_typeof(catalog->'products') = 'array' ORDER BY created_at DESC LIMIT ${LOOK_BACK}) s
      CROSS JOIN LATERAL jsonb_array_elements(s.catalog->'products') p
      WHERE lower(trim(p->>'photoQuery')) = ANY($1::text[]) AND p->'imageCredit' IS NOT NULL AND p->'images'->>0 IS NOT NULL
      ORDER BY 1, s.created_at DESC`,
    [searches]
  )
  return new Map((r.rows as { search: string; url: string; credit: StockCredit }[]).map(x => [x.search, { url: x.url, credit: x.credit }]))
}

/** The catalogue with every photo found before, and whether that is all of them. */
export async function withKnownPictures(catalog: SampleCatalog): Promise<{ catalog: SampleCatalog; complete: boolean }> {
  const found = await known(catalog.products.filter(wants).map(searchFor))
  const products = catalog.products.map(p => {
    const f = wants(p) ? found.get(searchFor(p)) : undefined
    return f ? { ...p, images: [f.url], imageCredit: f.credit } : p
  })
  return { catalog: { ...catalog, products }, complete: !products.some(wants) }
}

/** The last two words name the thing: "Kanchipuram pattu saree" also looks for "pattu saree". */
const shorter = (s: string) => s.split(/\s+/).slice(-2).join(' ')
// Worn goods are mostly photographed on people.
const WORN: ReadonlySet<ShopTrade> = new Set<ShopTrade>(['clothes', 'jewellery'])

/** Looks for the pictures still missing and saves each few as they come. Never throws. */
export async function fillPictures(id: string): Promise<void> {
  const db = controlPlanePool()
  try {
    const r = await db.query(`SELECT trade, catalog, revision FROM store_previews WHERE id = $1 AND removed_at IS NULL AND filled_at IS NULL`, [id])
    const row = r.rows[0] as { trade: ShopTrade; catalog: SampleCatalog; revision: number } | undefined
    if (!row) return
    const { catalog } = row
    // Made again or removed meanwhile: this search is over.
    const save = async (done: boolean) =>
      ((
        await db.query(
          `UPDATE store_previews SET catalog = $2::jsonb, filled_at = CASE WHEN $4::boolean THEN now() END, updated_at = now() WHERE id = $1 AND revision = $3 AND removed_at IS NULL`,
          [id, JSON.stringify(catalog), row.revision, done]
        )
      ).rowCount ?? 0) > 0

    const open = catalog.products.filter(wants)
    const used = new Set<string>()
    const until = Date.now() + TIME_MS
    for (let i = 0; i < open.length && Date.now() < until; i += AT_ONCE) {
      await Promise.all(
        open.slice(i, i + AT_ONCE).map(async p => {
          const search = searchFor(p)
          const pic = await stockPicture({ queries: [search, shorter(search)], shape: 'square', seed: seedOf(`${id}:${p.slug}`), used, skipGallery: true, noPeople: !WORN.has(row.trade), onTopic: true })
          if (pic?.credit) put(p, { url: pic.url, credit: pic.credit })
        })
      )
      if (!(await save(false))) return
    }
    await save(true)
  } catch (err) {
    console.error('[store-preview] pictures not found', (err as Error).message)
  }
}

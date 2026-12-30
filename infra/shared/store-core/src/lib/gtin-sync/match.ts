import { cleanGtin, gtinType, validGtin } from '@/lib/channel-standard/gtin'
import { gtinPrefix, hitHasPart, normBrand, readItem, sameGtin, searchWords, skuPart, tokenScore } from './rules'
import type { AmazonHit, CandidateInput, Decision, Unit, UnitRef } from './types'

// Matching for one sellable unit (B.3). Read-only: it decides, the caller writes.

export interface SearchParams {
  keywords?: string
  identifiers?: string
  identifiersType?: 'ASIN' | 'EAN' | 'GTIN' | 'UPC'
  brandNames?: string
  pageSize?: number
}
export interface MatchDeps {
  search: (p: SearchParams) => Promise<any[]>
  /** The store's decision for the brand's prefix; undecided is null. */
  prefixStatus: (brandId: string, prefix: string) => 'trusted' | 'rejected' | null
  /** Other units that already hold this EAN. */
  holders: (ean: string, except: UnitRef) => Promise<UnitRef[]>
  /** EANs a dry or earlier run has already given to a unit in this tick. */
  claimed: Map<string, UnitRef>
}

const refOf = (u: Unit): UnitRef => ({ level: u.level, unitId: u.unitId, productId: u.productId })
const hits = (items: any[]): AmazonHit[] => items.map(readItem).filter((h): h is AmazonHit => !!h)

async function lookup(u: Unit, d: MatchDeps): Promise<{ hit: AmazonHit | null; how: 'gtin' | 'part_number' | null }> {
  const own = u.gtin && validGtin(u.gtin) ? cleanGtin(u.gtin) : null
  if (own && !u.asin) {
    const h = hits(await d.search({ identifiers: own, identifiersType: gtinType(own) === 'upc' ? 'UPC' : gtinType(own) === 'ean' ? 'EAN' : 'GTIN' }))[0]
    if (h) return { hit: h, how: 'gtin' }
  }
  if (u.asin && !own) {
    const h = hits(await d.search({ identifiers: u.asin, identifiersType: 'ASIN' }))[0]
    if (h) return { hit: h, how: 'part_number' }
  }
  if (!u.asin && u.brand && u.part) {
    const good = hits(await d.search({ keywords: u.part, brandNames: u.brand })).filter(h => normBrand(h.brand) === normBrand(u.brand) && hitHasPart(h, u.part!))
    if (good.length === 1) return { hit: good[0], how: 'part_number' }
  }
  return { hit: null, how: null }
}

async function candidatesFor(u: Unit, d: MatchDeps): Promise<CandidateInput[]> {
  const kw = searchWords(u.brand, u.productName, u.label)
  const sp = skuPart(u.sku)
  const found = new Map<string, CandidateInput>()
  const add = (h: AmazonHit) => {
    if (u.brand && h.brand && normBrand(h.brand) !== normBrand(u.brand)) return
    const bySku = !!sp && hitHasPart(h, sp)
    const score = tokenScore(kw, h.title) + (bySku ? 100 : 0)
    if (!bySku && score < 40) return
    const cur = found.get(h.asin)
    if (!cur || cur.score < score) found.set(h.asin, { unit: refOf(u), hit: h, reason: bySku ? 'sku_part' : 'name_match', score })
  }
  if (kw) for (const h of hits(await d.search({ keywords: kw, brandNames: u.brand || undefined, pageSize: 10 }))) add(h)
  if (sp) for (const h of hits(await d.search({ keywords: sp, brandNames: u.brand || undefined, pageSize: 10 }))) add(h)
  return [...found.values()].sort((a, b) => b.score - a.score).slice(0, 3)
}

export async function matchUnit(u: Unit, d: MatchDeps): Promise<Decision> {
  const dec: Decision = { outcome: 'notFound', save: {}, candidates: [] }
  const own = u.gtin && validGtin(u.gtin) ? cleanGtin(u.gtin) : null
  if (u.gtin && u.asin) return { ...dec, outcome: 'skip' }
  const { hit, how } = await lookup(u, d)
  if (!hit || !how) {
    dec.candidates = await candidatesFor(u, d)
    dec.outcome = dec.candidates.length ? 'review' : 'notFound'
    return dec
  }
  if (!u.asin) {
    dec.save.asin = hit.asin
    dec.save.asinMatch = how
  }
  let review = false
  if (u.gtin) {
    // Never overwrite: a different EAN on Amazon goes to review.
    if (hit.ean && !sameGtin(hit.ean, u.gtin)) {
      dec.candidates.push({ unit: refOf(u), hit, reason: 'conflict', score: 100 })
      review = true
    }
  } else if (hit.ean) {
    const prefix = gtinPrefix(hit.ean)
    const status = u.brandId && prefix ? d.prefixStatus(u.brandId, prefix) : null
    if (status === 'trusted') {
      const holders = (await d.holders(hit.ean, refOf(u))).slice()
      const early = d.claimed.get(cleanGtin(hit.ean))
      if (early && !holders.some(h => h.unitId === early.unitId)) holders.push(early)
      if (holders.length) {
        dec.candidates.push({ unit: refOf(u), hit, reason: 'duplicate', score: 100 })
        for (const h of holders) dec.candidates.push({ unit: h, hit, reason: 'duplicate', score: 100 })
        review = true
      } else {
        dec.save.gtin = cleanGtin(hit.ean)
        dec.save.confidence = how === 'gtin' ? 'exact' : 'part_number'
        d.claimed.set(cleanGtin(hit.ean), refOf(u))
      }
    } else if (status == null && prefix && u.brandId) dec.prefix = { prefix, ean: cleanGtin(hit.ean), asin: hit.asin }
  }
  dec.outcome = review ? 'review' : dec.save.asin || dec.save.gtin ? 'safe' : 'skip'
  return dec
}

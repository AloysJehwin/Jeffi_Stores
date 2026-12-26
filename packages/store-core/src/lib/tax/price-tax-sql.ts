// The tax a selling price holds, in percent, for a query over products p: the price without it is price / (1 + it / 100).
// In India the product's GST. Abroad the store's own rate for the product's class, at home, as a counter sale takes it; 0
// where the prices leave the tax out or the store charges none. The rule itself is ratesFor and workOutTax in @jeffi/gst,
// which this follows (tests: inventory-valuation).
import { COUNTRIES, REGION_KEYS, taxAddedAtCheckout } from '@jeffi/i18n'

const COUNTRY = 'public.store_country()'
const setting = (key: string) => `(SELECT btrim(s.value) FROM site_settings s WHERE s.key = '${key}')`
const folded = (expr: string) => `lower(public.unaccent(btrim(${expr})))`

// The country's rates and those of the store's own state, which its settings name in full or by its code.
const atHome = (r: string) => `${r}.country = ${COUNTRY} AND (${r}.region IS NULL
      OR ${folded(setting('business_state'))} IN (${folded(`${r}.region`)}, ${folded(`${r}.region_name`)}))`

// A state's rate stands in for the country's unless it comes on top.
const homeRate = (ofClass: string) => `(SELECT CASE WHEN bool_or(r.region IS NOT NULL AND NOT r.on_top)
      THEN SUM(r.rate) FILTER (WHERE r.region IS NOT NULL) ELSE SUM(r.rate) END
    FROM tax_rates r WHERE ${atHome('r')} AND ${ofClass})`
const STANDARD = homeRate(`r.tax_class = 'standard'`)
// Where there is no reduced rate, the standard one.
const REDUCED = homeRate(`(r.tax_class = 'reduced' OR NOT EXISTS (SELECT 1 FROM tax_rates o
      WHERE ${atHome('o')} AND o.tax_class = 'reduced' AND (o.region IS NULL) = (r.region IS NULL)))`)

const ADDED_AT_CHECKOUT = Object.keys(COUNTRIES).filter(taxAddedAtCheckout).map(c => `'${c}'`).join(', ')
const INCLUDED = `COALESCE(NULLIF(lower(${setting(REGION_KEYS.pricesIncludeTax)}), ''),
      CASE WHEN (SELECT ${COUNTRY}) IN (${ADDED_AT_CHECKOUT}) THEN 'false' ELSE 'true' END) = 'true'`

export const PRICE_TAX_SQL = `(CASE
    WHEN (SELECT ${COUNTRY}) = 'IN' THEN COALESCE(p.gst_percentage, 0)
    WHEN ${setting(REGION_KEYS.taxRegime)} IS DISTINCT FROM 'simple' OR NOT ${INCLUDED} OR p.tax_class IN ('zero', 'exempt') THEN 0
    WHEN p.tax_class = 'reduced' AND ${STANDARD} IS NOT NULL THEN COALESCE(${REDUCED}, 0)
    ELSE COALESCE(${STANDARD}, 0) END)`

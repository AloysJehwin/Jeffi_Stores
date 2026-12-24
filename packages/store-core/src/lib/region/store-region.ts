// The store's region parser lives in @jeffi/i18n, so the Fastify services read it the same way; store code keeps
// importing it from here. No database, so client code can import it: the reader is store-region-server.
export { TAX_REGIMES, INDIA_REGION, REGION_KEYS, parseStoreRegion, defaultsForCountry, storeFinancialYear } from '@jeffi/i18n'
export type { TaxRegime, StoreRegion } from '@jeffi/i18n'

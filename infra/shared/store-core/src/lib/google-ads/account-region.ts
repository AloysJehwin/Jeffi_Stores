import { countryInfo } from '@jeffi/i18n'
import { INDIA_REGION, type StoreRegion } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

// An Ads account keeps the currency and clock it was opened in; Google reports them and the mirror holds them
// (ads_account). Until the first sync fills them in, the store's own stand in, so an Indian store reads as before.

type AccountRow = { currency_code?: string | null; time_zone?: string | null } | null | undefined

/** The store's region, India's when it can't be read. */
export const storeRegion = (): Promise<StoreRegion> => getStoreRegion().catch(() => INDIA_REGION)

export async function accountCurrency(acc: AccountRow): Promise<string> {
  return acc?.currency_code || (await storeRegion()).currency
}

export async function accountZone(acc: AccountRow): Promise<string> {
  return acc?.time_zone || (await storeRegion()).timeZone
}

/** The store's country calling code ('91'), for a customer's number saved without one. */
export async function storeCallingCode(): Promise<string | undefined> {
  return countryInfo((await storeRegion()).country)?.callingCode
}

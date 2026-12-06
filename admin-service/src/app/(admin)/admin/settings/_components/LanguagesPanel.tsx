import { getStoreLocales } from '@/lib/i18n/store-locales'
import StoreLanguagesClient from './StoreLanguagesClient'

/** Languages tab of the Settings hub: the store's default language and the ones its storefront offers. */
export default async function LanguagesPanel({ canWrite }: { canWrite: boolean }) {
  const { defaultLocale, enabled } = await getStoreLocales()
  return (
    <div className="p-4 sm:p-6">
      <StoreLanguagesClient defaultLocale={defaultLocale} enabled={enabled} canWrite={canWrite} />
    </div>
  )
}

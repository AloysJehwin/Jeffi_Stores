import ProductViewLoading from './_components/ProductViewLoading'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

export default async function Loading() {
  const india = (await getStoreRegion().catch(() => INDIA_REGION)).isIndia
  return <ProductViewLoading india={india} />
}

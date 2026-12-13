import { Suspense } from 'react'
import { getAllBrands, getAllCategories } from '@/lib/queries'
import { getSpecFilterFields } from '@/lib/catalog/product-attribute-filters'
import { productFields } from '@/lib/filters/fields/products'
import WarehousesTabs from './WarehousesTabs'
import Loading from './loading'

export const dynamic = 'force-dynamic'

export default async function WarehousesPage() {
  const [categories, brands, specFields] = await Promise.all([getAllCategories(), getAllBrands(), getSpecFilterFields()])
  const all: any[] = categories || []
  const categoryOptions = all
    .filter(c => !c.parent_category_id)
    .flatMap(cat => [{ value: cat.id, label: cat.name }, ...all.filter(c => c.parent_category_id === cat.id).map(sub => ({ value: sub.id, label: `- ${sub.name}` }))])
  // Dates stay off: the tabs share from / to with the Overview period.
  const fields = productFields(categoryOptions, (brands || []).map((b: any) => ({ value: b.id, label: b.name })), specFields).filter(f => f.type !== 'date-range')
  return (
    <div className="h-full flex flex-col">
      <Suspense fallback={<Loading />}>
        <WarehousesTabs productFields={fields} />
      </Suspense>
    </div>
  )
}

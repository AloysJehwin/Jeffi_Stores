import { Suspense } from 'react'
import WarehousesTabs from './WarehousesTabs'
import Loading from './loading'

export const dynamic = 'force-dynamic'

export default function WarehousesPage() {
  return (
    <div className="h-full flex flex-col">
      <Suspense fallback={<Loading />}>
        <WarehousesTabs />
      </Suspense>
    </div>
  )
}

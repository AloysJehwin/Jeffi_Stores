import type { ReactNode } from 'react'
import { notFound } from 'next/navigation'
import IntlProvider from '@/components/i18n/IntlProvider'
import { getStoreRegion } from '@/lib/region/store-region-server'

// Delhivery ships from India only: a store abroad gets a plain not-found, as Settings → Shipping does in India.
export default async function Layout({ children }: { children: ReactNode }) {
  if (!(await getStoreRegion()).isIndia) notFound()
  return <IntlProvider namespaces={['admin.commerce', 'admin.warehouses']}>{children}</IntlProvider>
}

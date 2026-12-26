import type { ReactNode } from 'react'
import { notFound } from 'next/navigation'
import IntlProvider from '@/components/i18n/IntlProvider'
import { getStoreRegion } from '@/lib/region/store-region-server'

// WhatsApp reaches Indian numbers only for now: a store abroad has no page for it.
export default async function Layout({ children }: { children: ReactNode }) {
  if (!(await getStoreRegion()).isIndia) notFound()
  return <IntlProvider namespaces={['admin.customers']}>{children}</IntlProvider>
}

import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'

export default function Layout({ children }: { children: ReactNode }) {
  // The form abroad also names the country's postcode and region (account) and its phone fields (admin.commerce).
  return <IntlProvider namespaces={['admin.warehouses', 'account.addressFormat', 'admin.commerce.warehouseAbroad']}>{children}</IntlProvider>
}

import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'

// The admin's browser set carries only admin.commerce.shared; the zones page reads admin.commerce.shippingZones.
export default function Layout({ children }: { children: ReactNode }) {
  return <IntlProvider namespaces={['admin.commerce']}>{children}</IntlProvider>
}

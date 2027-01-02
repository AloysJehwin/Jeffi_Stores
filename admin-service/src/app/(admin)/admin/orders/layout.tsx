import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'

export default function Layout({ children }: { children: ReactNode }) {
  return <IntlProvider namespaces={['admin.commerce', 'admin.warehouses', 'admin.packing', 'checkout.addons', 'checkout.speed', 'admin.marketing.marketplace.returns.badges']}>{children}</IntlProvider>
}

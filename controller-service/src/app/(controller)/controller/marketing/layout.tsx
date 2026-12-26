import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'

// Marketing for ecom (the platform's own accounts); Jeffi Stores' accounts stay in its admin panel. A coupon's form shows
// the portal's words for it.
export default function MarketingLayout({ children }: { children: ReactNode }) {
  return <IntlProvider namespaces={['controller.console', 'controller.marketing', 'admin.marketing', 'admin.customers.ai', 'admin.commerce.shared', 'controller.ecom.coupons']}>{children}</IntlProvider>
}

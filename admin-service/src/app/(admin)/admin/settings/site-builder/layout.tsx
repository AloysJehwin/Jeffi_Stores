import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'

// The preview draws the store's own parts.
export default function Layout({ children }: { children: ReactNode }) {
  return <IntlProvider namespaces={['storefront', 'checkout', 'account']}>{children}</IntlProvider>
}

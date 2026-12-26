import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'

export default function Layout({ children }: { children: ReactNode }) {
  return <IntlProvider namespaces={['admin.customers', 'admin.marketing.messaging']}>{children}</IntlProvider>
}

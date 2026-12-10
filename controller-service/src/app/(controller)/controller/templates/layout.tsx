import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'

export default function Layout({ children }: { children: ReactNode }) {
  return <IntlProvider namespaces={['controller.console', 'admin.customers', 'admin.marketing.waLibrary']}>{children}</IntlProvider>
}

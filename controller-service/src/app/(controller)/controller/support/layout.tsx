import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'

// The WhatsApp template form is the store admin's.
export default function Layout({ children }: { children: ReactNode }) {
  return <IntlProvider namespaces={['controller.console', 'admin.customers.support.templates']}>{children}</IntlProvider>
}

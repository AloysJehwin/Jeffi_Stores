import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'

export default function Layout({ children }: { children: ReactNode }) {
  // account.addressFormat: abroad the filters name the country's region.
  return <IntlProvider namespaces={['admin.commerce', 'account.addressFormat']}>{children}</IntlProvider>
}

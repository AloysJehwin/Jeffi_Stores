import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'

export default function Layout({ children }: { children: ReactNode }) {
  // account.addressFormat: abroad the form names the country's region and postcode.
  return <IntlProvider namespaces={['admin.commerce', 'account.addressFormat']}>{children}</IntlProvider>
}

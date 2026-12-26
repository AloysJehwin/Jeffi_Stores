import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'

// The address form's phone field.
export default function Layout({ children }: { children: ReactNode }) {
  return <IntlProvider namespaces={['auth.phone']}>{children}</IntlProvider>
}

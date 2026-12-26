import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'

// auth.phone: the address form's phone field names its country picker from it.
export default function CheckoutLayout({ children }: { children: ReactNode }) {
  return <IntlProvider namespaces={['checkout', 'auth.phone']}>{children}</IntlProvider>
}

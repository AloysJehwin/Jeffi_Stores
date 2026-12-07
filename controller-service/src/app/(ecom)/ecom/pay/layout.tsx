import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'
import SecureFrame from './SecureFrame'

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <IntlProvider namespaces={['controller.ecom', 'checkout.upi', 'checkout.pay']}>
      <SecureFrame>{children}</SecureFrame>
    </IntlProvider>
  )
}

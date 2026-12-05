import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'

export default function PayLayout({ children }: { children: ReactNode }) {
  return <IntlProvider namespaces={['checkout']}>{children}</IntlProvider>
}

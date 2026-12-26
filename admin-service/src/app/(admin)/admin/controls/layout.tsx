import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'

// The package types in the bulk change.
export default function Layout({ children }: { children: ReactNode }) {
  return <IntlProvider namespaces={['admin.commerce.productForm.packageTypes']}>{children}</IntlProvider>
}

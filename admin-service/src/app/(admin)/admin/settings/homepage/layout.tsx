import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'

// The section previews render storefront components.
export default function HomepageLayout({ children }: { children: ReactNode }) {
  return <IntlProvider namespaces={['storefront']}>{children}</IntlProvider>
}

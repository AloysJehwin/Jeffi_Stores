import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'

// The block editor's Google Docs buttons use the marketing words.
export default function SiteBuilderLayout({ children }: { children: ReactNode }) {
  return <IntlProvider namespaces={['admin.marketing']}>{children}</IntlProvider>
}

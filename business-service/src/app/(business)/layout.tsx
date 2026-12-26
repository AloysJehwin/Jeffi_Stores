import type { Metadata } from 'next'
import IntlProvider from '@/components/i18n/IntlProvider'
import { appIcons } from '@/lib/shared/app-icons'

// The business portal's own tab icon (its layout below is a client component, which can't export metadata).
export const metadata: Metadata = { icons: appIcons('business') }

export default function BusinessGroupLayout({ children }: { children: React.ReactNode }) {
  // Shared storefront components (product cards, filters, reviews) take their words from `storefront`.
  // data-storefront: the storefront's phone rules (16px fields so iOS doesn't zoom, full-width toasts) apply here too;
  // data-business: so do the apps' (no text under 11px).
  return (
    <IntlProvider namespaces={['storefront']}>
      <div data-storefront data-business style={{ display: 'contents' }}>{children}</div>
    </IntlProvider>
  )
}

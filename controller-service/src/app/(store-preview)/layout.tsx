import IntlProvider from '@/components/i18n/IntlProvider'

/** Opened on a phone, often on mobile data: only the texts these pages can show (the studio sends three times as many). */
export default function StorePreviewLayout({ children }: { children: React.ReactNode }) {
  return <IntlProvider namespaces={['storefront', 'checkout.optionDelivery', 'checkout.subscribeOption']}>{children}</IntlProvider>
}

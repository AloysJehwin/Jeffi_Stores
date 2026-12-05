import IntlProvider from '@/components/i18n/IntlProvider'

export default function StudioLayout({ children }: { children: React.ReactNode }) {
  return <IntlProvider namespaces={['controller.console', 'storefront', 'checkout', 'account']}>{children}</IntlProvider>
}

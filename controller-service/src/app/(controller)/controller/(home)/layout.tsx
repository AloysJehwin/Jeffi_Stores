import IntlProvider from '@/components/i18n/IntlProvider'

// Home draws the shared assistant, whose words live in admin.core; the other controller pages don't load it.
export default function HomeLayout({ children }: { children: React.ReactNode }) {
  return <IntlProvider namespaces={['controller.console', 'admin.core']}>{children}</IntlProvider>
}

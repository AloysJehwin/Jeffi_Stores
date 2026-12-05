import IntlProvider from '@/components/i18n/IntlProvider'

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <IntlProvider namespaces={['auth']}>{children}</IntlProvider>
}

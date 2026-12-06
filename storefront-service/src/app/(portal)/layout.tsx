import IntlProvider from '@/components/i18n/IntlProvider'

// The public forms and staff notes take their words from `portal`.
export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return <IntlProvider namespaces={['portal']}>{children}</IntlProvider>
}

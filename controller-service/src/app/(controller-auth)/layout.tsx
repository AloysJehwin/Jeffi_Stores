import IntlProvider from '@/components/i18n/IntlProvider'

export default function ControllerAuthLayout({ children }: { children: React.ReactNode }) {
  return <IntlProvider namespaces={['controller.console']}>{children}</IntlProvider>
}

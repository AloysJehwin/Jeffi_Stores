import IntlProvider from '@/components/i18n/IntlProvider'

export default function WorkflowsLayout({ children }: { children: React.ReactNode }) {
  return <IntlProvider namespaces={['controller.console', 'controller.workflows']}>{children}</IntlProvider>
}

import IntlProvider from '@/components/i18n/IntlProvider'
import AccountShell from './AccountShell'

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <IntlProvider namespaces={['account', 'checkout', 'auth']}>
      <AccountShell>{children}</AccountShell>
    </IntlProvider>
  )
}

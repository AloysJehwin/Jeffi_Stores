import type { ReactNode } from 'react'
import IntlProvider from '@/components/i18n/IntlProvider'

// The follow-up of an enquiry is a reminder like the tasks'.
export default function Layout({ children }: { children: ReactNode }) {
  return <IntlProvider namespaces={['admin.customers', 'admin.tasks.issue.reminders']}>{children}</IntlProvider>
}

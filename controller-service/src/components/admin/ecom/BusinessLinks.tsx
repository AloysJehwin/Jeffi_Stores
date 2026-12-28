import Link from 'next/link'
import { useTranslations } from 'next-intl'
import type { CustomerBusiness } from '@controller/lib/customers/types'

// A customer's businesses as links to their pages, each with what it runs (store, Showcase site, Messaging, Documents).
// i18n-keys: controller.console.tenantTabs.kyc.services.*
export default function BusinessLinks({ list, empty }: { list: CustomerBusiness[]; empty?: string }) {
  const t = useTranslations('controller.console')
  if (!list.length) return empty ? <span className="text-xs text-foreground-muted">{empty}</span> : null
  const kind = (s: string) => (t.has(`tenantTabs.kyc.services.${s}`) ? t(`tenantTabs.kyc.services.${s}`) : s)
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1">
      {list.map(b => (
        <Link key={b.id} href={`/tenants/${b.id}`} className="text-xs text-accent-600 hover:underline break-all">
          {b.name}
          <span className="text-foreground-muted"> · {b.services.map(kind).join(', ')}</span>
        </Link>
      ))}
    </span>
  )
}

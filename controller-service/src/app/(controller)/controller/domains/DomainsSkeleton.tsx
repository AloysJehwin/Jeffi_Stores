import { LoadingKpis, LoadingSection, LoadingTable } from '@/components/admin/kit/skeleton'

/** The page body's shape while the domains load; server-safe, shared with loading.tsx. */
export default function DomainsSkeleton() {
  return (
    <div className="space-y-4 min-w-0" aria-busy="true">
      <LoadingKpis labels={['Live domains', 'Yearly revenue', 'Yearly AWS cost', 'Renewals at risk']} />
      <LoadingTable columns={['Domain', 'Store', 'Status', 'Registered', 'Expires', 'Renewal', 'Auto-renew', 'AWS cost', 'Charged', 'Margin']} numeric={['AWS cost', 'Charged', 'Margin']} title="Bought domains" />
      <LoadingSection title="Pricing and renewal" lines={4} />
    </div>
  )
}

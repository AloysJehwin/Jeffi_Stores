import { LoadingSection, PageLoading } from '@/components/admin/kit/skeleton'

export default function Loading() {
  return (
    <PageLoading back="Support" actions={2}>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {['Health', 'Provisioning', 'Plan and billing', 'Wallet', 'KYC', 'Numbers'].map(t => (
          <LoadingSection key={t} title={t} lines={t === 'Provisioning' ? 6 : 4} />
        ))}
      </div>
    </PageLoading>
  )
}

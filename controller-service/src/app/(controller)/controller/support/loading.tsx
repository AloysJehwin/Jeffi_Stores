import { LifeBuoy } from 'lucide-react'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { Sk } from '@/components/admin/kit/skeleton'

export default function Loading() {
  return (
    <PageBody>
      <PageHeader title="Support" description="Store owners' conversations from WhatsApp, email and the Help chat." media={<LifeBuoy className="w-5 h-5 text-accent-500" />} />
      <Sk className="h-9 w-56" />
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(300px,360px)_1fr] rounded-xl border border-border-default bg-surface-elevated overflow-hidden h-[calc(100dvh-15rem)] min-h-[520px]">
        <div className="border-r border-border-default p-3 space-y-3">
          <Sk className="h-9 w-full" />
          <Sk className="h-7 w-3/4" />
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="space-y-1.5 py-1.5">
              <Sk className="h-4 w-2/3" />
              <Sk className="h-3 w-full" />
            </div>
          ))}
        </div>
        <div className="hidden lg:block p-4 space-y-3">
          <Sk className="h-6 w-1/3" />
          <Sk className="h-4 w-1/2" />
          <Sk className="h-16 w-2/3" />
          <Sk className="ml-auto h-16 w-1/2" />
        </div>
      </div>
    </PageBody>
  )
}

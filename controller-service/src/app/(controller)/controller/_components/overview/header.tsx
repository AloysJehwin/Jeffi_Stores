import { LayoutDashboard } from 'lucide-react'
import { PageIcon } from '@/components/admin/kit/page-icon'

export const HEADER_ICON = (
  <PageIcon>
    <LayoutDashboard className="h-5 w-5" aria-hidden />
  </PageIcon>
)

export const DESCRIPTION = 'The platform and its stores at a glance.'

export const GROUPS = {
  money: { title: 'Stores & money', hint: 'who signed up, what the platform billed, what stores loaded' },
  usage: { title: 'Usage & infrastructure', hint: 'messages, AI and where stores run' },
  activity: { title: 'Activity', hint: 'the latest movements and the busiest stores' },
}

import { LayoutDashboard } from 'lucide-react'

export const HEADER_ICON = (
  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-500/10 text-accent-600">
    <LayoutDashboard className="h-5 w-5" aria-hidden />
  </span>
)

export const DESCRIPTION = 'The platform and its stores at a glance.'

export const GROUPS = {
  money: { title: 'Stores & money', hint: 'who signed up, what the platform billed, what stores loaded' },
  usage: { title: 'Usage & infrastructure', hint: 'messages, AI and where stores run' },
  activity: { title: 'Activity', hint: 'the latest movements and the busiest stores' },
}

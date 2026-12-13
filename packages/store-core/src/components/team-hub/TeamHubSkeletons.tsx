import { MessagesSquare } from 'lucide-react'
import { Sk } from '@/components/admin/kit/skeleton'

// First-load shapes for the Team hub, shared by both apps' loading.tsx and by the panes while their own first
// fetch is in flight. Server-safe (no hooks).

const widths = ['w-3/4', 'w-1/2', 'w-2/3', 'w-5/6', 'w-2/5']

/** Conversation rows: avatar, name and time, last message. */
export function ChannelListSkeleton({ rows = 7 }: { rows?: number }) {
  return (
    <ul aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <li key={i} className="flex items-center gap-3 border-b border-border-default/40 px-3 py-2.5">
          <Sk className="h-11 w-11 shrink-0 rounded-full" />
          <span className="min-w-0 flex-1 space-y-2">
            <span className="flex items-center gap-2">
              <Sk className={`h-3.5 ${i % 2 ? 'w-1/2' : 'w-2/3'}`} />
              <Sk className="ml-auto h-3 w-10" />
            </span>
            <Sk className={`h-3 ${widths[i % widths.length]}`} />
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Message bubbles, alternating sides. */
export function MessageRowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <ul className="space-y-2 py-2" aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <li key={i} className={`flex ${i % 3 === 1 ? 'justify-end' : 'justify-start'}`}>
          <Sk className={`rounded-2xl ${i % 2 ? 'h-9 w-48' : 'h-14 w-64'} max-w-[70%]`} />
        </li>
      ))}
    </ul>
  )
}

/** The Google link block of the Meetings list. */
export function GoogleCardSkeleton() {
  return (
    <div className="mx-3 my-2.5 flex items-center gap-2 rounded-xl border border-border-default px-3 py-2.5" aria-hidden>
      <Sk className="h-7 w-7 shrink-0 rounded-full" />
      <span className="min-w-0 flex-1 space-y-1.5">
        <Sk className="h-3 w-16" />
        <Sk className="h-2.5 w-3/4" />
      </span>
      <Sk className="h-7 w-24 rounded-lg" />
    </div>
  )
}

/** Meeting rows: date leaf, title and when. */
export function MeetingRowsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <ul aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <li key={i} className="flex items-center gap-3 border-b border-border-default/40 px-3 py-2.5">
          <Sk className="h-11 w-11 shrink-0 rounded-xl" />
          <span className="min-w-0 flex-1 space-y-2">
            <Sk className={`h-3.5 ${i % 2 ? 'w-1/3' : 'w-1/2'}`} />
            <Sk className="h-3 w-2/3" />
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Member rows: avatar, name and presence. */
export function MemberRowsSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <ul aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <li key={i} className="flex items-center gap-3 border-b border-border-default/40 px-3 py-2.5">
          <Sk className="h-11 w-11 shrink-0 rounded-full" />
          <span className="min-w-0 flex-1 space-y-2">
            <Sk className={`h-3.5 ${i % 2 ? 'w-1/3' : 'w-1/2'}`} />
            <Sk className="h-3 w-1/4" />
          </span>
        </li>
      ))}
    </ul>
  )
}

/** The whole Team hub while the route loads: list pane beside the empty centre, like the chat apps. */
export function TeamHubAppSkeleton() {
  return (
    <div className="flex h-full min-h-0 overflow-hidden bg-surface-elevated" role="status" aria-busy="true" aria-label="Loading Team hub">
      <aside className="flex min-h-0 w-full shrink-0 flex-col border-r border-border-default lg:w-[300px] min-[1400px]:w-[340px]">
        <div className="flex h-14 shrink-0 items-center gap-3 border-b border-border-default px-3">
          <span className="min-w-0 flex-1 space-y-1.5">
            <Sk className="h-3.5 w-24" />
            <Sk className="h-3 w-16" />
          </span>
          <Sk className="h-8 w-8 rounded-full" />
          <Sk className="h-8 w-8 rounded-full" />
        </div>
        <div className="flex gap-1 border-b border-border-default px-3 py-2">
          <Sk className="h-7 w-20 rounded-lg" />
          <Sk className="h-7 w-20 rounded-lg" />
          <Sk className="h-7 w-20 rounded-lg" />
        </div>
        <div className="space-y-2 px-3 pb-2 pt-2.5">
          <Sk className="h-9 w-full rounded-lg" />
          <div className="flex gap-1.5">
            <Sk className="h-7 w-12 rounded-full" />
            <Sk className="h-7 w-16 rounded-full" />
            <Sk className="h-7 w-14 rounded-full" />
            <Sk className="h-7 w-16 rounded-full" />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden border-t border-border-default">
          <ChannelListSkeleton />
        </div>
      </aside>
      <section className="hidden min-w-0 flex-1 flex-col items-center justify-center gap-3 bg-surface-secondary lg:flex" aria-hidden>
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-surface-elevated text-foreground-muted">
          <MessagesSquare className="h-7 w-7" />
        </span>
        <Sk className="h-4 w-40" />
        <Sk className="h-3 w-56" />
      </section>
    </div>
  )
}

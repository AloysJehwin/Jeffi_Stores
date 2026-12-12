import { Sk } from '@/components/admin/kit/skeleton'

// First-load shapes for the Team hub tabs, shared by both apps' loading.tsx and by the components while their
// own first fetch is in flight. Server-safe (no hooks).

const card = 'rounded-xl border border-border-default bg-surface-elevated'
const widths = ['w-3/4', 'w-1/2', 'w-2/3', 'w-5/6', 'w-2/5']

/** Conversation rows: avatar, name and last message. */
export function ChannelListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <ul className="space-y-0.5" aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <li key={i} className="flex items-center gap-2 px-2 py-2">
          <Sk className="h-8 w-8 shrink-0 rounded-full" />
          <span className="min-w-0 flex-1 space-y-1.5">
            <Sk className={`h-3.5 ${i % 2 ? 'w-1/2' : 'w-2/3'}`} />
            <Sk className={`h-3 ${widths[i % widths.length]}`} />
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Messages of a conversation, as author line plus body lines. */
export function MessageRowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <ul className="space-y-3 p-1" aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <li key={i} className="space-y-1.5 px-2 py-1.5">
          <div className="flex items-center gap-2">
            <Sk className="h-3.5 w-24" />
            <Sk className="h-3 w-16" />
          </div>
          <Sk className={`h-3.5 ${widths[(i + 1) % widths.length]}`} />
          {i % 2 === 0 && <Sk className="h-3.5 w-1/3" />}
        </li>
      ))}
    </ul>
  )
}

/** The open conversation: title bar, message log, composer. */
export function ThreadSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <section className="flex h-full min-h-[24rem] flex-col gap-2" aria-hidden>
      <header className="flex items-center justify-between gap-2">
        <Sk className="h-4 w-40" />
        <Sk className="h-control w-28 rounded-lg" />
      </header>
      <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-border-default p-2">
        <MessageRowsSkeleton rows={rows} />
      </div>
      <Sk className="h-control w-full rounded-lg" />
    </section>
  )
}

/** Chat tab: channel column beside the thread. */
export function ChatSkeleton() {
  return (
    <div className="grid gap-3 md:grid-cols-[18rem_1fr]" role="status" aria-busy="true" aria-label="Loading chat">
      <div className="space-y-2">
        <div className="flex gap-2">
          <Sk className="h-control flex-1 rounded-lg" />
          <Sk className="h-control w-10 rounded-lg" />
        </div>
        <ChannelListSkeleton />
      </div>
      <div className="hidden md:block">
        <ThreadSkeleton />
      </div>
    </div>
  )
}

/** The Google connection card: title, hint, status row. */
export function GoogleCardSkeleton() {
  return (
    <div className={`space-y-3 p-4 sm:p-5 ${card}`} aria-hidden>
      <Sk className="h-4 w-24" />
      <Sk className="h-3 w-3/4" />
      <div className="flex flex-wrap items-center gap-2">
        <Sk className="h-4 w-40" />
        <Sk className="h-5 w-16 rounded-full" />
        <Sk className="h-5 w-20 rounded-full" />
      </div>
    </div>
  )
}

/** Meeting rows: title and when, a badge, a button. */
export function MeetingRowsSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <ul className="divide-y divide-border-default" aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <li key={i} className="flex flex-wrap items-center gap-2 py-2">
          <span className="min-w-0 flex-1 space-y-1.5">
            <Sk className={`h-3.5 ${i % 2 ? 'w-1/3' : 'w-1/2'}`} />
            <Sk className="h-3 w-2/3" />
          </span>
          <Sk className="h-5 w-28 rounded-full" />
          <Sk className="h-control w-16 rounded-lg" />
        </li>
      ))}
    </ul>
  )
}

/** Meetings tab: Google card over the upcoming list. */
export function MeetingsSkeleton() {
  return (
    <div className="space-y-3" role="status" aria-busy="true" aria-label="Loading meetings">
      <GoogleCardSkeleton />
      <div className={`p-4 sm:p-5 ${card}`}>
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">Upcoming meetings</h2>
          <Sk className="h-control w-28 rounded-lg" />
        </div>
        <MeetingRowsSkeleton />
      </div>
    </div>
  )
}

/** Member rows: avatar, name and email line, button. */
export function MemberRowsSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <ul className="divide-y divide-border-default rounded-lg border border-border-default" aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <li key={i} className="flex items-center gap-3 px-3 py-2">
          <Sk className="h-9 w-9 shrink-0 rounded-full" />
          <span className="min-w-0 flex-1 space-y-1.5">
            <Sk className={`h-3.5 ${i % 2 ? 'w-1/4' : 'w-1/3'}`} />
            <Sk className="h-3 w-1/2" />
          </span>
          <Sk className="h-control w-20 rounded-lg" />
        </li>
      ))}
    </ul>
  )
}

/** Members tab: search box over the directory. */
export function MembersSkeleton() {
  return (
    <div className="space-y-3" role="status" aria-busy="true" aria-label="Loading members">
      <Sk className="h-control w-full rounded-lg" />
      <MemberRowsSkeleton />
    </div>
  )
}

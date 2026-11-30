import { DashCard, DeltaChip, MetricList } from '@/components/admin/dashboard'
import { RankedBars } from '@/components/admin/kit/charts'
import { numStr, rs } from '@/components/admin/kit/format'
import type { HomeUsage } from '@controller/lib/overviews/controller-home'
import { asPct, capabilityLabel, channelLabel } from './palette'
import { SectionLink } from './SectionLink'

/** Messages by channel: what stores and API workspaces were billed for, plus the flagship's own sends. */
export function MessagingCard({ usage }: { usage: HomeUsage }) {
  const m = usage.messages
  return (
    <DashCard className="h-full" title="Messages sent" hint="by channel, every store" action={<SectionLink href="/pricing?tab=message-pricing" label="Message prices" />}>
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-[28px] font-semibold leading-9 tabular-nums text-foreground">{numStr(m.total.cur)}</span>
        <DeltaChip value={asPct(m.total.delta)} />
      </p>
      <p className="mt-0.5 text-[11px] text-foreground-muted">
        Stores {numStr(m.sources.stores)} · API workspaces {numStr(m.sources.api)} · Flagship {numStr(m.sources.flagship)}
      </p>
      {m.channels.length === 0 ? (
        <p className="py-6 text-center text-xs text-foreground-muted">No messages in this period.</p>
      ) : (
        <MetricList
          className="mt-2"
          metrics={m.channels.map(c => ({
            label: channelLabel(c.channel),
            hint: [c.stores && `${numStr(c.stores)} stores`, c.api && `${numStr(c.api)} API`, c.flagship && `${numStr(c.flagship)} flagship`].filter(Boolean).join(' · ') || 'none this period',
            value: numStr(c.total),
            delta: asPct(c.delta),
          }))}
        />
      )}
    </DashCard>
  )
}

/** AI: store calls billed to wallets, and the platform's own calls at provider cost. */
export function AiCard({ usage }: { usage: HomeUsage }) {
  const a = usage.ai
  return (
    <DashCard className="h-full" title="AI usage" hint="through the AI gateway" action={<SectionLink href="/pricing?tab=ai" label="AI prices" />}>
      <MetricList
        metrics={[
          { label: 'Store AI calls', hint: `${numStr(a.store_count)} ${a.store_count === 1 ? 'store' : 'stores'}`, value: numStr(a.store_calls.cur), delta: asPct(a.store_calls.delta) },
          { label: 'Billed to stores', value: rs(a.billed.cur), delta: asPct(a.billed.delta) },
          { label: 'Platform AI calls', hint: 'the flagship and platform features', value: numStr(a.platform_calls.cur), delta: asPct(a.platform_calls.delta) },
          {
            label: 'Platform provider cost',
            hint: a.platform_errors ? `${numStr(a.platform_errors)} failed calls` : undefined,
            value: rs(a.platform_cost.cur),
            delta: asPct(a.platform_cost.delta),
            invertDelta: true,
          },
        ]}
      />
      {a.by_capability.length > 0 && (
        <div className="mt-3 border-t border-border-default pt-3">
          <p className="mb-2 text-[11px] font-medium text-foreground-muted">Platform calls by capability</p>
          <RankedBars items={a.by_capability.map(c => ({ name: capabilityLabel(c.capability), value: c.calls, sub: `${numStr(c.calls)} · ${rs(c.cost)}` }))} barClass="bg-primary-500" />
        </div>
      )}
    </DashCard>
  )
}

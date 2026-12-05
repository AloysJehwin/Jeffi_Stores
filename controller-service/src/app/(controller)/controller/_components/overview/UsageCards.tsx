import { useTranslations } from 'next-intl'
import { DashCard, DeltaChip, MetricList } from '@/components/admin/dashboard'
import { RankedBars } from '@/components/admin/kit/charts'
import { numStr, rs } from '@/components/admin/kit/format'
import type { HomeUsage } from '@controller/lib/overviews/controller-home'
import { asPct, capabilityLabel, channelLabel } from './palette'
import { SectionLink } from './SectionLink'
import type { Translate } from '@controller/components/controller/infrastructure/format'

// SMS, WhatsApp and RCS stay as they are; the rest are words.
// i18n-keys: controller.console.overview.channels.*
// i18n-keys: controller.console.overview.capabilities.*
const channelText = (t: Translate, ch: string) => (t.has(`overview.channels.${ch}`) ? t(`overview.channels.${ch}`) : channelLabel(ch))
const capabilityText = (t: Translate, c: string) => (t.has(`overview.capabilities.${c}`) ? t(`overview.capabilities.${c}`) : capabilityLabel(c))

/** Messages by channel: what stores and API workspaces were billed for, plus the flagship's own sends. */
export function MessagingCard({ usage }: { usage: HomeUsage }) {
  const t = useTranslations('controller.console')
  const m = usage.messages
  return (
    <DashCard className="h-full" title={t('overview.cards.messagesSent')} hint={t('overview.messages.hint')} action={<SectionLink href="/pricing?tab=message-pricing" label={t('overview.messages.prices')} />}>
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-[28px] font-semibold leading-9 tabular-nums text-foreground">{numStr(m.total.cur)}</span>
        <DeltaChip value={asPct(m.total.delta)} />
      </p>
      <p className="mt-0.5 text-[11px] text-foreground-muted">
        {t('overview.messages.sources', { stores: numStr(m.sources.stores), api: numStr(m.sources.api), flagship: numStr(m.sources.flagship) })}
      </p>
      {m.channels.length === 0 ? (
        <p className="py-6 text-center text-xs text-foreground-muted">{t('overview.messages.empty')}</p>
      ) : (
        <MetricList
          className="mt-2"
          metrics={m.channels.map(c => ({
            label: channelText(t, c.channel),
            hint: [c.stores && t('overview.messages.stores', { count: numStr(c.stores) }), c.api && t('overview.messages.api', { count: numStr(c.api) }), c.flagship && t('overview.messages.flagship', { count: numStr(c.flagship) })].filter(Boolean).join(' · ') || t('overview.messages.none'),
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
  const t = useTranslations('controller.console')
  const a = usage.ai
  return (
    <DashCard className="h-full" title={t('overview.cards.aiUsage')} hint={t('overview.ai.hint')} action={<SectionLink href="/pricing?tab=ai" label={t('overview.ai.prices')} />}>
      <MetricList
        metrics={[
          { label: t('overview.ai.storeCalls'), hint: t('overview.ai.storeCount', { n: a.store_count, count: numStr(a.store_count) }), value: numStr(a.store_calls.cur), delta: asPct(a.store_calls.delta) },
          { label: t('overview.ai.billed'), value: rs(a.billed.cur), delta: asPct(a.billed.delta) },
          { label: t('overview.ai.platformCalls'), hint: t('overview.ai.platformHint'), value: numStr(a.platform_calls.cur), delta: asPct(a.platform_calls.delta) },
          {
            label: t('overview.ai.platformCost'),
            hint: a.platform_errors ? t('overview.ai.failed', { count: numStr(a.platform_errors) }) : undefined,
            value: rs(a.platform_cost.cur),
            delta: asPct(a.platform_cost.delta),
            invertDelta: true,
          },
        ]}
      />
      {a.by_capability.length > 0 && (
        <div className="mt-3 border-t border-border-default pt-3">
          <p className="mb-2 text-[11px] font-medium text-foreground-muted">{t('overview.ai.byCapability')}</p>
          <RankedBars items={a.by_capability.map(c => ({ name: capabilityText(t, c.capability), value: c.calls, sub: `${numStr(c.calls)} · ${rs(c.cost)}` }))} barClass="bg-primary-500" />
        </div>
      )}
    </DashCard>
  )
}

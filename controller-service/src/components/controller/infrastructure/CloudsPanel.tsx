import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Cloud } from 'lucide-react'
import { Card, Field, Fields } from '@/components/admin/kit/layout'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { badgeCls, type Tone } from '@/components/admin/kit/tones'
import type { CloudView } from '@controller/lib/infrastructure/load'
import { FlagshipBadge } from '@controller/components/admin/ecom/cells'
import { inrWhole, type Translate } from './format'

// i18n-keys: controller.console.infrastructure.status.*
const STATUS: Record<CloudView['status'], { key: string; tone: Tone }> = {
  healthy: { key: 'healthy', tone: 'green' },
  degraded: { key: 'degraded', tone: 'amber' },
  no_nodes: { key: 'noNodes', tone: 'muted' },
  unknown: { key: 'unknown', tone: 'muted' },
}

// Sentences lib/infrastructure/load composes; anything not recognised shows as written.
// i18n-keys: controller.console.infrastructure.clouds.lib.*
const LIB_TEXT: [RegExp, string][] = [
  [/^Account$/, 'account'],
  [/^Subscription$/, 'subscription'],
  [/^Store servers and the tenant edge; Route 53, CloudFront, S3, SES and ECR$/, 'runsAws'],
  [/^Platform core, flagship Postgres and Key Vault$/, 'runsAzure'],
  [/^Cluster not connected$/, 'notConnected'],
  [/^No nodes in the cluster$/, 'noNodes'],
  [/^Its node is ready$/, 'oneReady'],
  [/^All (?<total>\d+) nodes ready$/, 'allReady'],
  [/^(?<down>\d+) of (?<total>\d+) nodes not ready$/, 'someDown'],
  [/^No Azure cost data in the database$/, 'noAzureCost'],
  [/^No store has priced compute yet$/, 'noPriced'],
  [/^Estimate for 1 store's servers at list price; excludes the edge, S3, Route 53 and SES$/, 'estimateOne'],
  [/^Estimate for (?<count>\d+) stores' servers at list price; excludes the edge, S3, Route 53 and SES$/, 'estimateMany'],
  [/^Billed so far this month, through (?<day>.+); the whole subscription \(Cost Management, actual cost\)$/, 'billed'],
]

function libText(t: Translate, text: string): string {
  for (const [pattern, key] of LIB_TEXT) {
    const m = text.match(pattern)
    if (m) return t(`infrastructure.clouds.lib.${key}`, m.groups)
  }
  return text
}

/** One card per cloud: account, regions, node health, stores and month-to-date cost where the DB has it. */
export default function CloudsPanel({ clouds }: { clouds: CloudView[] }) {
  const t = useTranslations('controller.console')
  return (
    <WidgetArea area="console.infrastructure.clouds" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      {clouds.map(c => (
        <Card
          key={c.id}
          title={
            <span className="inline-flex items-center gap-2">
              <Cloud className="h-4 w-4 text-accent-500" />
              {c.label}
            </span>
          }
          action={<span className={badgeCls(STATUS[c.status].tone)}>{t(`infrastructure.status.${STATUS[c.status].key}`)}</span>}
        >
          <p className="mb-4 text-sm text-foreground-muted">{libText(t, c.runs)}</p>
          <Fields cols={2}>
            <Field label={libText(t, c.account.label)} value={c.account.value ?? <span className="text-foreground-muted">{t('infrastructure.clouds.notRecorded')}</span>} mono={!!c.account.value} copy={c.account.value ?? undefined} />
            <Field label={t('infrastructure.clouds.regions')} value={c.regions.length ? c.regions.join(', ') : '—'} />
            <Field label={t('infrastructure.clouds.nodes')} value={c.nodes ? t('infrastructure.clouds.nodesReady', { ready: c.nodes.ready, total: c.nodes.total }) : '—'} hint={libText(t, c.statusNote)} />
            <Field
              label={t('infrastructure.clouds.stores')}
              value={
                c.stores ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Link href={`/infrastructure?tab=stores`} className="text-accent-600 hover:underline max-md:relative max-md:hit-44">
                      {c.stores}
                    </Link>
                    {c.flagship && <FlagshipBadge />}
                  </span>
                ) : (
                  '0'
                )
              }
            />
            <Field label={t('infrastructure.clouds.costThisMonth')} value={c.mtd.inr == null ? '—' : inrWhole(c.mtd.inr)} hint={libText(t, c.mtd.note)} span={2} />
          </Fields>
        </Card>
      ))}
    </WidgetArea>
  )
}

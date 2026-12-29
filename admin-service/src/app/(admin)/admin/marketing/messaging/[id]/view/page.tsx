import { recordId } from '@/lib/admin/record-id'
import { notFound } from 'next/navigation'
import ShareMenu from '@/components/admin/share/ShareMenu'
import { getLocale, getTranslations } from 'next-intl/server'
import { formatNumber } from '@jeffi/i18n'
import { queryOne, queryMany, queryCount } from '@/lib/shared/db'
import { EMBEDDED_PAGE_SIZE } from '@/components/admin/kit/page-size'
import DeliveryLogPager from './DeliveryLogPager'
import DispatchCampaignButton from '@/components/admin/DispatchCampaignButton'
import AutoRefresh from '@/components/admin/AutoRefresh'
import Tooltip from '@/components/ui/Tooltip'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { TONE_CLS, type Tone } from '@/components/admin/kit/tones'
import { Card, DetailHeader, Field, Fields, Kpi, ListBusy, PageBody, badgeCls } from '@/components/admin/kit'
import { campaignPushReport } from '@/lib/push/broadcast'
import { pushReady } from '@/lib/push/send'
import { ChangeLog } from '@/components/admin/change-log'
import RecordTabs from '@/components/admin/translations/RecordTabs'
import TranslationsPanel from '@/components/admin/translations/TranslationsPanel'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { getStoreFormatters } from '@/lib/i18n/store-formatters'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const TEMPLATE_KEYS = ['review_form_share', 'promotion', 'event', 'announcement', 'custom']

type T = Awaited<ReturnType<typeof getTranslations>>

// i18n-keys: admin.marketing.messaging.template.*
const channelLabel = (
  c: { template_key: string; channels?: Record<string, { slug?: string; title?: string }> | null },
  t: T
) =>
  c.template_key === 'library'
    ? Object.entries(c.channels ?? {})
        .map(([k, v]) =>
          k === 'push'
            ? t('messaging.channelSummary.push', { title: v.title || '—' })
            : t('messaging.channelSummary.item', {
                channel: t(`messaging.channels.${k === 'sms' || k === 'whatsapp' ? k : 'email'}`),
                template: v.slug || t('messaging.channelSummary.writtenHere'),
              })
        )
        .join(' · ') || t('messaging.channelSummary.none')
    : TEMPLATE_KEYS.includes(c.template_key)
      ? t(`messaging.template.${c.template_key}`)
      : c.template_key

const STATUS_TONE: Record<string, Tone> = { sent: 'green', failed: 'red', skipped: 'muted', deferred: 'blue', queued: 'amber', sending: 'amber' }
const SKIP_CODES = new Set([
  'frequency_cap', 'quiet_hours', 'opted_out', 'push_disabled', 'device_disabled', 'device_removed', 'device_signed_out', 'device_signed_in',
])

const STATUS_STYLES: Record<string, string> = {
  draft: TONE_CLS.muted,
  scheduled: TONE_CLS.blue,
  sending: TONE_CLS.amber,
  sent: TONE_CLS.green,
  failed: TONE_CLS.red,
}

interface Campaign {
  id: string
  title: string
  template_key: string
  channels?: Record<string, { slug?: string; title?: string }> | null
  subject: string
  template_data: Record<string, string>
  audience_type: string
  audience_filter: Record<string, unknown>
  recipient_count: number | null
  status: string
  scheduled_at: string | null
  sent_at: string | null
  created_at: string
}

interface LogRow {
  email: string | null
  channel: string
  to_address: string | null
  status: string
  error: string | null
  sent_at: string
  push_device_id: string | null
  send_after: string | null
}

export default async function CampaignDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ logPage?: string; back?: string }>
}) {
  const id = recordId((await params).id)
  const resolvedSearchParams = await searchParams
  const host = await getHost()
  const campaign = await queryOne<Campaign>('SELECT * FROM email_campaigns WHERE id = $1', [id])
  if (!campaign) notFound()
  const t = await getTranslations('admin.marketing')
  const sf = await getStoreFormatters()
  const locale = await getLocale()

  const back = resolvedSearchParams?.back
  const backUrl = back && back.startsWith('/admin/marketing/messaging') ? back : '/admin/marketing/messaging'

  const logPage = Math.max(1, parseInt(resolvedSearchParams.logPage || '1', 10))
  const logPageSize = EMBEDDED_PAGE_SIZE

  const [logs, logTotal, counts, push, latest] = await Promise.all([
    queryMany<LogRow>(
      'SELECT email, channel, to_address, status, error, sent_at, push_device_id, send_after FROM email_campaign_logs WHERE campaign_id = $1 ORDER BY sent_at DESC LIMIT $2 OFFSET $3',
      [id, logPageSize, (logPage - 1) * logPageSize]
    ),
    queryCount('SELECT COUNT(*) FROM email_campaign_logs WHERE campaign_id = $1', [id]),
    queryOne<{ sent: string; failed: string; skipped: string; pending: string }>(
      `SELECT count(*) FILTER (WHERE status = 'sent')::text AS sent, count(*) FILTER (WHERE status = 'failed')::text AS failed,
              count(*) FILTER (WHERE status = 'skipped')::text AS skipped,
              count(*) FILTER (WHERE status IN ('queued', 'sending'))::text AS pending
         FROM email_campaign_logs WHERE campaign_id = $1`,
      [id]
    ),
    campaignPushReport(id).catch(() => null),
    // Page-independent: the latest failure and any SMS/WhatsApp still settling.
    queryOne<{ error: string | null; recent: boolean }>(
      `SELECT (SELECT error FROM email_campaign_logs WHERE campaign_id = $1 AND status = 'failed' AND error IS NOT NULL ORDER BY sent_at DESC LIMIT 1) AS error,
              EXISTS (SELECT 1 FROM email_campaign_logs WHERE campaign_id = $1 AND status = 'sent' AND channel <> 'email' AND sent_at > now() - interval '10 minutes') AS recent`,
      [id]
    ),
  ])

  const sentCount = Number(counts?.sent ?? 0)
  const failedCount = Number(counts?.failed ?? 0)
  const skippedCount = Number(counts?.skipped ?? 0)
  const campaignError = latest?.error ?? null
  // SMS/WhatsApp outcomes land after the send — keep refreshing for 10 minutes; pushes while queued.
  const awaiting =
    campaign.status === 'sending' ||
    Number(counts?.pending ?? 0) > 0 ||
    !!latest?.recent
  const when = (v: string) => sf.date(v, { dateStyle: 'short', timeStyle: 'short' })
  const medium = (v: string) => sf.date(v, { dateStyle: 'medium', timeStyle: 'short' })
  // i18n-keys: admin.marketing.messaging.view.skipReason.*
  const skipLabel = (code: string) => (SKIP_CODES.has(code) ? t(`messaging.view.skipReason.${code}`) : code)
  // i18n-keys: admin.marketing.messaging.audienceCode.*
  const audience = t.has(`messaging.audienceCode.${campaign.audience_type}`)
    ? t(`messaging.audienceCode.${campaign.audience_type}`)
    : campaign.audience_type.replace(/_/g, ' ')
  // i18n-keys: admin.marketing.messaging.view.logStatus.*
  const logStatus = (s: string) => (t.has(`messaging.view.logStatus.${s}`) ? t(`messaging.view.logStatus.${s}`) : s)

  return (
    <PageBody>
      <AutoRefresh active={awaiting} />
      <DetailHeader
        back={{ href: ap(backUrl, host), label: t('messaging.title') }}
        title={campaign.title}
        subtitle={campaign.subject}
        status={(() => {
          const badge = (
            <span
              className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium capitalize ${STATUS_STYLES[campaign.status] || 'bg-surface-secondary text-foreground-muted'}`}
            >
              {/* i18n-keys: admin.marketing.messaging.status.* */}
              {t.has(`messaging.status.${campaign.status}`) ? t(`messaging.status.${campaign.status}`) : campaign.status}
            </span>
          )
          return campaignError ? <Tooltip content={campaignError}>{badge}</Tooltip> : badge
        })()}
        actions={
          <>
            <ShareMenu title={campaign.title} task />
            {(campaign.status === 'draft' || campaign.status === 'scheduled') && (
              <DispatchCampaignButton
                message={{ id: campaign.id, title: campaign.title, template_key: campaign.template_key, channels: campaign.channels }}
              />
            )}
          </>
        }
      />

      <RecordTabs
        translations={['draft', 'scheduled', 'sending'].includes(campaign.status) && <TranslationsPanel entity="broadcast" id={id} />}
      >
        <WidgetArea area="marketing.messaging.detail.kpis">
          {[
            {
              id: 'channel',
              label: campaign.template_key === 'library' ? t('messaging.columns.channels') : t('messaging.columns.template'),
              value: channelLabel(campaign, t),
            },
            {
              id: 'audience',
              label: t('messaging.columns.audience'),
              value: audience.charAt(0).toLocaleUpperCase(locale) + audience.slice(1),
            },
            { id: 'recipients', label: t('messaging.columns.recipients'), value: campaign.recipient_count ?? '—' },
            {
              id: 'when',
              label: campaign.sent_at ? t('messaging.status.sent') : campaign.scheduled_at ? t('messaging.status.scheduled') : t('messaging.columns.created'),
              value: campaign.sent_at
                ? medium(campaign.sent_at)
                : campaign.scheduled_at
                  ? medium(campaign.scheduled_at)
                  : sf.date(campaign.created_at, { day: 'numeric', month: 'numeric', year: 'numeric' }),
            },
          ].map(stat => (
            <Kpi key={stat.id} label={stat.label} value={String(stat.value)} />
          ))}
        </WidgetArea>

        {push && (
          <Card
            title={t('messaging.channels.push')}
            hint={t('messaging.view.pushHint')}
          >
            {!pushReady() && (
              <p className={`mb-3 rounded-lg px-3 py-2 text-xs ${TONE_CLS.amber}`}>
                {t('messaging.view.pushNotReady')}
              </p>
            )}
            <WidgetArea area="marketing.messaging.detail.kpis_2">
              <Kpi label={t('messaging.columns.sent')} value={formatNumber(push.sent)} sub={push.signedOut ? t('messaging.view.signedOutInstalls', { shown: formatNumber(push.signedOut) }) : undefined} />
              <Kpi label={t('messaging.columns.failed')} value={formatNumber(push.failed)} />
              <Kpi
                label={t('messaging.view.skipped')}
                value={formatNumber(push.skipped)}
                sub={push.capped ? t('messaging.view.overLimit', { shown: formatNumber(push.capped) }) : undefined}
              />
              <Kpi label={t('messaging.view.waiting')} value={formatNumber(push.waiting)} sub={t('messaging.view.waitingSub')} />
              <Kpi label={t('messaging.view.opened')} value={formatNumber(push.opened)} />
              <Kpi label={t('messaging.view.converted')} value={formatNumber(push.converted)} sub={t('messaging.view.convertedSub')} highlight />
            </WidgetArea>
          </Card>
        )}

        {Object.keys(campaign.template_data).length > 0 && (
          <Card title={t('messaging.view.templateData')}>
            <Fields>
              {Object.entries(campaign.template_data).map(([k, v]) => (
                <Field
                  key={k}
                  label={<span className="capitalize">{k.replace(/([A-Z])/g, ' $1')}</span>}
                  value={<span className="break-all">{v}</span>}
                />
              ))}
            </Fields>
          </Card>
        )}

        {logTotal > 0 && (
          <div>
            <Card
              title={t('messaging.view.deliveryLog')}
              flush
              action={
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  <span className="font-medium text-green-600 dark:text-green-400">{t('messaging.view.sentCount', { count: sentCount })}</span>
                  {failedCount > 0 && <span className="font-medium text-red-500">{t('messaging.view.failedCount', { count: failedCount })}</span>}
                  {skippedCount > 0 && <span className="font-medium text-foreground-muted">{t('messaging.view.skippedCount', { count: skippedCount })}</span>}
                </div>
              }
            >
              <ListBusy>
              <div className="overflow-x-auto">
                <table className="table-stack w-full text-sm">
                  <thead>
                    <tr className="border-y border-border-default bg-surface-secondary/50 text-xs text-foreground-muted">
                      {[t('messaging.columns.recipient'), t('messaging.columns.status'), t('messaging.columns.sentAt'), t('messaging.columns.detail')].map(h => (
                        <th key={h} className="px-4 sm:px-5 py-2.5 text-start font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {logs.map((l, i) => (
                      <tr
                        key={i}
                        className="border-b border-border-default/60 last:border-0 hover:bg-surface-secondary/40"
                      >
                        <td className="px-4 sm:px-5 py-2.5 text-foreground-secondary [overflow-wrap:anywhere]">
                          {l.to_address || l.email || (l.channel === 'push' ? t('messaging.view.signedOutInstall') : '—')}
                          {l.channel !== 'email' && (
                            <span className="ms-1.5 text-[10px] uppercase text-foreground-muted">{l.channel}</span>
                          )}
                        </td>
                        <td data-label={t('messaging.columns.status')} className="px-4 sm:px-5 py-2.5">
                          <span className={badgeCls(STATUS_TONE[l.status] ?? 'red')}>{logStatus(l.status)}</span>
                        </td>
                        <td data-label={t('messaging.columns.sentAt')} className="px-4 sm:px-5 py-2.5 text-xs text-foreground-secondary">{when(l.sent_at)}</td>
                        <td data-label={t('messaging.columns.detail')} className={`px-4 sm:px-5 py-2.5 text-xs ${l.status === 'failed' ? 'text-red-500' : 'text-foreground-muted'}`}>
                          {l.status === 'deferred' && l.send_after ? (
                            t('messaging.view.quietHoursSends', { when: when(l.send_after) })
                          ) : l.error ? (
                            <Tooltip content={skipLabel(l.error)}>
                              <span className="inline-block max-w-[24ch] truncate align-bottom">{skipLabel(l.error)}</span>
                            </Tooltip>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </ListBusy>
              <DeliveryLogPager page={logPage} total={logTotal} />
            </Card>
          </div>
        )}
      </RecordTabs>

      <ChangeLog kind="email_campaign" id={id} />
    </PageBody>
  )
}

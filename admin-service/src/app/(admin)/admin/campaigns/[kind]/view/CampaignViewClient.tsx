'use client'

import ShareMenu from '@/components/admin/share/ShareMenu'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Pencil } from 'lucide-react'
import { ap } from '@/lib/shared/admin-path'
import { badgeCls } from '@/components/admin/kit/tones'
import { useHasScope } from '@/contexts/AdminScopesContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { useMessagingChannels } from '@/hooks/useStoreFlags'
import { renderTemplate as renderVars, sampleVariableMap } from '@/lib/templates/variables-shared'
import { renderLayoutPreview, EMAIL_LAYOUT_OPTIONS } from '@/lib/templates/email-layouts'
import { renderBlocks, type EmailBlock } from '@/lib/templates/blocks'
import { campaignSupportsWhatsApp } from '@/lib/campaigns/whatsapp-kinds'
import { templateAbroad } from '@/lib/campaigns/kind-variables'
import { WhatsAppPreview } from '@/components/admin/campaigns/WhatsAppTemplateEditor'
import { PushPreview } from '@/components/admin/campaigns/PushEditor'
import { campaignSupportsPush, scenarioPushCopy } from '@/lib/campaigns/push-kinds'
import { CampaignViewLoading } from '../CampaignLoading'
import { ViewDraftLink } from '@/components/admin/kit/draft-lock'
import {
  type CampaignRow,
  getChannels,
  ChannelChip,
  CampaignStatsGrid,
  CampaignPushStats,
  type CampaignMetric,
} from '@admin/app/(admin)/admin/campaigns/_components/campaign-presentation'
import {
  EligibleRecipientsPanel,
  RecentSendsPanel,
  WhatsAppLogPanel,
  type RecentSend,
  type WhatsAppLog,
  CampaignRecipientsDialog,
} from '@admin/app/(admin)/admin/campaigns/[kind]/_components/CampaignOpsPanels'
import { startCampaignDraft } from './actions'
import { ChangeLog } from '@/components/admin/change-log'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'

// Same sample values the editor preview uses, so the view mirrors what a recipient sees.
const SAMPLE_VARS: Record<string, string | number> = {
  firstName: 'Sample',
  productName: 'Sample Product',
  productImageUrl: 'https://placehold.co/280x280/e07b3f/ffffff?text=Product',
  itemsHtml: '',
  productCard: '',
  couponCode: 'SAVE10',
  discountPercent: 10,
  orderNumber: 'TEST-12345',
  ctaUrl: '#',
  productUrl: '#',
}

interface ViewCampaign extends CampaignRow {
  description: string | null
  subject_template: string
  body_template: string
  template_layout?: string | null
  template_mode?: string | null
  blocks?: EmailBlock[] | null
  sms_template?: string | null
  sms_template_slug?: string | null
  wa_template_sid?: string | null
  wa_template_slug?: string | null
  wa_variables?: Record<string, string> | null
  wa_header_image_url?: string | null
  parameters?: Record<string, unknown> | null
  scenario_kind?: string | null
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 border-b border-border-default last:border-0">
      <span className="text-xs font-medium text-foreground-muted shrink-0">{label}</span>
      <span className="text-sm text-foreground text-end break-words min-w-0">{value}</span>
    </div>
  )
}

export default function CampaignViewClient({
  kind,
  hasDraftInitial = false,
  heldDraft,
}: {
  kind: string
  hasDraftInitial?: boolean
  /** Another admin holds the draft: open it read-only instead of starting one. */
  heldDraft?: { ownerName: string; href: string } | null
}) {
  const t = useTranslations('admin.customers')
  const sf = useStoreFormatters()
  const india = useStoreIsIndia()
  const country = useStoreConfig().region?.country
  const canWrite = useHasScope('campaigns:write')
  const msg = useMessagingChannels()
  const [c, setC] = useState<ViewCampaign | null>(null)
  const [recentSends, setRecentSends] = useState<RecentSend[]>([])
  const [sendsTotal, setSendsTotal] = useState(0)
  const [whatsappLogs, setWhatsappLogs] = useState<WhatsAppLog[]>([])
  // The performance number whose customers are open in a dialog.
  const [openMetric, setOpenMetric] = useState<{ metric: CampaignMetric; label: string } | null>(null)
  const [smsLibraryBody, setSmsLibraryBody] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Server-side seed; refreshed from the API payload once it lands.
  const [hasDraft, setHasDraft] = useState(hasDraftInitial)

  const load = async (quiet = false) => {
    try {
      const res = await fetch(`/api/admin/campaigns/${kind}`, { credentials: 'include' })
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.error || `HTTP ${res.status}`)
      const data = await res.json()
      setC(data.campaign)
      setRecentSends(data.recentSends || [])
      setSendsTotal(data.total || 0)
      setWhatsappLogs(data.whatsappLogs || [])
      // Keep the badge/Edit variant in step with the live draft state even after the user
      // publishes-and-returns within the same mount.
      const df = data.campaign?.draft_fields
      setHasDraft(!!df && typeof df === 'object' && Object.keys(df).length > 0)
    } catch (e: any) {
      if (!quiet) setError(e?.message || t('campaigns.view.loadFailed'))
    } finally {
      if (!quiet) setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind])
  useLiveRefresh(() => void load(true))

  // SMS body can come from a linked library template (slug) instead of an inline template.
  useEffect(() => {
    const slug = c?.sms_template_slug
    if (!slug) {
      setSmsLibraryBody(null)
      return
    }
    fetch(`/api/admin/messaging-templates/sms/${encodeURIComponent(slug)}`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(a => setSmsLibraryBody(a?.current_version?.body ?? null))
      .catch(() => {})
  }, [c?.sms_template_slug])

  if (loading) return <CampaignViewLoading />
  if (error || !c) return <div className="[overflow-wrap:anywhere] p-6 text-sm text-red-600">{error || t('campaigns.view.notFound')}</div>

  const vars = { ...sampleVariableMap(undefined, country), ...SAMPLE_VARS }
  const own = (template: string) => (india ? template : templateAbroad(template))
  const bodySource = c.template_mode === 'blocks' && c.blocks?.length ? renderBlocks(c.blocks) : c.body_template
  const previewSubject = renderVars(own(c.subject_template), vars)
  const previewDoc = renderVars(renderLayoutPreview(c.template_layout, renderVars(own(bodySource), vars)), vars)
  // SMS preview: linked library template wins, else the inline template.
  const smsSource = c.sms_template?.trim() || smsLibraryBody || ''
  const smsEnabled = msg.sms && (!!c.parameters?.smsEnabled || !!c.sms_template?.trim())
  const smsPreview = smsEnabled && smsSource ? renderVars(smsSource, vars) : ''
  const layoutLabel = EMAIL_LAYOUT_OPTIONS.find(l => l.key === c.template_layout)?.label ?? 'Classic'
  const waEnabled =
    msg.whatsapp && campaignSupportsWhatsApp(kind) && !!c.parameters?.whatsappEnabled && !!c.wa_template_slug
  const pushKind = campaignSupportsPush(kind) ? kind : (c.scenario_kind ?? '')
  const pushEnabled = msg.push && campaignSupportsPush(pushKind) && c.parameters?.pushEnabled === true
  const pushCopy = scenarioPushCopy(pushKind, c.parameters)
  const pushHistory = ['push_sent', 'push_waiting', 'push_skipped', 'push_failed'].some(k => Number((c as any)[k] ?? 0) > 0)

  return (
    <div className="space-y-5 max-md:space-y-4">
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 max-md:gap-4">
        {/* Left: summary */}
        <div className="min-w-0 space-y-5 max-md:space-y-4">
          <div className="bg-surface-elevated rounded-xl border border-border-default p-5 max-md:p-4">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="min-w-0 break-words text-xl font-bold text-foreground">{c.name}</h2>
                  <span className={badgeCls(c.enabled ? 'green' : 'muted')}>
                    {c.enabled ? t('campaigns.status.active') : t('campaigns.status.paused')}
                  </span>
                  {getChannels(kind, c.parameters, c.scenario_kind, msg).map(ch => (
                    <ChannelChip key={ch} channel={ch} />
                  ))}
                  {hasDraft && (
                    <span className={badgeCls('amber')}>
                      {t('campaigns.draftPending')}
                    </span>
                  )}
                </div>
                {c.description && <p className="text-sm text-foreground-secondary mt-1">{c.description}</p>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
              <ShareMenu title={c.name} task />
              {heldDraft && canWrite ? (
                <span className="hidden md:inline-flex">
                  <ViewDraftLink held={heldDraft} compact />
                </span>
              ) : canWrite &&
                (hasDraft ? (
                  <Link
                    href={ap(`/admin/campaigns/${kind}/edit`)}
                    className="hidden md:inline-flex items-center gap-1.5 h-control-sm whitespace-nowrap px-3 rounded-lg bg-accent-500 hover:bg-accent-600 text-white text-xs font-semibold"
                  >
                    <Pencil className="w-3.5 h-3.5" /> {t('campaigns.view.editDraft')}
                  </Link>
                ) : (
                  <form action={startCampaignDraft.bind(null, kind)} className="hidden md:block">
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 h-control-sm whitespace-nowrap px-3 rounded-lg bg-accent-500 hover:bg-accent-600 text-white text-xs font-semibold"
                    >
                      <Pencil className="w-3.5 h-3.5" /> {t('campaigns.actions.edit')}
                    </button>
                  </form>
                ))}
              </div>
            </div>

            <div className="mt-4">
              <Row label={t('campaigns.view.delay')} value={t('campaigns.view.afterTrigger', { hours: c.delay_hours })} />
              <Row label={t('campaigns.view.discount')} value={c.discount_percent ? `${c.discount_percent}%` : '—'} />
              <Row label={t('campaigns.form.emailTemplate')} value={layoutLabel} />
              <Row label={t('campaigns.view.bodyMode')} value={c.template_mode === 'blocks' ? t('campaigns.form.blockBuilder') : t('campaigns.form.richText')} />
              <Row
                label={t('campaigns.view.lastRun')}
                value={c.last_run_at ? sf.date(c.last_run_at, { day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }) : t('campaigns.never')}
              />
            </div>
          </div>

          <div className="bg-surface-elevated rounded-xl border border-border-default p-5 max-md:p-4">
            <h3 className="text-sm font-semibold text-foreground uppercase tracking-wide mb-3">{t('campaigns.view.performance')}</h3>
            <CampaignStatsGrid c={c} onOpen={(metric, label) => setOpenMetric({ metric, label })} />
            {(pushEnabled || pushHistory) && (
              <div className="mt-4 pt-4 border-t border-border-default">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-foreground-muted mb-2">{t('campaigns.channel.push')}</p>
                <CampaignPushStats c={c} onOpen={(metric, label) => setOpenMetric({ metric, label })} />
              </div>
            )}
          </div>

          {/* Operational panels — collapsed, stacked under the summary in the left column. */}
          <EligibleRecipientsPanel kind={kind} />
          <RecentSendsPanel kind={kind} initialSends={recentSends} initialTotal={sendsTotal} />
          <WhatsAppLogPanel kind={kind} logs={whatsappLogs} />
          <ChangeLog kind="campaign" id={kind} version={c.updated_at} />
          <CampaignRecipientsDialog
            kind={kind}
            metric={openMetric?.metric ?? null}
            label={openMetric?.label ?? ''}
            onClose={() => setOpenMetric(null)}
          />
        </div>

        {/* Right: previews; stays in view beside the summary once the columns sit side by side (xl). */}
        <div className="min-w-0 space-y-5 max-md:space-y-4 xl:self-start admin-sticky-pane max-xl:!static max-xl:!max-h-none max-xl:!overflow-visible">
          <div data-card="" className="bg-surface-elevated rounded-xl border border-border-default p-5 max-md:p-4">
            <h3 className="text-sm font-semibold text-foreground uppercase tracking-wide mb-3">{t('campaigns.channel.email')}</h3>
            <div data-card="" className="border border-border-default rounded-lg overflow-hidden">
              <div className="px-4 py-2 bg-surface-secondary border-b border-border-default text-xs break-words">
                <span className="text-foreground-muted">{t('campaigns.form.subject')}</span>{' '}
                <span className="font-semibold text-foreground">{previewSubject}</span>
              </div>
              <iframe
                title={t('campaigns.form.emailPreview')}
                srcDoc={previewDoc}
                className="w-full rounded-b-lg border-0 bg-surface-elevated"
                style={{ height: 520 }}
                sandbox=""
              />
            </div>
          </div>

          {smsPreview && (
            <div className="bg-surface-elevated rounded-xl border border-border-default p-5 max-md:p-4">
              {/* i18n-ignore */}
              <h3 className="text-sm font-semibold text-foreground uppercase tracking-wide mb-3">SMS</h3>
              <div className="rounded-lg bg-surface-secondary p-3 text-sm text-foreground whitespace-pre-line break-words">
                {smsPreview}
              </div>
            </div>
          )}

          {waEnabled && (
            <div className="bg-surface-elevated rounded-xl border border-border-default p-5 max-md:p-4">
              {/* i18n-ignore */}
              <h3 className="text-sm font-semibold text-foreground uppercase tracking-wide mb-3">WhatsApp</h3>
              <WhatsAppPreview
                value={{ slug: c.wa_template_slug ?? null, variables: c.wa_variables ?? {} }}
                vars={vars}
              />
            </div>
          )}

          {pushEnabled && (
            <div className="bg-surface-elevated rounded-xl border border-border-default p-5 max-md:p-4">
              <h3 className="text-sm font-semibold text-foreground uppercase tracking-wide mb-3">{t('campaigns.channel.push')}</h3>
              <PushPreview
                title={pushCopy.title}
                body={pushCopy.body}
                image={pushKind === 'birthday' ? null : String(SAMPLE_VARS.productImageUrl)}
                vars={{ ...vars, items: 'Sample Product and 1 more', headline: india ? 'Sample Product is now ₹799' : `Sample Product is now ${sf.money(799)}` }}
              />
            </div>
          )}
        </div>
      </div>

    </div>
  )
}

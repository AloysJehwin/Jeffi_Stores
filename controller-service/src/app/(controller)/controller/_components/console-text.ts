// Words several console pages share, translated at render. No 'use client': server and client code both read it.
import type { Formatters } from '@jeffi/i18n'
import type { AttentionItem } from '@/lib/overview/attention'
import type { PeriodPreset } from '@/lib/overview/period'
import type { Translate } from '@controller/components/controller/infrastructure/format'

const PRESET_KEY: Record<PeriodPreset, string> = { today: 'today', yesterday: 'yesterday', '7d': 'days7', '30d': 'days30', month: 'month', last_month: 'lastMonth', '90d': 'days90', fy: 'fy' }

// i18n-keys: controller.console.overview.periodPresets.*
export const presetLabel = (t: Translate, id: PeriodPreset) => t(`overview.periodPresets.${PRESET_KEY[id]}`)

/** The kit's `when`, in the reader's language. */
export const whenIn = (f: Formatters, v: string | null | undefined) => (v ? f.date(v, { dateStyle: 'medium', timeStyle: 'short' }) : '-')

const ATTENTION_KEY: Record<string, string> = {
  failed_payment: 'failedPayment',
  store_down: 'storeDown',
  servers_paused: 'serversPaused',
  servers_grace: 'serversGrace',
  provisioning_failed: 'provisioningFailed',
  provisioning_stuck: 'provisioningStuck',
  migration_failed: 'migrationFailed',
  storage_near_quota: 'storageNearQuota',
  service_approval: 'serviceApproval',
  pending_approval: 'pendingApproval',
  kyc_pending: 'kycPending',
  awaiting_payment: 'awaitingPayment',
  wallet_low: 'walletLow',
  domain_failed: 'domainFailed',
  cert_expiring: 'certExpiring',
  billing_halted: 'billingHalted',
  dlt_unverified: 'dltUnverified',
  open_question: 'openQuestion',
}

// lib/overviews words these in English and sends the parts (count, percent, names, more): re-worded by kind from the
// parts; items built without them are read back from the English, else shown as sent.
// i18n-keys: controller.console.overview.attention.*
export function attentionItems(t: Translate, items: AttentionItem[]): AttentionItem[] {
  return items.map(it => {
    const key = ATTENTION_KEY[it.key]
    const count = it.count ?? parseInt(it.title, 10)
    const percent = it.percent ?? / at (\d+)% /.exec(it.title)?.[1] ?? ''
    const more = it.more !== undefined && it.names ? [it.sub ?? '', it.names, String(it.more)] : it.sub ? /^(.*) and (\d+) more$/.exec(it.sub) : null
    return {
      ...it,
      title: key && Number.isFinite(count) ? t(`overview.attention.${key}`, { count, percent }) : it.title,
      sub: more ? t('overview.attention.andMore', { names: more[1], count: more[2] }) : it.sub,
    }
  })
}

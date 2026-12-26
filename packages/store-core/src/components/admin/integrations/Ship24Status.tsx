'use client'

import { useTranslations } from 'next-intl'
import { badgeCls } from '@/components/admin/kit/tones'

export type Ship24StatusState = 'pending' | 'on' | 'not_connected' | 'refused' | 'failed' | 'off'

// The line in an own-carrier order's shipment box (stores abroad): whether Ship24 sends this parcel's updates, and why not.
function messageId(state: Ship24StatusState, reason: string | null): string {
  if (state === 'not_connected') return reason ? 'keyRefused' : 'notConnected'
  if (state === 'failed') return reason === 'quota' || reason === 'quota_limit_reached' ? 'quota' : reason === 'no_plan' || reason === 'no_active_subscription' ? 'noPlan' : 'failed'
  return state
}

export default function Ship24Status({ tracking }: { tracking: { state: Ship24StatusState; reason: string | null } }) {
  const t = useTranslations('admin.core')
  const on = tracking.state === 'on'
  // i18n-keys: admin.core.ship24.status.*
  const text = t(`ship24.status.${messageId(tracking.state, tracking.reason)}`)
  return (
    <p className="mb-2 flex flex-wrap items-center gap-2 text-xs text-foreground-secondary" data-testid="ship24-status">
      <span className={badgeCls(on ? 'green' : tracking.state === 'pending' ? 'muted' : 'amber')}>{t('ship24.status.title')}</span>
      <span>{text}</span>
    </p>
  )
}

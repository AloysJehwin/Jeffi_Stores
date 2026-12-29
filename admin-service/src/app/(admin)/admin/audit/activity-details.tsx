'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { codeLabel } from '@/lib/i18n/code-label'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useCardDetails, type CardDetail } from '@/components/admin/kit/card-details'

// The activity log's cards under the list's column menu: in every kind of card (an event, an image or a product group)
// the record, time, member, IP address and changes show or hide where they sit; added columns line up under the
// member. The summary stays the title, a group keeps its side effects.

export interface ActivityEvent {
  id: string
  admin_id: string | null
  action: string
  entity_type: string
  diff: Record<string, unknown> | null
  ip_address: string | null
  created_at: string
  admin_first_name: string | null
  admin_last_name: string | null
  admin_username: string | null
}

type Translator = ReturnType<typeof useTranslations>

const AT: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }
const idOf = (e: ActivityEvent) => e.id

/** Who made the change: the member's name, else "Admin", or "System" without one. */
export function actorName(e: ActivityEvent, t: Translator) {
  const name = `${e.admin_first_name || ''} ${e.admin_last_name || ''}`.trim()
  return name || e.admin_username || (e.admin_id ? t('audit.actor.admin') : t('audit.actor.system'))
}

/** Once for the list, also before its rows load, so the column menu is there from the start. `events`: each card's own. */
export function useActivityDetails<T extends ActivityEvent>(events: T[]) {
  const t = useTranslations('admin.core')
  const sf = useStoreFormatters()
  const details = useMemo<CardDetail<T>[]>(
    () => [
      { key: 'record', label: t('audit.details.record'), render: e => `${codeLabel(t, 'audit.entity', e.entity_type)} · ${codeLabel(t, 'audit.action', e.action)}` },
      { key: 'when', label: t('audit.details.when'), render: e => sf.date(e.created_at, AT) },
      { key: 'member', label: t('audit.actor.changedBy'), render: e => actorName(e, t) },
      { key: 'ip', label: t('audit.details.ip'), render: e => e.ip_address },
      { key: 'changes', label: t('audit.details.changes'), render: e => (e.diff ? Object.keys(e.diff).join(', ') : null) },
    ],
    [t, sf]
  )
  const cols = useCardDetails({ list: 'audit', details, rows: events, id: idOf })
  return useMemo(() => ({ shows: new Set(cols.map(c => c.key)), extras: cols.filter(c => c.extra) }), [cols])
}

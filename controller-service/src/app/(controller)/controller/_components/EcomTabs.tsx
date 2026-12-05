import { useTranslations } from 'next-intl'
import { TabLinks } from '@/components/admin/channels/ui'

type SP = { [k: string]: string | string[] | undefined }

// Overview is the default tab. A ?tab=list link, or any list filter from an old URL, opens the list.
const LIST_PARAMS = ['status', 'plan', 'q']

export function ecomTab(sp: SP): 'overview' | 'list' {
  if (sp.tab === 'list') return 'list'
  if (sp.tab === 'overview') return 'overview'
  return LIST_PARAMS.some(k => sp[k]) ? 'list' : 'overview'
}

export default function EcomTabs({
  base,
  active,
  listLabel,
  actions,
  extra = [],
}: {
  base: string
  active: string
  listLabel: string
  actions?: React.ReactNode
  /** Tabs after the list that open their own pages (Billing → Profitability). */
  extra?: { id: string; label: string; href: string }[]
}) {
  const t = useTranslations('controller.console')
  const tabs = [{ id: 'overview', label: t('overview.tab'), href: base }, { id: 'list', label: listLabel, href: `${base}?tab=list` }, ...extra]
  return (
    <TabLinks tabs={tabs} value={active} actions={actions} />
  )
}

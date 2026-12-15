import type { Translate } from '@controller/components/controller/infrastructure/format'
import { billerLabel } from '@controller/lib/overviews/profitability'
import { SPEND_CATEGORIES, type SpendCategory, type SpendItem } from '@controller/lib/overviews/tenant-spend-types'
import { categoryText } from './palette'

// The Spend pages' line and service names, server side. Provider, biller and service names stay as sent.

// i18n-keys: controller.console.spend.capabilities.*
export const capabilityText = (t: Translate, cap: string) => (t.has(`spend.capabilities.${cap}`) ? t(`spend.capabilities.${cap}`) : cap)

/** A series key: a category on the overview, a service on a category's tab. */
export const seriesText = (t: Translate, key: string, items: SpendItem[]) =>
  (SPEND_CATEGORIES as string[]).includes(key) ? categoryText(t, key as SpendCategory) : serviceText(t, key, items)

/** A service (who is paid) by the label its first line carries; the courier and message channels in words. */
// i18n-keys: controller.console.profitability.channels.*
export function serviceText(t: Translate, service: string, items: SpendItem[]): string {
  if (service === 'courier') return t('spend.services.courier')
  if (service === 'domains') return t('spend.services.domains')
  if (t.has(`profitability.channels.${service}`)) return t(`profitability.channels.${service}`)
  const i = items.find(x => x.service === service)
  if (i?.key.startsWith('ai:')) return i.label
  return billerLabel(service)
}

/** A line's name in the reader's language. */
// i18n-keys: controller.console.spend.lines.*
export function itemText(t: Translate, i: SpendItem): string {
  const [head, a, b] = i.key.split(':')
  if (i.key === 'servers') return t('spend.lines.servers')
  if (i.key === 'courier') return t('spend.lines.courier')
  if (i.key === 'domains') return t('spend.lines.domains')
  if (head === 'ai') return t('spend.lines.ai', { provider: i.label, capability: capabilityText(t, b ?? 'text') })
  if (head === 'messages' || head === 'sends') {
    const ch = t.has(`profitability.channels.${a}`) ? t(`profitability.channels.${a}`) : a
    return t(head === 'messages' ? 'spend.lines.messages' : 'spend.lines.sends', { channel: ch })
  }
  if (head === 'calls') return t('spend.lines.calls', { provider: billerLabel(a) })
  if (head === 'bill' && i.key.endsWith(':*')) return t('spend.lines.otherServices', { biller: billerLabel(b) })
  return i.label
}

/** How a line's amount was reached, and whether a bill took its place. */
// i18n-keys: controller.console.spend.hints.*
export function itemHint(t: Translate, i: SpendItem, margins: { messaging: number; shipping: number }): string | null {
  const parts: string[] = []
  if (i.hint) parts.push(t(`spend.hints.${i.hint}`, { pct: i.hint === 'courier' ? margins.shipping : margins.messaging }))
  if (i.replaced) parts.push(t('spend.hints.replaced'))
  return parts.length ? parts.join(' · ') : null
}

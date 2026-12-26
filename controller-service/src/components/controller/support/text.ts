import { humanize } from '@/components/admin/kit/status'
import { ago } from '@/components/chat/format'
import { CHANNEL_LABEL, STATUS_LABEL, type SupportChannel, type SupportStatus } from '@controller/lib/owner-support/types'

// The support pages' words for stored values; anything without a message shows as stored.

export type Translate = { (key: string, values?: Record<string, string | number>): string; has(key: string): boolean }

// i18n-keys: controller.console.support.values.*
// i18n-keys: controller.console.support.channel.*
// i18n-keys: controller.console.support.conversationStatus.*
// i18n-keys: controller.console.support.serverText.*

const pick = (t: Translate, key: string, fallback: string) => (t.has(key) ? t(key) : fallback)

/** A status, type or direction from data. */
export function valueText(t: Translate, value: string): string {
  const key = `support.values.${value.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase())}`
  return /^[a-z0-9_]+$/.test(value) && t.has(key) ? t(key) : humanize(value)
}

export const channelText = (t: Translate, channel: SupportChannel) => pick(t, `support.channel.${channel}`, CHANNEL_LABEL[channel])

export const statusText = (t: Translate, status: SupportStatus) => pick(t, `support.conversationStatus.${status}`, STATUS_LABEL[status] ?? status)

// The Tenant 360 loader's fixed English sentences.
const SERVER_TEXT: Record<string, string> = {
  'API workspace: no store servers': 'support.serverText.apiWorkspace',
  "The fleet couldn't be read (AWS or the cluster is unreachable)": 'support.serverText.fleetUnread',
  'No owner on this store': 'support.serverText.noOwner',
  'Not a store workspace': 'support.serverText.notStore',
  'The store is not live yet': 'support.serverText.notLive',
  'The application is not approved': 'support.serverText.notApproved',
}

export const serverText = (t: Translate, text: string) => (SERVER_TEXT[text] ? pick(t, SERVER_TEXT[text], text) : text)

// i18n-keys: controller.console.support.inbox.ago.*

// The shared ago() answers in English ("now", "2m", "1h", "3d"): shown by key.
const AGO_UNIT: Record<string, string> = { m: 'minutes', h: 'hours', d: 'days' }
export function agoText(t: Translate, iso: string) {
  const short = ago(iso)
  if (short === 'now') return t('support.inbox.ago.now')
  const parts = /^(\d+)([mhd])$/.exec(short)
  return parts ? t(`support.inbox.ago.${AGO_UNIT[parts[2]]}`, { count: parts[1] }) : short
}

// i18n-keys: controller.console.support.refusal.*

const camel = (s: string) => s.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase())

/** Why a reply, template or new conversation was refused (the API's code), in the reader's language. */
export function refusalText(t: Translate, code: string | null | undefined): string {
  const key = code && /^[a-z_]+$/.test(code) ? `support.refusal.${camel(code)}` : null
  return key && t.has(key) ? t(key) : t('support.refusal.other')
}

/** An API answer that failed, in words: its code's text when it has one, else the server's message. */
export async function responseError(t: Translate, r: Response): Promise<string> {
  const d = await r.json().catch(() => null)
  if (d?.code) return refusalText(t, d.code)
  return d?.error || t('support.requestFailed', { status: r.status })
}

/** Why an approved template can't go to this person: one that needs a file, or marketing without their agreement. */
export function templateUnavailable(t: Translate, tpl: { category: string; header: string | null }, marketing: boolean): string | null {
  if (tpl.header) return t('support.templates.needsFile')
  if (String(tpl.category ?? '').toUpperCase() === 'MARKETING' && !marketing) return t('support.templates.needsMarketing')
  return null
}

/** The controller's approved templates of one number (TemplatePicker's source). */
export const templatesSource = (number: 'ecom' | 'team') => `/api/admin/ecom/support/templates?number=${number}`

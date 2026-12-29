import 'server-only'
import { outreachPool } from '../db'
import { CONTACT_RULES } from '../shops/contact-rules'
import { countryCode } from '../shops/country'
import { readAddress } from './address'
import { checkAddress } from './check'
import { isMailWay, type AddressFault } from './model'
import { refusedAmong } from './no-contact'
import { mailSettings } from './settings'
import { createThread, type NewThread, type Thread } from './threads'
import { zoneOf } from './zones'

// The first mail to a business with its follow-ups, from words as a workflow hands them over: held against the rule of its
// country, the no-contact lists, what was written before and the address itself, then kept as drafts. Nothing is sent here.

export interface MailsTo {
  to: string
  name: string
  /** ISO code or English name. */
  country: string
  region: string
  /** Where the address is public; the mail says it. */
  foundOn: string
  /** What a person saw on the business's own page. */
  seen: string
  /** Its entry on the shop list. */
  shopId: string
  previewUrl: string
  subject: string
  body: string
  /** The days count from the mail before. */
  followUps: { body: string; afterDays: number }[]
  waitDays: number
  /** Started as a test: test addresses only. */
  testRun: boolean
  run: NewThread['run']
}

export type NotWritten =
  | 'no_text' | 'no_name' | 'no_source' | 'country_closed' | 'not_seen' | 'not_on_the_list' | 'not_a_test_address' | 'written_before' | `address_${AddressFault}`
  /** They said no before, on any way. */
  | 'no_contact'

export type Begun = { thread: Thread } | { refused: NotWritten; /** The domain meant, for a typing mistake. */ meant?: string }

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const SEEN_MIN = 10

interface Listed {
  status: string
  phone: string | null
  seen_note: string | null
}

async function listedShop(id: string): Promise<Listed | null> {
  if (!UUID.test(id)) return null
  return ((await outreachPool().query(`SELECT status, phone, seen_note FROM outreach_shops WHERE id = $1`, [id])).rows[0] as Listed | undefined) ?? null
}

/** Throws LookupFailed when nobody could tell whether the address takes mail. */
export async function beginMails(m: MailsTo): Promise<Begun> {
  if (!m.subject || !m.body) return { refused: 'no_text' }
  if (!m.name) return { refused: 'no_name' }
  if (!m.foundOn) return { refused: 'no_source' }
  const { address, fault, meant } = readAddress(m.to)
  if (fault) return { refused: `address_${fault}`, ...(meant && { meant }) }

  const test = (await mailSettings()).testAddresses.includes(address)
  if (m.testRun && !test) return { refused: 'not_a_test_address' }
  const country = countryCode(m.country)
  const shop = m.shopId ? await listedShop(m.shopId) : null
  const seen = m.seen || shop?.seen_note?.trim() || ''
  if (!test) {
    const rule = CONTACT_RULES[country]
    const way = rule?.state === 'open' ? rule.ways.find(isMailWay) : undefined
    if (!way) return { refused: 'country_closed' }
    if (m.shopId && shop?.status !== 'found') return { refused: 'not_on_the_list' }
    if ((await refusedAmong({ emails: [address], phones: [shop?.phone] })).size) return { refused: 'no_contact' }
    if (way === 'mail_check' && seen.length < SEEN_MIN) return { refused: 'not_seen' }
  }
  const check = await checkAddress(address)
  if (check.fault) return { refused: `address_${check.fault}` }

  const thread = await createThread({
    address, name: m.name, country, zone: zoneOf(country, m.region), shopId: shop ? m.shopId : null, foundOn: m.foundOn, seenOn: seen || null, check,
    previewUrl: /^https?:\/\//.test(m.previewUrl) ? m.previewUrl : null, test, waitDays: m.waitDays, run: m.run,
    // The same subject keeps them in one conversation.
    mails: [{ subject: m.subject, body: m.body, afterDays: 0 }, ...m.followUps.map(f => ({ subject: m.subject, ...f }))],
  })
  return thread ? { thread } : { refused: 'written_before' }
}

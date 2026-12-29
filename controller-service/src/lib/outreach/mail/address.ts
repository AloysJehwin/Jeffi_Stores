import type { AddressFault } from './model'

// What an address says about itself, before anything is asked anywhere.

export interface ReadAddress {
  address: string
  domain: string
  fault: AddressFault | null
  meant: string | null
  role: boolean
  free: boolean
}

const set = (words: string) => new Set(words.split(' '))

const LOCAL = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/
const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/

const FREE = set(
  'gmail.com googlemail.com yahoo.com yahoo.co.in yahoo.in yahoo.co.uk yahoo.com.au ymail.com rocketmail.com hotmail.com hotmail.co.uk hotmail.com.au outlook.com outlook.in outlook.com.au live.com ' +
    'live.com.au msn.com aol.com icloud.com me.com mac.com proton.me protonmail.com gmx.com gmx.net mail.com zohomail.com zohomail.in rediffmail.com fastmail.com comcast.net verizon.net att.net ' +
    'sbcglobal.net bellsouth.net cox.net charter.net optonline.net earthlink.net bigpond.com bigpond.net.au optusnet.com.au iinet.net.au tpg.com.au westnet.com.au internode.on.net'
)

/** Inboxes anyone opens for ten minutes. */
const THROWAWAY = set(
  'mailinator.com guerrillamail.com guerrillamail.info sharklasers.com grr.la yopmail.com 10minutemail.com 10minutemail.net temp-mail.org tempmail.com tempmail.net tempmailo.com tempr.email ' +
    'throwawaymail.com trashmail.com trashmail.de getnada.com nada.email dispostable.com maildrop.cc mailnesia.com mintemail.com fakeinbox.com moakt.com emailondeck.com mohmal.com spamgourmet.com ' +
    'mytemp.email burnermail.io mailcatch.com discard.email minuteinbox.com inboxkitten.com tmpmail.org dropmail.me harakirimail.com mail-temp.com 1secmail.com'
)

const MEANT: Record<string, string> = {
  'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gmal.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmaill.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.con': 'gmail.com',
  'gmail.cm': 'gmail.com', 'hotmial.com': 'hotmail.com', 'hotmal.com': 'hotmail.com', 'hotmai.com': 'hotmail.com', 'hotmail.con': 'hotmail.com', 'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com',
  'yahho.com': 'yahoo.com', 'yahoo.con': 'yahoo.com', 'outlok.com': 'outlook.com', 'outloo.com': 'outlook.com', 'outlook.con': 'outlook.com', 'iclod.com': 'icloud.com', 'icloud.con': 'icloud.com',
}

/** From a form or a template that was never filled in. */
const PLACEHOLDER = {
  domains: set('example.com example.org example.net domain.com yourdomain.com yoursite.com yourwebsite.com mysite.com mydomain.com website.com company.com yourcompany.com test.com sample.com'),
  locals: set('yourname your.name youremail your-email your.email username firstname.lastname name.surname example someone'),
}

/** Written for something else than an offer: a machine, a complaint, a job. */
const DESK = set(
  'noreply no-reply no.reply no_reply donotreply do-not-reply do.not.reply mailer-daemon postmaster hostmaster webmaster abuse bounce bounces spam unsubscribe privacy legal dmca security noc root ' +
    'daemon careers career jobs job hr recruitment recruiting press media investors'
)

const ROLE = set(
  'info contact contactus contact-us hello hi sales shop store order orders enquiry enquiries inquiry inquiries support service services customerservice customercare customer.service help admin ' +
    'office mail email team reception marketing accounts manager owner'
)

/** Reads an address as somebody typed or published it, in the form the no-contact list knows it by. */
export function readAddress(raw: string): ReadAddress {
  const s = raw.trim().replace(/^mailto:/i, '').split('?')[0].toLowerCase()
  const at = s.lastIndexOf('@')
  const local = s.slice(0, Math.max(at, 0))
  const domain = at < 0 ? '' : ascii(s.slice(at + 1))
  const address = `${local}@${domain}`
  const as = (fault: AddressFault | null, meant: string | null = null): ReadAddress => ({
    address: at < 0 ? s.slice(0, 254) : address, domain, fault, meant, role: ROLE.has(local), free: FREE.has(domain),
  })
  if (address.length > 254 || local.length > 64 || !LOCAL.test(local) || !DOMAIN.test(domain)) return as('form')
  if (PLACEHOLDER.domains.has(domain) || PLACEHOLDER.locals.has(local)) return as('placeholder')
  if (MEANT[domain]) return as('typo', MEANT[domain])
  if (THROWAWAY.has(domain)) return as('throwaway')
  if (DESK.has(local.split('+')[0])) return as('desk')
  return as(null)
}

function ascii(domain: string): string {
  if (/^[\x21-\x7e]*$/.test(domain)) return domain
  try {
    return new URL(`http://${domain}`).hostname
  } catch {
    return ''
  }
}

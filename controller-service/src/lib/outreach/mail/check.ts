import 'server-only'
import { Resolver } from 'node:dns/promises'
import { outreachPool } from '../db'
import { isPrivateAddress } from '../workflows/net-guard'
import { readAddress } from './address'
import { DOMAIN_CHECK_DAYS, type AddressCheck, type AddressFault } from './model'

// Can this address get mail at all? Only the domain's mail server is looked up: nothing is sent, no server is asked about
// the address, and it goes to nobody outside.

const TIMEOUT_MS = 4000
const HOSTS_MAX = 3

export type MailDns = Pick<Resolver, 'resolveMx' | 'resolve4' | 'resolve6'>
let resolver: MailDns | null = null
const dns = () => (resolver ??= new Resolver({ timeout: TIMEOUT_MS, tries: 2 }))

/** The look-up failed, which says nothing about the address: ask again later. */
export class LookupFailed extends Error {
  constructor(domain: string, code: string) {
    super(`Mail server of ${domain} could not be looked up (${code})`)
    this.name = 'LookupFailed'
  }
}

type Answer<T> = { got: T[]; none: 'domain' | 'record' | null }

async function ask<T>(domain: string, query: () => Promise<T[]>): Promise<Answer<T>> {
  try {
    return { got: await query(), none: null }
  } catch (e) {
    const code = (e as { code?: string })?.code ?? 'unknown'
    if (code === 'ENOTFOUND') return { got: [], none: 'domain' }
    if (code === 'ENODATA') return { got: [], none: 'record' }
    throw new LookupFailed(domain, code)
  }
}

async function reachable(host: string, d: MailDns): Promise<boolean> {
  const isPublic = (ips: string[]) => ips.some(ip => !isPrivateAddress(ip))
  if (isPublic((await ask(host, () => d.resolve4(host))).got)) return true
  return isPublic((await ask(host, () => d.resolve6(host))).got)
}

/** The server that takes the domain's mail, or why there is none. */
export async function mailServer(domain: string, d: MailDns = dns()): Promise<{ host: string | null; fault: AddressFault | null }> {
  const mx = await ask(domain, () => d.resolveMx(domain))
  if (mx.none === 'domain') return { host: null, fault: 'no_domain' }
  const hosts = mx.got.sort((a, b) => a.priority - b.priority).map(x => x.exchange.replace(/\.$/, '').toLowerCase())
  // RFC 7505: a single empty server says "no mail here".
  if (hosts.length && hosts.every(h => !h)) return { host: null, fault: 'refuses_mail' }
  // Without a record mail may go to the domain's own server; for a small shop that is its website, which takes none.
  for (const host of hosts.filter(Boolean).slice(0, HOSTS_MAX)) if (await reachable(host, d)) return { host, fault: null }
  return { host: null, fault: 'no_mail_server' }
}

interface DomainRow {
  mail_host: string | null
  fault: AddressFault | null
  checked_at: Date
}

/** Throws LookupFailed when nobody could tell; that is never kept. */
export async function checkAddress(raw: string, o: { fresh?: boolean; dns?: MailDns } = {}): Promise<AddressCheck> {
  const { address, domain, fault, meant, role, free } = readAddress(raw)
  const as = (row: Pick<DomainRow, 'mail_host' | 'fault'> & { checked_at?: Date }): AddressCheck => ({
    address, meant, role, free, fault: row.fault, mailHost: row.mail_host, checkedAt: new Date(row.checked_at ?? Date.now()).toISOString(),
  })
  if (fault) return as({ fault, mail_host: null })
  const db = outreachPool()
  if (!o.fresh) {
    const kept = await db.query(`SELECT mail_host, fault, checked_at FROM outreach_mail_domains WHERE domain = $1 AND checked_at > now() - make_interval(days => $2::int)`, [domain, DOMAIN_CHECK_DAYS])
    if (kept.rows[0]) return as(kept.rows[0] as DomainRow)
  }
  const found = await mailServer(domain, o.dns)
  const r = await db.query(
    `INSERT INTO outreach_mail_domains (domain, mail_host, fault, checked_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (domain) DO UPDATE SET mail_host = EXCLUDED.mail_host, fault = EXCLUDED.fault, checked_at = now() RETURNING mail_host, fault, checked_at`,
    [domain, found.host, found.fault]
  )
  return as(r.rows[0] as DomainRow)
}

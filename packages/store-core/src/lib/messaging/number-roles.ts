import { FALLBACK_AUDIENCE, PLATFORM_TENANT_ID, type MessagingChannel, type SenderAudience } from '@/lib/messaging/audiences'

// Every use the platform has for a phone number, the number each one really resolves to, and the separation rule.
// Pure (client-safe): Providers → Numbers draws it (numberRolesMap) and saveTenantSender refuses a crossing with it
// (crossingWith). Resolution follows getTenantSender / messaging-service's outboundSender: the audience's own row,
// else FALLBACK_AUDIENCE's, else (customer) the platform env; the API service borrows the ecom portal's row until it
// has its own. The AI caller's ID is a use too (voice): set in Providers → Integrations, never a sender row.

export type UseChannel = MessagingChannel | 'voice'
export type RoleHolder = SenderAudience | 'caller'

export type NumberRoleId =
  | 'customer_whatsapp'
  | 'customer_sms'
  | 'admin_whatsapp'
  | 'admin_sms'
  | 'ecom_whatsapp'
  | 'ecom_sms'
  | 'api_whatsapp'
  | 'api_sms'
  | 'team_whatsapp'
  | 'inbox_whatsapp'
  | 'caller_voice'

export interface NumberRole {
  id: NumberRoleId
  holder: RoleHolder
  channel: UseChannel
}

const role = (holder: RoleHolder, channel: UseChannel): NumberRole => ({ id: `${holder}_${channel}` as NumberRoleId, holder, channel })

// Staff SMS (sign-in codes) has no row of its own: it is the customer SMS sender by design.
export const NUMBER_ROLES: readonly NumberRole[] = [
  role('customer', 'whatsapp'),
  role('customer', 'sms'),
  role('admin', 'whatsapp'),
  role('admin', 'sms'),
  role('ecom', 'whatsapp'),
  role('ecom', 'sms'),
  role('api', 'whatsapp'),
  role('api', 'sms'),
  role('team', 'whatsapp'),
  role('inbox', 'whatsapp'),
  role('caller', 'voice'),
]

/** The founder's rule (2026-12-21): the WhatsApp API service and SMS service number serves nothing else, on any
 *  channel. Team WhatsApp may never be it either (it is covered: nothing else may). */
export const DEDICATED: readonly RoleHolder[] = ['api']
export const isDedicated = (h: RoleHolder) => DEDICATED.includes(h)

export const numberDigits = (v: string | null | undefined) => (v ?? '').replace(/^whatsapp:/i, '').replace(/\D/g, '')

/** One holder of a number somewhere: a sender row (any store), the platform env default, or the caller ID setting. */
export interface NumberHolder {
  tenantId: string | null
  holder: RoleHolder
  channel: UseChannel
  source: 'row' | 'env' | 'setting'
}

/**
 * Why `candidate` may not take a number the `holders` already have; null when it may. The same store and audience is
 * never a crossing (its other channel, or the row being replaced). Otherwise: one number serves one audience per
 * channel (rows and env defaults alike), and a dedicated role shares its number with nothing, on any channel.
 */
export function crossingWith(candidate: { tenantId: string; holder: RoleHolder; channel: UseChannel }, holders: NumberHolder[]): NumberHolder | null {
  for (const h of holders) {
    if ((h.tenantId ?? PLATFORM_TENANT_ID) === candidate.tenantId && h.holder === candidate.holder) continue
    if (h.channel === candidate.channel && h.holder !== 'caller') return h
    if (isDedicated(candidate.holder) || isDedicated(h.holder)) return h
  }
  return null
}

/** own: its own row. borrowed: another audience's row or default (`from`). platform: the platform env. setting: Providers. */
export type UseSource = 'own' | 'borrowed' | 'platform' | 'setting' | 'none'

export interface ResolvedUse {
  role: NumberRoleId
  holder: RoleHolder
  channel: UseChannel
  number: string | null
  source: UseSource
  /** Whose number a borrowed use takes. */
  from: RoleHolder | null
  provider: string | null
  /** A number bound here that isn't sending yet (WhatsApp still has to bring it online). */
  pending: string | null
  /** This entry is the pending number's own row in the map, not where the use sends from today. */
  waiting?: boolean
}

export type ShownPlace = 'site_phone' | 'site_whatsapp' | 'staff_only_reply' | 'caller_id'

export interface NumberMapInput {
  /** The flagship's sender rows (PLATFORM_TENANT_ID), any status. */
  rows: { audience: SenderAudience; channel: MessagingChannel; sender: string; status: string; provider?: string | null }[]
  /** The platform env's default senders (what the flagship sends from with no customer row). */
  platform: Partial<Record<MessagingChannel, { from: string; provider?: string | null } | null>> | null
  /** The AI caller's ID: Exotel's 140-series number, or the Twilio test line's from-number. */
  caller: { number: string | null; provider: string } | null
  /** Numbers printed for people (the flagship site's phone and chat link); the caller ID and the staff-only reply are added here. */
  shown?: { place: ShownPlace; number: string }[]
}

export type NumberWarning =
  /** A dedicated role shares this number with others. */
  | { kind: 'crossing'; role: NumberRoleId; with: NumberRoleId[] }
  /** Shown to people but nothing here sends from or answers on it. */
  | { kind: 'shown_unlinked'; place: ShownPlace }

export interface NumberRow {
  number: string
  digits: string
  providers: string[]
  channels: UseChannel[]
  uses: ResolvedUse[]
  /** pending: bound but waiting for WhatsApp; env: only the platform default; setting: only the caller ID. */
  status: 'active' | 'pending' | 'env' | 'setting' | 'shown'
  shown: ShownPlace[]
  warnings: NumberWarning[]
}

export interface NumberMap {
  numbers: NumberRow[]
  /** Uses with no number at all (Team WhatsApp before one is bound). */
  unbound: ResolvedUse[]
  /** Every warning, for a summary line. */
  warnings: NumberWarning[]
}

const clean = (v: string) => v.replace(/^whatsapp:/i, '').trim()

/** Every use resolved to the number it really goes out from (or is answered on), flagship rules. */
export function resolveUses(input: NumberMapInput): ResolvedUse[] {
  const row = (a: SenderAudience, ch: MessagingChannel, status: 'active' | 'pending') =>
    input.rows.find(s => s.audience === a && s.channel === ch && s.status === status) ?? null
  const resolve = (a: SenderAudience, ch: MessagingChannel, seen: SenderAudience[] = []): Pick<ResolvedUse, 'number' | 'source' | 'from' | 'provider'> => {
    const own = row(a, ch, 'active')
    if (own) return { number: clean(own.sender), source: seen.length ? 'borrowed' : 'own', from: seen.length ? a : null, provider: own.provider ?? null }
    if (a === 'customer') {
      const p = input.platform?.[ch]
      return p?.from ? { number: clean(p.from), source: seen.length ? 'borrowed' : 'platform', from: seen.length ? 'customer' : null, provider: p.provider ?? null } : { number: null, source: 'none', from: null, provider: null }
    }
    const next = FALLBACK_AUDIENCE[a]
    if (next === a || seen.includes(next)) return { number: null, source: 'none', from: null, provider: null }
    // The API service with no ecom row goes on to the customer number (ecom's own fallback), as messaging-service does.
    return resolve(next, ch, [...seen, a])
  }
  return NUMBER_ROLES.map(r => {
    if (r.holder === 'caller') {
      const n = input.caller?.number ? clean(input.caller.number) : null
      return { role: r.id, holder: r.holder, channel: r.channel, number: n, source: n ? 'setting' : 'none', from: null, provider: n ? input.caller!.provider : null, pending: null }
    }
    const ch = r.channel as MessagingChannel
    const pending = row(r.holder, ch, 'pending')
    // Staff codes by SMS go out from the customer SMS sender.
    const res = r.id === 'admin_sms' ? { ...resolve('customer', 'sms', ['admin']) } : resolve(r.holder, ch)
    return { role: r.id, holder: r.holder, channel: r.channel, ...res, pending: pending ? clean(pending.sender) : null }
  })
}

/** One row per number: every use that resolves to it, where it is shown, and what breaks the separation rule. */
export function numberRolesMap(input: NumberMapInput): NumberMap {
  const uses = resolveUses(input)
  const byDigits = new Map<string, NumberRow>()
  const rowFor = (number: string): NumberRow => {
    const d = numberDigits(number)
    let r = byDigits.get(d)
    if (!r) {
      r = { number, digits: d, providers: [], channels: [], uses: [], status: 'shown', shown: [], warnings: [] }
      byDigits.set(d, r)
    }
    return r
  }
  for (const u of uses) {
    if (u.number) {
      const r = rowFor(u.number)
      r.uses.push(u)
      if (!r.channels.includes(u.channel)) r.channels.push(u.channel)
      if (u.provider && !r.providers.includes(u.provider)) r.providers.push(u.provider)
    }
    if (u.pending) {
      const p = rowFor(u.pending)
      if (!p.uses.some(x => x.role === u.role)) p.uses.push({ ...u, number: u.pending, source: 'own', from: null, waiting: true })
      if (!p.channels.includes(u.channel)) p.channels.push(u.channel)
    }
  }
  const customerWa = uses.find(u => u.role === 'customer_whatsapp')?.number
  const caller = uses.find(u => u.role === 'caller_voice')?.number
  const shown = [
    ...(input.shown ?? []),
    ...(customerWa ? [{ place: 'staff_only_reply' as const, number: customerWa }] : []),
    ...(caller ? [{ place: 'caller_id' as const, number: caller }] : []),
  ]
  for (const s of shown) {
    if (numberDigits(s.number).length < 6) continue
    const r = rowFor(s.number)
    if (!r.shown.includes(s.place)) r.shown.push(s.place)
  }
  const all: NumberWarning[] = []
  const envDigits = Object.values(input.platform ?? {}).flatMap(p => (p?.from ? [numberDigits(p.from)] : []))
  for (const r of byDigits.values()) {
    const bound = (status: string) => input.rows.some(x => x.status === status && numberDigits(x.sender) === r.digits)
    r.status = bound('active') ? 'active' : bound('pending') ? 'pending' : r.uses.some(u => !u.waiting && u.source !== 'setting') && envDigits.includes(r.digits) ? 'env' : r.uses.some(u => u.source === 'setting') ? 'setting' : 'shown'
    // A number waiting for WhatsApp sends nothing yet, so it crosses nothing yet.
    const live = r.uses.filter(u => !u.waiting)
    // A dedicated role sharing anything, or two roles each holding the number as their own on one channel (what a
    // save refuses; borrowing by fallback is by design and not a crossing).
    const owned = (u: ResolvedUse) => u.source === 'own' || u.source === 'platform'
    for (const u of live) {
      const clash = isDedicated(u.holder) ? live.filter(x => x.holder !== u.holder)
        : owned(u) ? live.filter(x => x.holder !== u.holder && x.channel === u.channel && owned(x)) : []
      if (!clash.length || r.warnings.some(w => w.kind === 'crossing' && (w.role === u.role || w.with.includes(u.role)))) continue
      r.warnings.push({ kind: 'crossing', role: u.role, with: clash.map(x => x.role) })
    }
    // The site's phone and chat link should reach someone: a number nothing here uses is a dead end.
    if (!r.uses.length) for (const p of r.shown) if (p === 'site_whatsapp' || p === 'site_phone') r.warnings.push({ kind: 'shown_unlinked', place: p })
    all.push(...r.warnings)
  }
  const order = (r: NumberRow) => Math.min(...r.uses.map(u => NUMBER_ROLES.findIndex(x => x.id === u.role)), NUMBER_ROLES.length)
  return {
    numbers: [...byDigits.values()].sort((a, b) => order(a) - order(b)),
    unbound: uses.filter(u => !u.number && !u.pending),
    warnings: all,
  }
}

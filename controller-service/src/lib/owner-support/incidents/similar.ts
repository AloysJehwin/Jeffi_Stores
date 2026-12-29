// Do people write about the same thing? Word overlap on what they wrote, in any script: no AI call, no data leaves.
// Client-safe and pure, so the grouping is tested on its own.

import type { IncidentArea } from './types'

// Words that say nothing about the problem (English and the usual Hinglish fillers).
const STOP = new Set(
  (
    'a an the and or but if then so to of in on at by for with from up down out over is are was were be been being am do does did done ' +
    'have has had having i me my we our you your he she it its they them their this that these those there here what which who whom ' +
    'when where why how all any both each few more most other some such no nor not only own same than too very can will just should ' +
    'now please pls plz hi hello hey dear sir madam team support thanks thank thx ok okay yes yeah also still again since get got ' +
    'not working issue problem help need want know see able unable could would kindly hai hain nahi nahin kya ka ki ke ko se mein me bhi'
  ).split(' ')
)

/** The words of a text that may name a problem: lower-cased letters (with their vowel signs) and digits of any script, 3+ long, no fillers. */
export function words(text: string): Set<string> {
  const out = new Set<string>()
  for (const w of text.toLowerCase().normalize('NFKC').split(/[^\p{L}\p{M}\p{N}]+/u)) {
    if (w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w)) out.add(w.length > 5 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)
  }
  return out
}

/** Shared words over the smaller set (0..1): a short "checkout fails" matches a long message about the checkout failing. */
export function overlap(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0
  let n = 0
  for (const w of a) if (b.has(w)) n++
  return n / Math.min(a.size, b.size)
}

const SAME = 0.5

export interface Written {
  /** The person: one person counts once however often they wrote. */
  person: string
  text: string
}

/**
 * Groups of what several people wrote about the same thing: two texts belong together when at least half the words of
 * the shorter one are in the other and they share two words or more. A group needs `minPeople` different people.
 * Biggest groups first; `common` lists the words most of the group used.
 */
export function groupSimilar<T extends Written>(items: T[], minPeople = 2): { items: T[]; people: number; common: string[] }[] {
  const sets = items.map(i => words(i.text))
  const parent = items.map((_, i) => i)
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])))
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (items[i].person === items[j].person) continue
      const shared = [...sets[i]].filter(w => sets[j].has(w)).length
      if (shared >= 2 && overlap(sets[i], sets[j]) >= SAME) parent[root(j)] = root(i)
    }
  }
  const groups = new Map<number, number[]>()
  items.forEach((_, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), i]))
  return [...groups.values()]
    .map(ix => {
      const people = new Set(ix.map(i => items[i].person)).size
      const tally = new Map<string, number>()
      for (const i of ix) for (const w of sets[i]) tally.set(w, (tally.get(w) ?? 0) + 1)
      const common = [...tally.entries()].filter(([, n]) => n >= Math.max(2, Math.ceil(ix.length / 2))).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 4).map(([w]) => w)
      return { items: ix.map(i => items[i]), people, common }
    })
    .filter(g => g.people >= minPeople)
    .sort((a, b) => b.people - a.people || b.items.length - a.items.length)
}

/** Incidents ranked by how close their title, area and reports are to `text`; those sharing nothing are left out. */
export function rankBySimilarity<T>(text: string, list: T[], textOf: (x: T) => string): T[] {
  const mine = words(text)
  return list
    .map(x => ({ x, score: overlap(mine, words(textOf(x))) }))
    .filter(s => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(s => s.x)
}

// Words that point to one area; five letters or more also match longer forms (deliver → delivery, delivered).
const AREA_WORDS: [IncidentArea, string[]][] = [
  ['storefront', ['storefront', 'website', 'homepage', 'theme', 'banner']],
  ['checkout', ['checkout', 'cart', 'carts', 'coupon']],
  ['payments', ['payment', 'upi', 'razorpay', 'refund', 'payout', 'gateway']],
  ['orders', ['order', 'shipping', 'shipment', 'deliver', 'courier', 'shiprocket', 'tracking', 'awb']],
  ['admin', ['admin', 'dashboard', 'inventory']],
  ['messages', ['whatsapp', 'sms', 'email', 'otp', 'message', 'notification']],
  ['domains', ['domain', 'dns', 'ssl', 'certificate']],
  ['billing', ['billing', 'subscription', 'wallet', 'plan', 'plans']],
]

/** The area a text is about, only when its words point to exactly one; otherwise null. */
export function guessArea(text: string): IncidentArea | null {
  const ws = [...words(text)]
  const hit = AREA_WORDS.filter(([, keys]) => ws.some(w => keys.some(k => w === k || (k.length >= 5 && w.startsWith(k)))))
  return hit.length === 1 ? hit[0][0] : null
}

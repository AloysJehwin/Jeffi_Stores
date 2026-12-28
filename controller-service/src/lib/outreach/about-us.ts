import { SHOWCASE_TRIAL_DAYS } from '@/lib/showcase/types'
import { customDesignOn, spokenPrice } from './offer'

// What every Jeffi Stores agent that speaks with a business knows about us: the one source. Prices come from offer.ts,
// never typed here; a store's price is live (compute floor prices), so the agent leaves it to the team. The AI Agent
// step shows these lines (node-manifest/ai.ts) and adds its own after them.

/** Where a lead's number came from, by the run's source input or the contact's source. */
const FROM: Record<string, string> = {
  google_maps: "from their business's listing on Google Maps",
  google_places: "from their business's listing on Google Maps",
  justdial: "from their business's listing on Justdial",
  indiamart: "from their business's listing on IndiaMART",
  instagram: "from their business's Instagram page",
  open_map: "from their business's listing on OpenStreetMap, a public map",
  referral: 'from someone who knows their business and suggested them to us',
}
// Any other source (a walk-in, a sheet, "other"): we say no more than we know.
const UNKNOWN = 'our team put it on our list of businesses to call; you do not know more, and our team can tell them on WhatsApp'

/** "from their business's listing on Google Maps"; what we can say when the source names no listing. */
export const numberFrom = (source: string | null | undefined): string => FROM[String(source ?? '').trim().toLowerCase()] ?? UNKNOWN

export const ABOUT_US_HEADING = 'WHAT YOU KNOW ABOUT US'

/**
 * The facts, one line each. `source`: the lead's, for where their number came from (undefined: told generally, as the
 * step shows it). `has`: the agent's tools; a line names a tool only when the agent has it.
 */
export function aboutUsLines(source?: string | null, has?: ReadonlySet<string>): string[] {
  const can = (tool: string) => !has || has.has(tool)
  const from = source === undefined ? `told from the lead's source, for example ${FROM.google_maps}` : numberFrom(source)
  return [
    '- Who we are: Jeffi Stores, an Indian company that makes websites and online stores for small businesses.',
    '- Their website (we call it a Showcase): one page for their business with what they offer, photos, reviews, opening hours, the address with a map, and buttons to call or WhatsApp them.',
    `- What it costs: making it costs nothing and needs no card. Once it is live the first ${SHOWCASE_TRIAL_DAYS} days are free, then it is ${spokenPrice('showcase_site')} a month. Nothing is charged by itself: if they do not pay when the free days end, the site just goes offline, and paying brings it back.`,
    `- Free: making it, the preview, their own photos and every change of look. Only if they ask: a picture made by AI is ${spokenPrice('showcase_picture')}.`,
    `- Language of the site: every site is made in English, and nobody is asked which language it should be. Only if they ask for it in another language, or in two: say honestly that it is made in English and that more languages can be switched on from their dashboard as an add-on, ${spokenPrice('showcase_multilingual')} a month. Never offer it yourself.`,
    '- Changes on a call: another look, colours, another version of a part of the page or a changed detail shows within a second or two, and is free; new words take a few seconds. Never a whole new design on a call.',
    customDesignOn()
      ? `- Something no ready-made design can do: say honestly, in one sentence, that it can be made for them as a custom design, once ${spokenPrice('showcase_redesign')}, from their dashboard, and that their wish is noted. Never offer it yourself.`
      : '- Something no ready-made design can do: say that their wish is noted for our team. Never promise it, and name no design or price for it.',
    `- An online store adds their products with prices, a cart, payment by UPI, cards or cash on delivery, delivery booking and GST bills. It is a paid plan, priced by its size, and needs their PAN, a GST certificate or another registration proof, and a bank account. Its price: ${can('askTeam') ? 'call askTeam, and our team tells them' : 'our team tells them'}.`,
    '- Changes: they tell us, on this call or on WhatsApp, and we make them; once they sign in from the link we send, they can change it themselves too.',
    '- Stopping: there is nothing to cancel in the free days. Once they pay, they can turn autopay off in their dashboard, and the site stays online to the end of the paid month.',
    `- Where we got their number: ${from}.${can('optOut') ? ' If they want no more calls or messages, call optOut.' : ''}`,
    '- Person or AI: you are our AI assistant. Say so whenever they ask, and never deny it.',
    `- Someone from our team: they can ask for a person on WhatsApp at any time${can('handOff') ? '; if they want one now, call handOff' : ''}.`,
  ]
}

/** The block a prompt carries: the facts, then the step's own additions (the team's words, a line each). */
export function aboutUsBlock(opts: { source?: string | null; has?: ReadonlySet<string>; extra?: string | null } = {}): string {
  const extra = (opts.extra ?? '').split('\n').map(l => l.trim().replace(/^[-•*]\s*/, '')).filter(Boolean).map(l => `- ${l}`)
  return [
    `${ABOUT_US_HEADING} (when they ask, answer from this in one or two short sentences, then go back to where you were; a question about us is never a reason to end. Where your steps above leave prices to our team, so do you.)`,
    ...aboutUsLines(opts.source === undefined ? null : opts.source, opts.has),
    ...(extra.length ? ['From our team:', ...extra] : []),
  ].join('\n')
}

/** What the AI Agent step shows under "What the agent knows about us". */
export const aboutUsNotice = (): string =>
  ['Every agent that talks with a business about us knows this, in this workflow and every other; a shop’s agent for its own customers does not.', ...aboutUsLines()].join('\n')

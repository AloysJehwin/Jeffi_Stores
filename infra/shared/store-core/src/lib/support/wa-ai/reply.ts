import 'server-only'
import { currencySymbol, formatMoney, INDIA_REGION } from '@jeffi/i18n'
import { storeLocaleForPrompt, type PromptLocale } from '@/lib/catalog/brand'
import { aiChat } from '@/lib/shared/ai-client'
import { askedPrice, type AskedPrice } from '@/lib/catalog/asked-price'
import { languageLabel } from '../types'
import type { CatalogMatch, ExtractedItem, InboxIntent } from '../inbox-types'
import { storeAmounts } from './amounts'

// The suggested reply: written by the model from the facts below ONLY, then every amount and link in it is
// checked against those facts (the price guard) before staff ever see it.

export interface ReplyOrder {
  number: string
  status: string
  paymentStatus: string | null
  total: number
}

export interface ReplyFacts {
  intent: InboxIntent
  brand: string
  customerName: string | null
  lang: string | null
  items: ExtractedItem[]
  orders: ReplyOrder[]
  /** The customer's own words, for the language and tone. */
  customerText: string
}

const INR = INDIA_REGION.currency
const RUPEE = currencySymbol(INR)
const AMOUNT_RE = new RegExp(String.raw`(?:${RUPEE}|\brs\.?|\binr)\s*(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s*(?:${RUPEE}|\brs\b\.?|\brupees?\b|\binr\b|\/-)`, 'gi')
const URL_RE = /https?:\/\/\S+/gi

const cents = (n: number) => Math.round(n * 100)

/** Every amount written in a text: rupees in an Indian store, else amounts in the store's currency. */
export function amountsIn(text: string, currency: string = INR): number[] {
  if (currency !== INR) return storeAmounts(text, currency).amounts
  const out: number[] = []
  for (const m of text.matchAll(AMOUNT_RE)) {
    const n = Number((m[1] ?? m[2]).replace(/,/g, ''))
    if (Number.isFinite(n)) out.push(n)
  }
  return out
}

const splitSentences = (line: string): string[] => line.split(/(?<=[.!?।])\s+/).filter(s => s.trim())

/**
 * The price guard: drops every sentence that names an amount which is not one of `allowedAmounts` (matched
 * prices, an order's total) or a link which is not one of `allowedUrls`. Outside India an amount in any other
 * currency than the store's is always dropped. Returns what is left, tidied.
 */
// Discounts and offers are never the model's to give (any language the inbox sees).
const DISCOUNT_RE = /\d+\s*%|\b(discount|off on|% off|offer|cashback|coupon|free delivery|free shipping)\b|छूट|डिस्काउंट|ऑफ़र|தள்ளுபடி|ஆஃபர்/i

export function guardReply(text: string, allowedAmounts: number[], allowedUrls: string[] = [], currency: string = INR): { text: string; dropped: number } {
  const ok = new Set(allowedAmounts.map(cents))
  const urls = new Set(allowedUrls.map(u => u.replace(/[.,)]+$/, '')))
  const priced = (s: string) => {
    if (currency === INR) return amountsIn(s).some(a => !ok.has(cents(a)))
    const found = storeAmounts(s, currency)
    return found.foreign || found.amounts.some(a => !ok.has(cents(a)))
  }
  let dropped = 0
  const lines = text.split('\n').map(line => {
    if (!line.trim()) return ''
    return splitSentences(line)
      .filter(s => {
        const bad = priced(s) || (s.match(URL_RE) ?? []).some(u => !urls.has(u.replace(/[.,)]+$/, ''))) || DISCOUNT_RE.test(s)
        if (bad) dropped++
        return !bad
      })
      .join(' ')
  })
  return { text: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(), dropped }
}

// Whole amounts without decimals, as staff write them ("₹1,299", "€1,299").
const price = (n: number, currency: string) => formatMoney(n, { currency, ...(n % 1 ? {} : { fractionDigits: 0 }) })

/** What the shop asks for a match; one kept from before that was read has a piece's price only. */
const askedOf = (m: CatalogMatch): AskedPrice => m.asked ?? { price: m.price }

function factsBlock(f: ReplyFacts, withPrices: boolean, currency: string): string {
  const lines: string[] = []
  if (f.items.length) {
    lines.push('Customer asked for:')
    f.items.forEach((it, i) => {
      const ask = `${it.qty ? `${it.qty}${it.unit ? ` ${it.unit}` : ''} ` : ''}${it.name || it.text}`
      lines.push(`${i + 1}. ${ask}`)
      if (!it.matches.length) lines.push('   - no catalogue match')
      for (const m of it.matches.slice(0, 2)) {
        const stock = /out/i.test(m.stockStatus) || m.stockQty === 0 ? 'out of stock' : 'in stock'
        lines.push(`   - ${m.name}${withPrices ? `, ${askedPrice(askedOf(m), n => price(n, currency))}` : ''}, ${stock}${m.url ? `, ${m.url}` : ''}`)
      }
    })
  }
  if (f.orders.length) {
    lines.push('Their open orders:')
    for (const o of f.orders) lines.push(`- #${o.number}: ${o.status}${o.paymentStatus ? `, payment ${o.paymentStatus}` : ''}${withPrices ? `, total ${price(o.total, currency)}` : ''}`)
  }
  return lines.join('\n')
}

const INTENT_GUIDE: Record<InboxIntent, string> = {
  product_enquiry: 'Answer from the product facts. If there is no match, ask ONE clarifying question (size, material, quantity or a photo).',
  quote_request: 'Say you will prepare the quotation. If an item has no match or is unclear, ask ONE question. Do not state any price.',
  order_status: 'Give the status of the order(s) listed. If none is listed, ask for the order number.',
  payment_proof: 'Thank them and say the payment will be checked. Do not confirm it is received.',
  complaint: 'Apologise briefly, say the team will look into it and ask for the order number or a photo if useful. Promise nothing.',
  greeting: 'Greet them warmly and ask how you can help.',
  other: 'Reply helpfully in one or two lines; if unclear, ask what they need.',
}

async function write(f: ReplyFacts, withPrices: boolean, loc: PromptLocale): Promise<string> {
  const lang = f.lang ? languageLabel(f.lang) : ''
  const packs = f.items.some(i => i.matches.slice(0, 2).some(m => m.asked?.pack))
  const r = await aiChat({
    feature: 'wa_inbox_reply',
    modelHint: 'copy',
    temperature: 0.3,
    maxTokens: 400,
    messages: [
      {
        role: 'system',
        content: [
          `You write WhatsApp replies for ${f.brand}, a shop in ${loc.country}, as its staff.`,
          'Use ONLY the facts given. Never invent or guess prices, discounts, availability, delivery dates or product details; if a fact is not given, do not state it.',
          withPrices ? `Quote a price only as written in the facts (${loc.sign} amount exactly as given${packs ? ', and for which pack' : ''}).` : 'Do not mention any price or amount.',
          'Plain WhatsApp text, at most 4 short lines, no markdown headings or tables. Links as the plain url on its own line, only urls from the facts.',
          `Reply in ${lang || "the customer's language"}, in the script and style the customer writes (romanised Tamil/Hindi stays romanised).`,
          f.customerName ? `The customer's name is ${f.customerName}.` : '',
          `Intent: ${f.intent}. ${INTENT_GUIDE[f.intent]}`,
          'Output only the reply text.',
        ]
          .filter(Boolean)
          .join('\n'),
      },
      { role: 'user', content: `Customer wrote:\n${f.customerText.slice(0, 1500) || '(media only)'}\n\nFacts:\n${factsBlock(f, withPrices, loc.currency) || '(none)'}` },
    ],
  })
  return r.content.trim().replace(/^["“]|["”]$/g, '').trim()
}

/** The reply for staff to send, or null when nothing grounded survives the price guard. Throws when the model is unavailable. */
export async function suggestReply(f: ReplyFacts): Promise<string | null> {
  const loc = await storeLocaleForPrompt()
  const prices = [...f.items.flatMap(i => i.matches.slice(0, 2).map(m => askedOf(m).price)), ...f.orders.map(o => o.total)]
  const urls = f.items.flatMap(i => i.matches.map(m => m.url).filter((u): u is string => !!u))
  const first = guardReply(await write(f, true, loc), prices, urls, loc.currency)
  if (first.text) return first.text
  const second = guardReply(await write(f, false, loc), [], urls, loc.currency)
  return second.text || null
}

/** A short thank-you after a quotation was accepted. Never states an amount. */
export async function thankYouReply(p: { brand: string; lang: string | null; quoteNumber: string; customerName: string | null }): Promise<string | null> {
  const lang = p.lang ? languageLabel(p.lang) : ''
  const loc = await storeLocaleForPrompt()
  const r = await aiChat({
    feature: 'wa_inbox_reply',
    modelHint: 'copy',
    temperature: 0.3,
    maxTokens: 200,
    messages: [
      {
        role: 'system',
        content: `You write a WhatsApp reply for ${p.brand}, a shop in ${loc.country}. The customer just accepted quotation ${p.quoteNumber}. Thank them in 1-2 short lines and say the team will take it forward. Do not mention any amount, date or delivery promise. Reply in ${lang || 'English'}. Output only the reply text.`,
      },
      { role: 'user', content: p.customerName ? `Customer: ${p.customerName}` : 'Customer' },
    ],
  })
  return guardReply(r.content.trim(), [], [], loc.currency).text || null
}

/** A short nudge for a quotation nobody answered. Never states an amount. */
export async function followUpNudge(p: { brand: string; lang: string | null; quoteNumber: string; customerName: string | null }): Promise<string | null> {
  const lang = p.lang ? languageLabel(p.lang) : ''
  const loc = await storeLocaleForPrompt()
  const r = await aiChat({
    feature: 'wa_inbox_followup',
    modelHint: 'copy',
    temperature: 0.4,
    maxTokens: 200,
    messages: [
      {
        role: 'system',
        content: `You write a gentle WhatsApp follow-up for ${p.brand}, a shop in ${loc.country}. We sent the customer quotation ${p.quoteNumber} and they have not answered. In 1-2 short lines ask if they have questions or want changes, and that they can reply here to accept. Do not mention any amount, discount, deadline or urgency. Reply in ${lang || 'English'}. Output only the reply text.`,
      },
      { role: 'user', content: p.customerName ? `Customer: ${p.customerName}` : 'Customer' },
    ],
  })
  return guardReply(r.content.trim(), [], [], loc.currency).text || null
}

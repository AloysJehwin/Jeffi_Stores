import { redactString } from '../outreach/workflows/redact'
import type { DetailSection } from './types'

// A page of the controller as a Slack message (Block Kit). Slack's limits: 150 characters in a header, 3,000 in a
// section, 10 fields of 2,000 in one, 50 blocks in a message.

const MAX_DETAIL_BLOCKS = 44
const SECTION = 2900
const FIELD = 1900

export interface SlackMessage {
  title: string
  url: string
  sender: string
  note?: string
  details?: DetailSection[]
}

type Block = Record<string, unknown>

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
/** Slack reads &, < and > as markup; anything that looks like a credential is blanked. */
const esc = (s: string) => redactString(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const plain = (s: string, n: number) => ({ type: 'plain_text', text: clip(redactString(s), n), emoji: false })
const mrkdwn = (text: string) => ({ type: 'mrkdwn', text })
const section = (text: string): Block => ({ type: 'section', text: mrkdwn(text) })
const bold = (s: string) => `*${esc(s).replace(/\*/g, '')}*`

function rowLine(row: string[], columns: string[] | undefined): string {
  const [first = '', ...rest] = row
  const others = rest.flatMap((v, i) => (v ? [columns?.[i + 1] ? `${esc(columns[i + 1])}: ${esc(v)}` : esc(v)] : []))
  return clip([first && bold(first), ...others].filter(Boolean).join(' · '), SECTION)
}

/** Lines in as few sections as fit. */
function paragraphs(lines: string[]): Block[] {
  const out: string[] = []
  for (const line of lines) {
    const last = out.at(-1)
    if (last !== undefined && last.length + line.length + 1 <= SECTION) out[out.length - 1] = `${last}\n${line}`
    else out.push(line)
  }
  return out.map(section)
}

function detailBlocks(d: DetailSection): Block[] {
  const blocks: Block[] = []
  const lines: string[] = []
  if (d.heading) lines.push(bold(clip(d.heading, 200)))
  if (d.text) lines.push(clip(esc(d.text), SECTION))
  lines.push(...(d.rows ?? []).map(r => rowLine(r, d.columns)).filter(Boolean))
  if (d.more) lines.push(`_${d.more} more on the page_`)
  blocks.push(...paragraphs(lines))
  const facts = (d.facts ?? []).filter(([k, v]) => k && v)
  for (let i = 0; i < facts.length; i += 10) blocks.push({ type: 'section', fields: facts.slice(i, i + 10).map(([k, v]) => mrkdwn(clip(`${bold(k)}\n${esc(v)}`, FIELD))) })
  return blocks
}

/** The message's blocks, and the plain line notifications show. */
export function slackMessage(m: SlackMessage): { text: string; blocks: Block[] } {
  const details = (m.details ?? []).flatMap(detailBlocks)
  const cut = details.length > MAX_DETAIL_BLOCKS
  return {
    text: clip(esc(m.title), 300),
    blocks: [
      { type: 'header', text: plain(m.title, 150) },
      ...(m.note ? [section(clip(esc(m.note), SECTION))] : []),
      ...details.slice(0, MAX_DETAIL_BLOCKS),
      { type: 'context', elements: [mrkdwn(`Sent from the controller by ${esc(m.sender)}${cut ? ' · shortened, the page has more' : ''}`)] },
      { type: 'actions', elements: [{ type: 'button', text: plain('Open in the controller', 75), url: m.url }] },
    ],
  }
}

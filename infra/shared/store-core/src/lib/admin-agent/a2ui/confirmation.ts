// One surface per proposed change, whatever its kind: the preview, the confirmation sentence,
// Approve / Reject, then the outcome. Built in the browser so it follows the change's status.

import { formatMoney, INDIA_REGION } from '@jeffi/i18n'
import { fmtMoney, humanizeKind, parseNumber } from '@/lib/admin-agent/format'
import type { ActionStatus, ProposedAction } from '@/hooks/useAdminAgentChat'
import { button, card, col, divider, event, flatten, icon, openUrl, row, surface, text, unflatten, type Node } from './build'
import { blockToNode, bold, esc, type Data } from './from-blocks'
import { A2UI_LIMITS, isA2uiBlock, originOf, safeLinkUrl, type A2uiMessage, type Tone } from './protocol'

const PREVIEW_TYPES = new Set(['document', 'change_summary'])

/**
 * For chats stored before previews lived on the action: moves a turn's document / change_summary
 * blocks into their action's card (all of them for a single action, by order when the counts match).
 */
export function splitProposalBlocks<B extends { type: string }, A extends { id: string; blocks?: B[] }>(
  blocks: B[] | undefined,
  actions: A[] | undefined
) {
  const all = blocks || []
  const byAction: Record<string, B[]> = {}
  for (const a of actions || []) if (a.blocks?.length) byAction[a.id] = a.blocks
  const open = (actions || []).filter(a => !a.blocks?.length)
  const idx = all.map((b, i) => (PREVIEW_TYPES.has(b.type) ? i : -1)).filter(i => i >= 0)
  if (!open.length || !idx.length || (open.length > 1 && open.length !== idx.length)) return { rest: all, byAction }
  idx.forEach((bi, k) => {
    const id = (open.length === 1 ? open[0] : open[k]).id
    ;(byAction[id] ||= []).push(all[bi])
  })
  const taken = new Set(idx)
  return { rest: all.filter((_, i) => !taken.has(i)), byAction }
}

interface Outcome {
  text?: string
  href?: string
  linkLabel?: string
}

/** A one-line summary and a link from an executed action's result, when it carries one. */
export function describeResult(kind: string, result: unknown): Outcome | null {
  if (!result || typeof result !== 'object') return null
  const r = result as Record<string, unknown>
  const str = (k: string) => (typeof r[k] === 'string' && r[k] ? (r[k] as string) : null)
  const total = parseNumber(r.total ?? r.totalAmount ?? r.total_amount)
  // A store abroad names its currency in the result.
  const currency = typeof r.currency === 'string' && /^[A-Z]{3}$/.test(r.currency) && r.currency !== INDIA_REGION.currency ? r.currency : null
  const money = total == null ? null : currency ? formatMoney(total, { currency, locale: 'en' }) : fmtMoney(total)
  const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ') || undefined

  if (str('quotationId'))
    return {
      text: join(`Quotation ${str('quoteNumber') ?? ''} created`.replace(/\s+/g, ' '), money),
      href: `/admin/quotations/${str('quotationId')}`,
      linkLabel: 'Open quotation',
    }
  if (str('invoiceId'))
    return { text: join(str('invoiceNumber') && `Invoice ${str('invoiceNumber')}`, money), href: `/admin/invoices/${str('invoiceId')}/view`, linkLabel: 'Open invoice' }
  if (str('orderId'))
    return { text: join(str('orderNumber') && `Order ${str('orderNumber')}`, money), href: `/admin/orders/${str('orderId')}/view`, linkLabel: 'Open order' }
  const productId = str('productId') ?? (/product/.test(kind) ? str('id') : null)
  if (productId) return { text: join(str('summary'), str('name')), href: `/admin/products/${productId}`, linkLabel: 'Open product' }
  if (str('customerId')) return { text: join(str('summary'), str('title')), href: `/admin/customers/${str('customerId')}/view`, linkLabel: 'Open customer' }
  const href = str('href')
  return {
    text: join(str('summary'), str('sentTo') && `Sent to ${str('sentTo')}`, str('code') && `Code ${str('code')}`, money),
    href: href && href.startsWith('/admin') ? href : undefined,
  }
}

const STATE: Record<ActionStatus, { label: string; tone: Tone }> = {
  proposed: { label: 'Needs approval', tone: 'warn' },
  approving: { label: 'Working', tone: 'info' },
  approved: { label: 'Done', tone: 'success' },
  failed: { label: 'Failed', tone: 'danger' },
  rejected: { label: 'Rejected', tone: 'neutral' },
}

/** The preview blocks as nodes: surfaces the server built, or blocks from older chats. */
function previewNodes(blocks: unknown[], data: Data): Node[] {
  return blocks.flatMap((block, i) => {
    try {
      if (isA2uiBlock(block)) {
        if (originOf(block.messages) !== 'server') return []
        for (const m of block.messages) Object.assign(data, m.updateDataModel?.value ?? {})
        const node = unflatten(block.messages.flatMap(m => m.updateComponents?.components ?? []))
        return node ? [node] : []
      }
      const node = blockToNode(block, data, `p${i}`)
      return node ? [node] : []
    } catch {
      return []
    }
  })
}

function footer(action: ProposedAction, canDecide: boolean): Node | null {
  const actionId = action.id
  switch (action.status) {
    case 'proposed':
      return canDecide
        ? row([
            button(row([icon('check'), text('Approve')], { align: 'center' }), event('approve_action', { actionId }), { variant: 'primary', weight: 1 }),
            button(row([icon('close'), text('Reject')], { align: 'center' }), event('reject_action', { actionId }), { weight: 1 }),
          ])
        : null
    case 'approving':
      return row([icon('refresh'), text(action.decision === 'reject' ? 'Rejecting…' : 'Executing…', { caption: true })], { align: 'center' })
    case 'approved': {
      const outcome = describeResult(action.kind, action.result)
      const url = safeLinkUrl(outcome?.href)
      const summary = `**Executed**${outcome?.text ? ` — ${esc(outcome.text)}` : ''}`
      return card(
        row(
          [
            icon('check', { tone: 'success' }),
            text(summary, { weight: 1, hints: { tone: 'success' } }),
            url ? button(outcome?.linkLabel ?? 'Open', openUrl(url), { variant: 'borderless' }) : null,
          ],
          { align: 'center' }
        ),
        { tone: 'success' }
      )
    }
    case 'failed':
      return card(
        row(
          [
            icon('error', { tone: 'danger' }),
            text(`**Failed** — ${esc(action.error || 'unknown error')}`, { weight: 1, hints: { tone: 'danger' } }),
          ],
          { align: 'center' }
        ),
        { tone: 'danger' }
      )
    case 'rejected':
      return text('Rejected — nothing was changed', { caption: true })
    default:
      return null
  }
}

export const confirmationId = (actionId: string) => `action_${actionId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60)}`

export function confirmationSurface(action: ProposedAction, opts: { canDecide: boolean; blocks?: unknown[] }): A2uiMessage[] {
  const state = STATE[action.status] ?? STATE.proposed
  const build = (withPreview: boolean): A2uiMessage[] => {
    const data: Data = {}
    const preview = withPreview ? previewNodes(opts.blocks ?? action.blocks ?? [], data) : []
    const end = footer(action, opts.canDecide)
    const root = card(
      col(
        [
          row(
            [
              icon('lock'),
              text(bold(humanizeKind(action.kind) || 'Proposed action'), { caption: true, weight: 1 }),
              text(state.label, { caption: true, hints: { badge: true, tone: state.tone } }),
            ],
            { align: 'center' }
          ),
          divider(),
          ...preview,
          action.confirmation ? text(bold(action.confirmation)) : null,
          end,
        ]
      ),
      { tone: state.tone === 'neutral' ? undefined : state.tone }
    )
    return surface({ kind: 'action', id: confirmationId(action.id), origin: 'server', components: flatten(root), data })
  }

  const full = build(true)
  const tooBig =
    (full[1].updateComponents?.components.length ?? 0) > A2UI_LIMITS.components || JSON.stringify(full).length > A2UI_LIMITS.bytes
  return tooBig ? build(false) : full
}

import { buttonLabels } from '../nodes/channels'
import { callContext } from '../nodes/shared'
import type { NodeContext } from '../nodes/types'
import type { DryFn } from './contract'

// What each sending node would do, from its rendered config. Pure; dry-run.ts calls these before an executor runs.

export const maskedPhone = (p: string | null | undefined): string | null => (p ? `${'•'.repeat(Math.max(0, p.length - 4))}${p.slice(-4)}` : null)
const str = (v: unknown, max = 2000) => String(v ?? '').slice(0, max)
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
/** The number the node reaches: its rendered `to`, else the run's recipient. */
const toOf = (ctx: NodeContext) => maskedPhone(ctx.contact.phone || str(ctx.config.to, 40) || null)

const wa = (kind: string, extra: (ctx: NodeContext) => Record<string, unknown> = () => ({})): DryFn => ctx => ({ channel: 'whatsapp', kind, to: toOf(ctx), ...extra(ctx) })
const templated = (channel: string): DryFn => ctx => ({ channel, kind: 'template', to: toOf(ctx), template: ctx.config.template ?? null, variables: obj(ctx.config.variables) })
const agentSend: DryFn = ctx => ({ channel: 'agent', to: toOf(ctx), agent: ctx.config.skillId ?? ctx.config.agents ?? null, instruction: str(ctx.config.instruction), inputs: obj(ctx.config.inputs) })

export const DRY: Record<string, DryFn> = {
  'whatsapp.template': templated('whatsapp'),
  'sms.template': templated('sms'),
  'whatsapp.text': wa('text', ctx => ({ text: str(ctx.config.text, 4000) })),
  'link.send': wa('link', ctx => ({ link: ctx.config.link ?? 'preview' })),
  'whatsapp.media': wa('', ctx => ({ kind: ctx.config.mediaKind === 'document' ? 'document' : 'image', url: str(ctx.config.url), caption: str(ctx.config.caption, 1000), filename: str(ctx.config.filename, 100) })),
  'whatsapp.buttons': wa('buttons', ctx => ({ body: str(ctx.config.body, 1024), buttons: buttonLabels(ctx.config.buttons) })),
  'email.send': ctx => ({ channel: 'email', to: str(ctx.config.to, 200), subject: str(ctx.config.subject, 200), body: str(ctx.config.body, 5000) }),
  'ai.respond': wa('ai_text', ctx => ({ instruction: str(ctx.config.instruction), agent: ctx.config.skillId ?? null, note: 'The AI writes the text when it really runs.' })),
  'ai.agent': agentSend,
  'agent.team': agentSend,
  'call.place': ctx => ({
    channel: 'voice',
    to: maskedPhone(ctx.contact.phone || String(ctx.config.to ?? '')),
    agent: ctx.config.skillId,
    context: callContext(ctx).facts,
    instruction: ctx.config.instruction || undefined,
    language: ctx.config.language || undefined,
  }),
  'showcase.publish': wa('publish_site', () => ({ note: 'Takes the Showcase site live and sends the live and claim links.' })),
  'store.payment_link': wa('payment_link'),
  'store.review_request': wa('review_request'),
  'store.product_link': wa('product_link'),
  'store.checkout_link': wa('checkout_link'),
}

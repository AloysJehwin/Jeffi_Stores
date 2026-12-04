import { aiChat } from '@/lib/shared/ai-client'
import { deniesBeingAi } from '../../agent/guards'
import { getAgent } from '../../agent/skill/store'
import { transcript } from '../../agent/wa-lines'
import { LINES } from '../../prompt'
import { asLanguage } from '../../prompt'
import type { NodeResult } from '../types'
import { sendOnce } from './send-once'
import { attributeMessage, callTool, errText, fromTool } from './shared'
import type { NodeExecutor } from './types'

// Channel nodes: each one is a tool call, so consent, the 24-hour window, quotas and the audit row are the tools' own.
// The engine has already applied the workflow gate (opt-out, hand-off, program switch, phone lock) before these run.

const sent = (ctx: Parameters<NodeExecutor['execute']>[0], since: Date) => attributeMessage(ctx, since)

// A replayed step (a crash after the send, before the step was saved) takes the ok exit without sending again; see send-once.ts.
const REPLAYED: NodeResult = { kind: 'next', port: 'ok', output: { ok: true, replayed: true } }
// The node's "Send from": platform is the ecom number, store the customer number, auto leaves the default rule.
async function withSender<T>(from: unknown, fn: () => Promise<T>): Promise<T> {
  const sender = from === 'platform' ? 'ecom' : from === 'store' ? 'customer' : undefined
  return sender ? (await import('../../whatsapp')).withWaSender(sender, fn) : fn()
}

const once = (ctx: Parameters<NodeExecutor['execute']>[0], channel: 'whatsapp' | 'other', send: () => Promise<NodeResult>) => sendOnce(ctx, { channel, replayed: REPLAYED }, send)

export const whatsappTemplate: NodeExecutor = {
  execute: ctx => once(ctx, 'whatsapp', async () => {
    const t0 = new Date(ctx.now.getTime() - 1000)
    const vars = (ctx.config.variables && typeof ctx.config.variables === 'object' ? ctx.config.variables : {}) as Record<string, unknown>
    // The tool fills every template detail itself; only "missing" (details_needed) takes a value from the node.
    const missing = typeof vars.missing === 'string' && vars.missing.trim() ? vars.missing.split(',').map(s => s.trim()).filter(Boolean).slice(0, 8) : undefined
    const out = await withSender(ctx.config.from, () => callTool(ctx, 'sendWhatsAppTemplate', { template: ctx.config.template, ...(missing ? { missing } : {}) }))
    if (out.ok) await sent(ctx, t0)
    return fromTool(out)
  }),
}

export const whatsappText: NodeExecutor = {
  execute: ctx => once(ctx, 'whatsapp', async () => {
    const t0 = new Date(ctx.now.getTime() - 1000)
    const out = await withSender(ctx.config.from, () => callTool(ctx, 'sendWhatsAppText', { text: ctx.config.text }))
    if (out.ok) await sent(ctx, t0)
    return fromTool(out)
  }),
}

export const smsTemplate: NodeExecutor = {
  execute: ctx => once(ctx, 'other', async () => fromTool(await callTool(ctx, 'sendSms', { template: ctx.config.template }))),
}

export const linkSend: NodeExecutor = {
  execute: ctx => once(ctx, 'whatsapp', async () => {
    const t0 = new Date(ctx.now.getTime() - 1000)
    const out = await callTool(ctx, 'sendLink', { kind: ctx.config.link })
    if (out.ok) await sent(ctx, t0)
    return fromTool(out)
  }),
}

/** Writes one message with the gateway model from the instruction and the chat so far, then sends it as free text. */
export const aiRespond: NodeExecutor = {
  execute: ctx => once(ctx, 'whatsapp', async () => {
    const t0 = new Date(ctx.now.getTime() - 1000)
    try {
      const language = asLanguage(ctx.config.language || ctx.contact.language)
      const given = (ctx.run.context.trigger.data ?? {}) as Record<string, unknown>
      const who = [given.owner_name, given.name, given.business_name, ctx.contact.owner_name].find((v): v is string => typeof v === 'string' && !!v.trim())?.trim()
      let voice = ''
      if (typeof ctx.config.skillId === 'string' && ctx.config.skillId) {
        const a = await getAgent(ctx.config.skillId)
        if (a) voice = `\nSpeak as this agent: ${a.resolved.skill.meta.title}${a.resolved.skill.meta.description ? `. ${a.resolved.skill.meta.description}` : ''}`
      }
      const history = await transcript(ctx.contact.id)
      const r = await aiChat({
        feature: 'outreach_workflow',
        modelHint: 'agent',
        cacheNamespace: 'platform',
        noCache: true,
        temperature: 0.4,
        maxTokens: 300,
        messages: [
          {
            role: 'system',
            content: `You write one short WhatsApp message to ${who ?? 'a customer'} for a business. Plain text only: no links, no markdown. Write in the language with code "${language}". Never say or hint that you are a person or that you are not an AI.${voice}\nReply with the message only.`,
          },
          ...history,
          { role: 'user', content: `Write the next message. What it should do: ${String(ctx.config.instruction ?? '')}` },
        ],
      })
      const text = (r.content ?? '').trim().slice(0, 1000)
      if (!text) return { kind: 'next', port: 'error', output: { ok: false, error: 'empty_reply' } }
      if (deniesBeingAi(text)) return { kind: 'next', port: 'error', output: { ok: false, error: 'denies_ai', say: LINES[language].aiAnswer } }
      const out = await callTool(ctx, 'sendWhatsAppText', { text })
      if (out.ok) await sent(ctx, t0)
      const res = fromTool(out)
      return res.kind === 'next' && out.ok ? { ...res, output: { ...res.output, text } } : res
    } catch (e) {
      return { kind: 'next', port: 'error', output: { ok: false, error: errText(e) } }
    }
  }),
}

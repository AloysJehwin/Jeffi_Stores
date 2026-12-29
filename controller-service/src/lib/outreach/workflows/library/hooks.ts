import { AI_VOICE_HOOKS } from '../nodes/ai-voice-hooks'
import type { NodeHooks } from './contract'

// Browser-safe per-type facts. A new node type adds its row here only when it needs one.

const SIDE_EFFECT: NodeHooks = { sideEffect: true }
const NOT_ALONE: NodeHooks = { testAlone: false }
// Connectors: secrets stay unrendered, a dry run describes the post instead of sending it, no phone to lock.
const CHAT: NodeHooks = { keepSecrets: true, sendsWithoutPhone: true }

export const NODE_HOOKS: Record<string, NodeHooks> = {
  'trigger.manual': { noSubject: true },
  'trigger.webhook': { noSubject: true, webhookTrigger: true },
  'trigger.event': { eventTrigger: true },
  'whatsapp.template': { tool: 'sendWhatsAppTemplate' },
  'whatsapp.text': { tool: 'sendWhatsAppText' },
  'whatsapp.media': {},
  'whatsapp.buttons': { dryWait: { event: 'whatsapp.reply', minutes: 1440 } },
  'ai.respond': { tool: 'sendWhatsAppText', agentFields: ['skillId'] },
  'sms.template': { tool: 'sendSms' },
  'link.send': { tool: 'sendLink' },
  'email.send': { sendsWithoutPhone: true },
  'message.send': { tool: ['sendWhatsAppTemplate', 'sendWhatsAppText', 'sendSms'], sendsWithoutPhone: true },
  'contact.update': { tool: 'updateLead', ...SIDE_EFFECT },
  'contact.handoff': { tool: 'handOff', ...SIDE_EFFECT, ...NOT_ALONE },
  'contact.optout': { tool: 'optOut', ...SIDE_EFFECT, ...NOT_ALONE },
  'contact.tag': SIDE_EFFECT,
  // Changes the contact: never tested alone; it records nothing in a dry run itself, and still picks yes or no.
  'contact.consent': NOT_ALONE,
  'contact.note': SIDE_EFFECT,
  'list.add': SIDE_EFFECT,
  'memory.write': SIDE_EFFECT,
  'showcase.publish': { tool: 'publishSite' },
  'showcase.build': { ...SIDE_EFFECT, ...NOT_ALONE },
  'showcase.facts': { ...SIDE_EFFECT, ...NOT_ALONE },
  'showcase.copy': { ...SIDE_EFFECT, ...NOT_ALONE },
  'showcase.pictures': { ...SIDE_EFFECT, ...NOT_ALONE },
  'showcase.compose': { ...SIDE_EFFECT, ...NOT_ALONE },
  'showcase.qa': { ...SIDE_EFFECT, ...NOT_ALONE },
  'showcase.preview': { ...SIDE_EFFECT, ...NOT_ALONE },
  'showcase.change': { ...SIDE_EFFECT, ...NOT_ALONE },
  'store.payment_link': { tool: 'sendPaymentLink' },
  'store.review_request': { tool: 'sendReviewLink' },
  'store.track_shipment': { tool: 'trackShipment' },
  'store.product_search': { tool: 'searchProducts' },
  'store.product_link': { tool: 'sendProductLink' },
  'store.checkout_link': { tool: 'sendCheckoutLink' },
  'store.cod_confirm': { tool: 'confirmCodOrder', ...SIDE_EFFECT },
  'support.ticket': { tool: 'createSupportTicket', ...SIDE_EFFECT, ...NOT_ALONE },
  'notify.staff': { ...SIDE_EFFECT, ...NOT_ALONE },
  'event.emit': { ...SIDE_EFFECT, ...NOT_ALONE },
  'ai.answer': { tool: ['getStoreInfo', 'searchProducts'] },
  'ai.agent': { agentFields: ['skillId'], agent: true, dryWait: { event: 'agent.finished', matchKey: 'jobId', minutes: 4320 } },
  'agent.team': { agentFields: ['agents'], agent: true, dryWait: { event: 'agent.finished', matchKey: 'jobId', minutes: 4320 } },
  'agent.router': { agentFields: ['agents'], ai: true },
  'call.place': { agentFields: ['skillId'], agent: true, dryWait: { event: 'call.ended', matchKey: 'callId', minutes: 60 } },
  // Needs a live inbound call; its dry run parks in the executor.
  'call.answer': { agentFields: ['skillId'], testAlone: false },
  'agent.voice': { agentFields: ['skillId'] },
  'tool.http': { keepSecrets: true },
  tool: { toolField: 'tool' },
  'http.request': { keepSecrets: true, dryRequest: true },
  'slack.message': { ...CHAT, secretFields: ['webhook'] },
  'discord.message': { ...CHAT, secretFields: ['webhook'] },
  'teams.message': { ...CHAT, secretFields: ['webhook'] },
  'telegram.message': { ...CHAT, secretFields: ['botToken', 'chatId'] },
  'sheets.append': { ...CHAT, secretFields: ['credentials', 'spreadsheetId'] },
  // Gmail and Calendar: a dry run records what they would send or book; reads go out. Nothing secret sits in a node (a connection holds it).
  'gmail.send': { sendsWithoutPhone: true },
  'gmail.reply': { sendsWithoutPhone: true },
  'gmail.label': { sendsWithoutPhone: true },
  'gmail.mark_read': { sendsWithoutPhone: true },
  'calendar.create': { sendsWithoutPhone: true },
  'calendar.update': { sendsWithoutPhone: true },
  'calendar.cancel': { sendsWithoutPhone: true },
  'flow.merge': { join: true },
  'flow.parallel': { join: true },
  'flow.loop': { bounded: true },
  'flow.subworkflow': NOT_ALONE,
  'flow.for_each_run': NOT_ALONE,
  'human.approval': NOT_ALONE,
  'human.task': NOT_ALONE,
  // The n8n-style service nodes.
  whatsapp: { tool: ['sendWhatsAppTemplate', 'sendWhatsAppText'], dryWait: { event: 'whatsapp.reply', minutes: 1440 } },
  'whatsapp.ask': { tool: ['sendWhatsAppTemplate', 'sendWhatsAppText'], dryWait: { event: 'whatsapp.reply', minutes: 1440 } },
  sms: { tool: 'sendSms' },
  send_email: { sendsWithoutPhone: true },
  slack: { ...CHAT, secretFields: ['webhook'] },
  discord: { ...CHAT, secretFields: ['webhook'] },
  ms_teams: { ...CHAT, secretFields: ['webhook'] },
  telegram: { ...CHAT, secretFields: ['botToken', 'chatId'] },
  ...AI_VOICE_HOOKS,
}

const EMPTY: NodeHooks = {}
export const hooksOf = (type: string): NodeHooks => (Object.prototype.hasOwnProperty.call(NODE_HOOKS, type) ? NODE_HOOKS[type] : EMPTY)
export const isJoinNode = (type: string): boolean => !!hooksOf(type).join
export const isAgentNode = (type: string): boolean => !!hooksOf(type).agent
export const isEventTrigger = (type: string): boolean => !!hooksOf(type).eventTrigger
export const isWebhookTrigger = (type: string): boolean => !!hooksOf(type).webhookTrigger
export const keepsSecrets = (type: string): boolean => !!hooksOf(type).keepSecrets
export const secretFieldsOf = (type: string): string[] => hooksOf(type).secretFields ?? []

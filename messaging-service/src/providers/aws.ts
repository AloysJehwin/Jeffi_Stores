import {
  SocialMessagingClient,
  SendWhatsAppMessageCommand,
  CreateWhatsAppMessageTemplateCommand,
  CreateWhatsAppMessageTemplateMediaCommand,
  ListWhatsAppMessageTemplatesCommand,
  type TemplateSummary,
} from '@aws-sdk/client-socialmessaging'
import type { PinpointSMSVoiceV2Client, SendTextMessageRequest } from '@aws-sdk/client-pinpoint-sms-voice-v2'
import { defaultIsFailure, execute } from '@jeffi/resilience'
import { cloudTemplate, cloudText, isAwsTemplateRef, parseAwsTemplateRef } from '@jeffi/api-contracts'
import { normalizePhone } from './twilio.js'
import type { SenderOverride } from './senders.js'
import { smsDltEntityId } from './policy.js'

// AWS End User Messaging, ported from the app's lib/shared/messaging/aws-provider.ts: WhatsApp through
// Social Messaging (the Cloud API JSON is passed through to Meta), SMS through SMS-Voice v2. Same call
// shapes as twilio.ts. Env is read per call; a missing id means not configured. A store's own sender
// (tenant_messaging_senders) comes in as `ov` and replaces the env ids; the keys are always the platform's.

// An India DLT sender sends from ap-south-1, the only region with AWS's local DLT route.
export const IN_DLT_REGION = 'ap-south-1'
export const usesPlatformCredentials = (ov?: SenderOverride) => ov?.config.credentials === 'platform'

const env = (ov?: SenderOverride) => ov
  ? {
      region: usesPlatformCredentials(ov) ? IN_DLT_REGION : ov.config.region || process.env.AWS_MESSAGING_REGION || process.env.AWS_REGION || 'us-east-1',
      waPhoneId: ov.config.whatsapp_phone_number_id || '',
      wabaId: ov.config.waba_id || '',
      metaApiVersion: process.env.AWS_WHATSAPP_META_API_VERSION || 'v20.0',
      smsOrigination: ov.config.sms_origination || ov.sender,
      configurationSet: ov.config.configuration_set || '',
      dltEntityId: ov.config.dlt_entity_id || '',
    }
  : {
      region: process.env.AWS_MESSAGING_REGION || process.env.AWS_REGION || 'us-east-1',
      waPhoneId: process.env.AWS_WHATSAPP_PHONE_NUMBER_ID || '',
      wabaId: process.env.AWS_WHATSAPP_WABA_ID || '',
      metaApiVersion: process.env.AWS_WHATSAPP_META_API_VERSION || 'v20.0',
      smsOrigination: process.env.AWS_SMS_ORIGINATION || '',
      configurationSet: process.env.AWS_SMS_CONFIGURATION_SET || '',
      dltEntityId: '',
    }
const credentials = () =>
  process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
    ? { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY }
    : undefined
// Store senders' clients are kept by region so their sends reuse one connection pool.
const ovKey = (ov: SenderOverride) => env(ov).region

export const awsSmsConfigured = () => !!env().smsOrigination
export const awsWhatsAppConfigured = () => !!env().waPhoneId
/** Template create/sync needs the AWS id of the linked WhatsApp Business Account (waba-…). */
export const awsTemplatesConfigured = () => !!env().wabaId

const notConfigured = (v: string) => new Error(`AWS messaging is not configured (${v})`)

// DependencyException is as often Meta refusing one message as Meta being down: it must not stop everyone's sends.
const awsDown = (e: unknown) => (e as { name?: string })?.name !== 'DependencyException' && defaultIsFailure(e)
// No retry of ours: a send cut off may still have gone out. The SDK keeps its own attempts.
const guard = <T>(target: string, run: (o: { abortSignal?: AbortSignal }) => Promise<T>) =>
  execute(target, abortSignal => run({ abortSignal }), { isFailure: awsDown })

let social: SocialMessagingClient | null = null
const socials = new Map<string, SocialMessagingClient>()
function socialClient(ov?: SenderOverride) {
  if (!ov) return (social ??= new SocialMessagingClient({ region: env().region, credentials: credentials() }))
  const k = ovKey(ov)
  let c = socials.get(k)
  if (!c) socials.set(k, (c = new SocialMessagingClient({ region: env(ov).region, credentials: credentials() })))
  return c
}
// Loaded on first use so a missing SMS SDK can only fail AWS SMS sends, never the service.
let sms: PinpointSMSVoiceV2Client | null = null
const smss = new Map<string, PinpointSMSVoiceV2Client>()
async function sendText(input: SendTextMessageRequest, ov?: SenderOverride) {
  const m = await import('@aws-sdk/client-pinpoint-sms-voice-v2')
  let c: PinpointSMSVoiceV2Client
  if (!ov) c = sms ??= new m.PinpointSMSVoiceV2Client({ region: env().region, credentials: credentials() })
  else {
    const k = ovKey(ov)
    c = smss.get(k) ?? new m.PinpointSMSVoiceV2Client({ region: env(ov).region, credentials: credentials() })
    smss.set(k, c)
  }
  return guard('aws-sms', o => c.send(new m.SendTextMessageCommand(input), o))
}

async function sendCloud(message: object, ov?: SenderOverride): Promise<string> {
  const { waPhoneId, metaApiVersion } = env(ov)
  if (!waPhoneId) throw notConfigured('AWS_WHATSAPP_PHONE_NUMBER_ID')
  const r = await guard('aws-whatsapp', o => socialClient(ov).send(
    new SendWhatsAppMessageCommand({
      originationPhoneNumberId: waPhoneId,
      metaApiVersion,
      message: new TextEncoder().encode(JSON.stringify(message)),
    }),
    o
  ))
  if (!r.messageId) throw new Error('AWS WhatsApp returned no message id')
  return r.messageId
}

/** PROMOTIONAL for promotional/marketing templates (DLT route, else template category); OTP and service stay TRANSACTIONAL. */
export function smsMessageType(route?: string | null, category?: string | null): 'TRANSACTIONAL' | 'PROMOTIONAL' {
  if (route) return route === 'promotional' ? 'PROMOTIONAL' : 'TRANSACTIONAL'
  return ['marketing', 'promotional', 'campaign'].includes((category ?? '').toLowerCase()) ? 'PROMOTIONAL' : 'TRANSACTIONAL'
}

/** India DLT ids for an SMS: only Indian (+91) destinations carry them; a missing template id warns (no number logged). */
export function indiaDltParams(to: string, entityId: string, templateId?: string | null, templateSlug?: string | null) {
  if (!to.startsWith('+91')) return undefined
  if (entityId && !templateId) console.warn(JSON.stringify({ level: 'warn', msg: 'sms_dlt_template_id_missing', template_slug: templateSlug ?? null }))
  const p = { ...(entityId ? { IN_ENTITY_ID: entityId } : {}), ...(templateId ? { IN_TEMPLATE_ID: templateId } : {}) }
  return Object.keys(p).length ? p : undefined
}

/** A promotional SMS to India with no promotional DLT header configured: the sender skips and logs it. */
export class PromoHeaderMissingError extends Error {
  constructor() { super('promotional_header_missing') }
}

export async function sendSms(o: { to: string; body: string; messageId: string; tenantId?: string; dltTemplateId?: string | null; dltHeader?: string | null; messageType?: 'TRANSACTIONAL' | 'PROMOTIONAL'; templateSlug?: string | null; country?: string }, ov?: SenderOverride): Promise<string> {
  const { smsOrigination, configurationSet, dltEntityId } = env(ov)
  if (!smsOrigination) throw notConfigured('AWS_SMS_ORIGINATION')
  const to = normalizePhone(o.to, o.country)
  if (usesPlatformCredentials(ov) && !to.startsWith('+91')) throw new Error('This India DLT sender only sends to +91 numbers')
  // A promotional SMS never goes out on a Service/Transactional header: it needs its own promotional DLT header.
  const promoIndia = o.messageType === 'PROMOTIONAL' && to.startsWith('+91')
  if (promoIndia && !o.dltHeader) throw new PromoHeaderMissingError()
  // Entity id order: sender config, tenant/platform provider setting, then env.
  const entity = dltEntityId || await smsDltEntityId(o.tenantId) || process.env.AWS_SMS_DLT_ENTITY_ID || ''
  const dest = indiaDltParams(to, entity, o.dltTemplateId, o.templateSlug)
  const r = await sendText({
    DestinationPhoneNumber: to,
    // An Indian send uses the template's registered DLT header as the sender id, when it has one.
    OriginationIdentity: promoIndia ? o.dltHeader! : usesPlatformCredentials(ov) ? smsOrigination : dest && o.dltHeader ? o.dltHeader : smsOrigination,
    MessageBody: o.body,
    MessageType: o.messageType ?? 'TRANSACTIONAL',
    ...(configurationSet ? { ConfigurationSetName: configurationSet } : {}),
    ...(dest ? { DestinationCountryParameters: dest } : {}),
  }, ov)
  if (!r.MessageId) throw new Error('AWS SMS returned no message id')
  return r.MessageId
}

const PH = /\{\{\s*\d+\s*\}\}/

/** contentSid is the template's `aws:<name>:<lang>` ref; headerUrl the template's header media URL. */
export async function sendWhatsApp(o: {
  to: string
  body?: string
  contentSid?: string
  variables?: Record<string, string>
  messageId: string
  headerUrl?: string
  /** The store's country, for a number without its calling code. */
  country?: string
}, ov?: SenderOverride): Promise<string> {
  if (!env(ov).waPhoneId) throw notConfigured('AWS_WHATSAPP_PHONE_NUMBER_ID')
  const to = normalizePhone(o.to, o.country)
  if (!o.contentSid) return sendCloud(cloudText(to, o.body ?? ''), ov)
  if (!isAwsTemplateRef(o.contentSid)) throw new Error(`This WhatsApp template is not approved on AWS yet (${o.contentSid})`)
  const ref = parseAwsTemplateRef(o.contentSid)
  const vars = { ...(o.variables ?? {}) }
  // Twilio fills {{n}} inside the header URL; Meta takes the whole link.
  if (ref.header && o.headerUrl) {
    const v = vars[ref.header.slot]
    vars[ref.header.slot] = v && /^https?:\/\//.test(v) ? v : o.headerUrl.replace(PH, v ?? '')
  }
  return sendCloud(cloudTemplate(to, ref, vars), ov)
}

function wabaId() {
  const id = env().wabaId
  if (!id) throw notConfigured('AWS_WHATSAPP_WABA_ID')
  return id
}

/** Submits Meta's template definition JSON for review. */
export async function createTemplate(definition: object) {
  const command = new CreateWhatsAppMessageTemplateCommand({ id: wabaId(), templateDefinition: new TextEncoder().encode(JSON.stringify(definition)) })
  const r = await guard('aws-whatsapp:manage', o => socialClient().send(command, o))
  return { metaTemplateId: r.metaTemplateId, status: r.templateStatus, category: r.category }
}

/** Uploads a header sample from S3 for Meta's review; returns the header handle. */
export async function templateMediaHandle(bucketName: string, key: string): Promise<string> {
  const command = new CreateWhatsAppMessageTemplateMediaCommand({ id: wabaId(), sourceS3File: { bucketName, key } })
  const r = await guard('aws-whatsapp:manage', o => socialClient().send(command, o))
  if (!r.metaHeaderHandle) throw new Error('AWS returned no header handle')
  return r.metaHeaderHandle
}

/** Every template on the linked WhatsApp Business Account. */
export async function listTemplates(): Promise<TemplateSummary[]> {
  const out: TemplateSummary[] = []
  let nextToken: string | undefined
  do {
    const command = new ListWhatsAppMessageTemplatesCommand({ id: wabaId(), nextToken, maxResults: 100 })
    const r: { templates?: TemplateSummary[]; nextToken?: string } = await guard('aws-whatsapp:manage', o => socialClient().send(command, o))
    out.push(...(r.templates ?? []))
    nextToken = r.nextToken
  } while (nextToken)
  return out
}

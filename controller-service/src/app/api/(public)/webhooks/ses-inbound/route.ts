import { NextRequest, NextResponse } from 'next/server'
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { simpleParser, type ParsedMail } from 'mailparser'
import { mailFeedback } from '@controller/lib/ecom-campaigns/stop'
import { confirmSnsSubscription, isListedTopic, verifySns, type SnsEnvelope } from '@controller/lib/shared/messaging/sns'
import { lookupTenantContextBySlug } from '@/lib/tenant-registry/host-resolution'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { parseReplyAddress } from '@/lib/replies/context'
import { parseAlertAddress, PLATFORM_ALERT_SLUG } from '@/lib/payments/upi/alert-parse'
import { handleUpgAlertEmail } from '@/lib/payments/upi/alerts'
import { topReply } from '@controller/lib/replies/email-text'
import { handleInboundEmail } from '@controller/lib/support/email-inbound'
import { onCustomerMessage } from '@/lib/support/agent'
import { parseOwnerHelpAddress } from '@controller/lib/owner-support/address'
import { handleOwnerEmail } from '@controller/lib/owner-support/inbound'
import { inWebhookInbox } from '@/lib/reliability/route-inbox'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// SES receiving for reply.<domain>: the rule stores each mail in S3 and announces it over SNS. The
// reply+<store>.<token> address picks the store and the question; the mail joins the customer's
// support chat and the reply engine reads it. upi+<store>.<token> is a merchant's forwarded bank
// credit alert (infra/docs/PAYMENTS_UPI.md), handled in that store's context. help@ / help+<token>@ is a store owner writing
// to the platform team: it goes to the controller's owner inbox (infra/docs/CONTROLLER_SUPPORT.md), never a store's chat.
// Bounce and complaint notices of the sending domain arrive here too and stop campaigns (lib/ecom-campaigns/stop.ts).

interface SesReceived {
  notificationType?: string
  bounce?: { bounceType?: string; bouncedRecipients?: { emailAddress?: string }[] }
  complaint?: { complainedRecipients?: { emailAddress?: string }[] }
  mail?: { messageId?: string; destination?: string[] }
  receipt?: {
    recipients?: string[]
    spamVerdict?: { status?: string }
    virusVerdict?: { status?: string }
    spfVerdict?: { status?: string }
    dkimVerdict?: { status?: string }
    dmarcVerdict?: { status?: string }
    action?: { type?: string; bucketName?: string; objectKey?: string }
  }
}

let s3: S3Client | null = null
const client = () => (s3 ??= new S3Client({ region: process.env.SES_INBOUND_REGION || process.env.AWS_REGION || 'us-east-1' }))

export async function POST(request: NextRequest) {
  let env: SnsEnvelope
  try {
    env = JSON.parse(await request.text())
  } catch {
    return NextResponse.json({ error: 'Bad request' }, { status: 400 })
  }
  if (!(await verifySns(env))) return NextResponse.json({ error: 'Invalid signature' }, { status: 403 })
  if (env.Type === 'SubscriptionConfirmation') {
    return (await confirmSnsSubscription(env)) ? new NextResponse(null, { status: 204 }) : NextResponse.json({ error: 'confirm failed' }, { status: 502 })
  }
  if (env.Type !== 'Notification') return new NextResponse(null, { status: 204 })

  let n: SesReceived
  try {
    n = JSON.parse(env.Message)
  } catch {
    return new NextResponse(null, { status: 204 })
  }
  if (n.notificationType === 'Bounce' || n.notificationType === 'Complaint') return feedback(env, n)
  const r = n.receipt
  if (n.notificationType !== 'Received' || r?.action?.type !== 'S3' || !r.action.bucketName || !r.action.objectKey || !n.mail?.messageId) {
    return new NextResponse(null, { status: 204 })
  }
  if (r.spamVerdict?.status === 'FAIL' || r.virusVerdict?.status === 'FAIL') return new NextResponse(null, { status: 204 })

  const done = () => new NextResponse(null, { status: 204 })
  return inWebhookInbox({ provider: 'sns:ses-inbound', eventId: env.MessageId, payload: env.Message }, () => deliver(n), {
    duplicate: done,
    inFlight: () => NextResponse.json({ error: 'retry' }, { status: 503 }),
  })
}

/** Only from a topic we named: these put people on the unsubscribe list. A full mailbox or a slow server (Transient) is no reason to. */
async function feedback(env: SnsEnvelope, n: SesReceived): Promise<NextResponse> {
  const done = () => new NextResponse(null, { status: 204 })
  if (!isListedTopic(env.TopicArn)) {
    console.warn('[ses-inbound] mail notice dropped: its topic is not in AWS_MESSAGING_SNS_TOPIC_ARNS')
    return done()
  }
  const kind = n.notificationType === 'Complaint' ? 'complaint' : 'bounced'
  const list = kind === 'complaint' ? n.complaint?.complainedRecipients : n.bounce?.bounceType === 'Permanent' ? n.bounce.bouncedRecipients : []
  const addresses = (list ?? []).flatMap(x => (x.emailAddress ? [x.emailAddress] : [])).slice(0, 50)
  if (!addresses.length) return done()
  return inWebhookInbox({ provider: 'sns:ses-inbound', eventId: env.MessageId, payload: env.Message }, async () => {
    for (const a of addresses) await mailFeedback(a, kind)
    return done()
  }, { duplicate: done, inFlight: () => NextResponse.json({ error: 'retry' }, { status: 503 }) })
}

async function deliver(n: SesReceived): Promise<NextResponse> {
  const r = n.receipt!
  const recipients = r.recipients ?? n.mail!.destination ?? []
  const upi = recipients.map(a => parseAlertAddress(a)).find(Boolean)
  if (upi) return upgAlert(n, upi.slug)

  const help = recipients.map(a => parseOwnerHelpAddress(a)).find(Boolean)
  if (help) return ownerMail(n, help.token)

  const addr = recipients.map(parseReplyAddress).find(Boolean)
  if (!addr) return new NextResponse(null, { status: 204 })
  const ctx = addr.slug ? await lookupTenantContextBySlug(addr.slug).catch(() => null) : null
  if (addr.slug && !ctx) return new NextResponse(null, { status: 204 })

  try {
    const run = () => handle(n, addr.token)
    await (ctx ? runWithTenantContext(ctx, run) : run())
    return new NextResponse(null, { status: 204 })
  } catch (err) {
    console.error('[ses-inbound] mail failed', err instanceof Error ? err.message : err)
    // SNS retries on 5xx; the mail is handled once per SES message id.
    return NextResponse.json({ error: 'retry' }, { status: 503 })
  }
}

async function upgAlert(n: SesReceived, slug: string): Promise<NextResponse> {
  try {
    const platform = slug === PLATFORM_ALERT_SLUG
    const ctx = platform ? null : await lookupTenantContextBySlug(slug)
    if (!platform && !ctx) return new NextResponse(null, { status: 204 })
    const run = async () => {
      const action = n.receipt!.action!
      const obj = await client().send(new GetObjectCommand({ Bucket: action.bucketName, Key: action.objectKey }))
      await handleUpgAlertEmail({ raw: Buffer.from(await obj.Body!.transformToByteArray()), sesMessageId: n.mail!.messageId! })
    }
    await (ctx ? runWithTenantContext(ctx, run) : run())
    return new NextResponse(null, { status: 204 })
  } catch (err) {
    console.error('[ses-inbound] bank alert failed', err instanceof Error ? err.message : err)
    // Redelivery is safe: an observation is written once per credit.
    return NextResponse.json({ error: 'retry' }, { status: 503 })
  }
}

async function ownerMail(n: SesReceived, token: string | null): Promise<NextResponse> {
  try {
    const mail = await readMail(n)
    const from = mail.from?.value?.[0]?.address?.trim()
    if (!from || automated(mail)) return new NextResponse(null, { status: 204 })
    await handleOwnerEmail({
      sesId: n.mail!.messageId!,
      messageId: mail.messageId?.replace(/^<|>$/g, '') || null,
      from,
      fromName: mail.from?.value?.[0]?.name || null,
      subject: mail.subject ?? '',
      text: topReply(mail.text ?? ''),
      token,
      verified: verifiedSender(n),
      attachments: mail.attachments
        .filter(a => a.contentDisposition !== 'inline' || !a.contentId)
        .map(a => ({ filename: a.filename ?? null, contentType: a.contentType, size: a.size ?? a.content?.length ?? 0 })),
    })
    return new NextResponse(null, { status: 204 })
  } catch (err) {
    console.error('[ses-inbound] owner mail failed', err instanceof Error ? err.message : err)
    // Redelivery is safe: a mail is stored once per SES message id.
    return NextResponse.json({ error: 'retry' }, { status: 503 })
  }
}

async function readMail(n: SesReceived): Promise<ParsedMail> {
  const action = n.receipt!.action!
  const obj = await client().send(new GetObjectCommand({ Bucket: action.bucketName, Key: action.objectKey }))
  return simpleParser(Buffer.from(await obj.Body!.transformToByteArray()))
}

const pass = (v?: { status?: string }) => v?.status === 'PASS'
/** The From address is only believed when its domain vouches for it. */
const verifiedSender = (n: SesReceived) => pass(n.receipt!.dmarcVerdict) || (pass(n.receipt!.spfVerdict) && pass(n.receipt!.dkimVerdict))

/** Out-of-office and other machine replies never act on anything. */
function automated(mail: ParsedMail): boolean {
  const h = (k: string) => String(mail.headers.get(k) ?? '').toLowerCase()
  const auto = h('auto-submitted')
  return (!!auto && auto !== 'no') || !!h('x-autoreply') || !!h('x-autorespond') || ['bulk', 'junk', 'list', 'auto_reply'].includes(h('precedence'))
}

async function handle(n: SesReceived, token: string): Promise<void> {
  const mail = await readMail(n)
  const from = mail.from?.value?.[0]?.address?.trim()
  if (!from || automated(mail)) return

  const refs = [mail.inReplyTo, ...(Array.isArray(mail.references) ? mail.references : mail.references ? [mail.references] : [])].filter((v): v is string => !!v)
  const authenticated = verifiedSender(n)

  const got = await handleInboundEmail({
    sesId: n.mail!.messageId!,
    messageId: mail.messageId?.replace(/^<|>$/g, '') || null,
    from,
    fromName: mail.from?.value?.[0]?.name || null,
    subject: mail.subject ?? '',
    text: topReply(mail.text ?? ''),
    token,
    attachments: mail.attachments
      .filter(a => a.contentDisposition !== 'inline' || !a.contentId)
      .map(a => ({ filename: a.filename ?? null, contentType: a.contentType, content: a.content })),
  })
  if (!got) return
  await onCustomerMessage(got.session, got.message, { token, emailRefs: refs, email: from, verified: authenticated })
}

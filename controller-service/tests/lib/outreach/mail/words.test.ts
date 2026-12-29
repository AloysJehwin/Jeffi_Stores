import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readAnswer, readNotice } from '@controller/lib/outreach/mail/answer'
import { composeMail, type MailWords } from '@controller/lib/outreach/mail/compose'
import { parseAnswerAddress } from '@controller/lib/outreach/mail/reply-address'
import { whatFailed } from '@controller/lib/outreach/mail/send'
import { openNow, zoneOf } from '@controller/lib/outreach/mail/zones'

const TOKEN = 'a1'.repeat(16)
const URL = `https://ecom.jeffistores.in/store-preview/${'x'.repeat(22)}`
const sender = { fromName: 'Asha from "Acme" Stores', fromAddress: 'asha@acme-mail.example', postalAddress: 'Acme Stores\n12 Test Road\nChennai 600001, India' }
const words = (o: Partial<MailWords> = {}): MailWords => ({
  token: TOKEN, subject: ' A store for\nTest Sarees ', body: `Hello,\r\n\r\n\r\nI made a store for you:\n${URL}\n\nIs it <right>?`, foundOn: 'openstreetmap.org', previewUrl: URL, after: null, ...o,
})
beforeEach(() => void vi.stubEnv('REPLY_MAIL_DOMAIN', 'reply.acme.example'))

describe('composeMail', () => {
  it('carries who writes, where they are, that it is an offer, where the address is from and how to stop', () => {
    const m = composeMail(words(), sender)
    const stop = new RegExp(`https://\\S+/api/ecom/m/u/${TOKEN}`)
    for (const part of [m.text, m.html]) {
      expect(part).toContain('This is an offer from Asha from')
      expect(part).toContain('12 Test Road')
      expect(part).toContain('We found this address on openstreetmap.org.')
      expect(part).toMatch(stop)
    }
    expect(m).toMatchObject({ subject: 'A store for Test Sarees', from: '"Asha from Acme Stores" <asha@acme-mail.example>', replyTo: `hello+${TOKEN}@reply.acme.example`, inReplyTo: undefined })
    expect(m.headers['List-Unsubscribe']).toMatch(stop)
    expect(m.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click')
    expect(m.text).toContain(`Hello,\n\nI made a store for you:\n${URL}\n\nIs it <right>?`)
  })

  it('shows the picture of their preview under its link and nothing that counts opens', () => {
    const { html } = composeMail(words(), sender)
    expect(html).toContain(`<img src="${URL}/picture"`)
    expect(html.match(/<img/g)).toHaveLength(1)
    expect(html).toContain('Is it &lt;right&gt;?')
    expect(composeMail(words({ previewUrl: null }), sender).html).not.toContain('<img')
    expect(composeMail(words({ previewUrl: 'https://evil.example/store-preview/x' }), sender).html).not.toContain('<img')
  })

  it('leaves the sender to the usual one when there is no mailbox of its own, and threads a follow-up', () => {
    expect(composeMail(words({ after: 'one@acme-mail.example' }), { ...sender, fromAddress: '' })).toMatchObject({ from: undefined, inReplyTo: 'one@acme-mail.example' })
  })

  it('an interested answer that quotes our whole mail is no "no"', () => {
    const { text } = composeMail(words(), sender)
    expect(readAnswer(`Yes please, tell me more.\n\n${text}`)).toBe('other')
  })
})

describe('parseAnswerAddress', () => {
  it('takes our own addresses only', () => {
    expect(parseAnswerAddress(`Asha <hello+${TOKEN.toUpperCase()}@Reply.Acme.example>`)).toEqual({ token: TOKEN })
    expect(parseAnswerAddress('hello@reply.acme.example')).toEqual({ token: null })
    for (const a of [`hello+${TOKEN}@other.example`, 'help@reply.acme.example', 'hello+short@reply.acme.example']) expect(parseAnswerAddress(a)).toBeNull()
  })
})

describe('readAnswer', () => {
  it.each([
    'Unsubscribe', 'Please remove me from your list.', 'No thanks', 'no', 'NO!', 'Not interested, we have a website already.', 'Do not contact us again', 'Please don’t email me anymore. How did you get this address?', 'STOP',
    'Take us off the list please', 'We are good, thank you',
  ])('a no: %s', s => expect(readAnswer(s)).toBe('no'))

  it.each(['This is spam', 'I have reported you to the authorities', 'Stop spamming me'])('a complaint: %s', s => expect(readAnswer(s)).toBe('complaint'))

  it.each([
    'Yes, tell me more', 'How much does it cost?', 'Is this spam?', 'No problem, send me the details', 'Not interested in the shoes, but do you also do sarees?', 'Can I stop at any time?', 'We never had a website. What do you need from us?',
    'I am not interested in a contract that runs for years, but the shop looks good. My nephew takes care of our computers, so please send him the price and what he has to do for it. His name is Ravi.',
  ])('for a person: %s', s => expect(readAnswer(s)).toBe('other'))
})

describe('readNotice', () => {
  const report = (type: string, body: string) => `From: mailer-daemon@mx.example\r\nContent-Type: multipart/report; report-type=${type}; boundary=x\r\n\r\n--x\r\n${body}\r\n--x--`
  it('reads what failed for good', () => {
    const raw = report('delivery-status', 'Reporting-MTA: dns; mx.example\r\n\r\nFinal-Recipient: rfc822; Info@Shop.example\r\nAction: failed\r\nStatus: 5.1.1')
    expect(readNotice(raw)).toEqual({ kind: 'bounce', address: 'info@shop.example', status: '5.1.1' })
    expect(readNotice('X-Failed-Recipients: info@shop.example\r\nSubject: Delivery Status Notification (Failure)\r\n\r\nNo such user')).toEqual({ kind: 'bounce', address: 'info@shop.example', status: null })
  })
  it('reads a complaint', () => {
    expect(readNotice(report('feedback-report', 'Feedback-Type: abuse\r\nOriginal-Rcpt-To: info@shop.example'))).toEqual({ kind: 'complaint', address: 'info@shop.example', status: null })
  })
  it('leaves a mail that is only late, one that was delivered, and an answer alone', () => {
    expect(readNotice(report('delivery-status', 'Final-Recipient: rfc822; a@b.example\r\nAction: delayed\r\nStatus: 4.4.1'))).toBeNull()
    expect(readNotice(report('delivery-status', 'Final-Recipient: rfc822; a@b.example\r\nAction: delivered\r\nStatus: 2.0.0'))).toBeNull()
    expect(readNotice(report('feedback-report', 'Feedback-Type: not-spam'))).toBeNull()
    expect(readNotice('From: a@b.example\r\nSubject: Re: A store\r\n\r\nStatus: 5.1.1 is what I got')).toBeNull()
  })
})

describe('zones', () => {
  it('knows the working hours of a state', () => {
    expect([zoneOf('US', 'US-TX'), zoneOf('US', 'ca'), zoneOf('AU', 'AU-WA'), zoneOf('US', null), zoneOf('AU', 'nowhere'), zoneOf('DE', 'DE-BY')]).toEqual([
      'America/Chicago', 'America/Los_Angeles', 'Australia/Perth', 'America/New_York', 'Australia/Sydney', 'UTC',
    ])
    // Monday 4 January 2027, 14:00 in London: 9:00 in New York, 6:00 in Los Angeles, already Tuesday in Sydney.
    const at = new Date('2027-01-04T14:00:00Z')
    expect([openNow('America/New_York', at), openNow('America/Los_Angeles', at), openNow('Australia/Sydney', at)]).toEqual([true, false, false])
    expect(openNow('America/New_York', new Date('2027-01-04T13:59:00Z'))).toBe(false)
    expect(openNow('America/New_York', new Date('2027-01-04T22:00:00Z'))).toBe(false)
    expect(openNow('America/New_York', new Date('2027-01-03T16:00:00Z'))).toBe(false)
  })
})

describe('whatFailed', () => {
  it.each([
    ['recipient', { code: 'EENVELOPE', command: 'RCPT TO', responseCode: 550 }],
    ['mailbox', { code: 'EAUTH', command: 'AUTH PLAIN', responseCode: 535 }],
    ['mailbox', { code: 'EENVELOPE', command: 'MAIL FROM', responseCode: 550 }],
    ['mailbox', { code: 'EMESSAGE', command: 'DATA', responseCode: 554 }],
    ['later', { code: 'EENVELOPE', command: 'RCPT TO', responseCode: 451 }],
    ['later', { code: 'EAUTH', responseCode: 454 }],
    ['later', { code: 'ESOCKET', originalCode: 'ECONNREFUSED' }],
    ['later', { code: 'EDNS' }],
    ['later', { code: 'ETIMEDOUT', timeoutType: 'CONNECT_TIMEOUT' }],
    ['unknown', { code: 'ETIMEDOUT', timeoutType: 'SOCKET_TIMEOUT' }],
    ['unknown', { code: 'ESOCKET', originalCode: 'ECONNRESET' }],
    ['unknown', {}],
  ] as const)('%s: %o', (what, e) => expect(whatFailed(e)).toBe(what))
})

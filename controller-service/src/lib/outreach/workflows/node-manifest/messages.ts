import { casePorts } from './shared'
import { needContact, type NodeSpec } from './types'

const TO = { key: 'to', label: 'To (phone)', kind: 'phone', help: 'Empty: the number the run is about.' } as const
const FROM = {
  key: 'from',
  label: 'Send from',
  kind: 'select',
  default: 'auto',
  help: 'Auto: store owners get the platform number, everyone else the store number.',
  options: [
    { value: 'auto', label: 'Auto' },
    { value: 'platform', label: 'Platform number' },
    { value: 'store', label: 'Store number' },
  ],
} as const

const LINKS = [
  { value: 'preview', label: 'Preview link' },
  { value: 'live', label: 'Live site link' },
  { value: 'claim', label: 'Claim link' },
] as const

export const MESSAGE_NODES: Record<string, NodeSpec> = needContact({
  // Messages
  'whatsapp.template': {
    label: 'Send WhatsApp template',
    category: 'message',
    description: 'Sends an approved template. Works outside the 24-hour window; promotional ones need consent.',
    ports: ['ok', 'error'],
    outputs: [
      { key: 'ok', type: 'boolean', help: 'Whether the send worked.' },
      { key: 'sent', type: 'boolean', help: 'True when it was sent (false when held back).' },
      { key: 'mode', type: 'string', help: 'sent, or why it was held.' },
      { key: 'messageId', type: 'string', help: 'The provider message id.' },
    ],
    fields: [
      TO,
      FROM,
      { key: 'template', label: 'Template', kind: 'template', required: true },
      { key: 'variables', label: 'Variables', kind: 'args', help: 'The template’s {{1}}, {{2}}… values, keyed 1, 2…; {{input.business_name}} and the like work. The few templates the system fills itself (details_needed, order and cart messages) ignore them.' },
      { key: 'buttonUrl', label: 'Button link', kind: 'text', help: 'Only for a template with a link button: the page it opens, e.g. {{input.payment_url}}. The template needs it, or the send fails.' },
    ],
    channel: true,
  },
  'whatsapp.text': {
    label: 'Send WhatsApp text',
    category: 'message',
    description: 'Sends free text. Only inside the 24-hour window after the recipient last wrote.',
    ports: ['ok', 'error'],
    outputs: [
      { key: 'ok', type: 'boolean', help: 'Whether the send worked.' },
      { key: 'sent', type: 'boolean', help: 'True when it was sent.' },
      { key: 'mode', type: 'string', help: 'sent, or why it was held.' },
      { key: 'messageId', type: 'string', help: 'The provider message id.' },
    ],
    fields: [TO, FROM, { key: 'text', label: 'Message', kind: 'textarea', required: true }],
    channel: true,
  },
  'sms.template': {
    label: 'Send SMS',
    category: 'message',
    description: 'Sends a DLT-registered SMS template.',
    ports: ['ok', 'error'],
    outputs: [
      { key: 'ok', type: 'boolean', help: 'Whether the send worked.' },
      { key: 'sent', type: 'boolean', help: 'True when it was sent.' },
      { key: 'messageId', type: 'string', help: 'The provider message id.' },
    ],
    fields: [
      TO,
      { key: 'template', label: 'SMS template', kind: 'sms_template', required: true },
      { key: 'variables', label: 'Variables', kind: 'args', help: 'The template’s {{1}}, {{2}}… values, keyed 1, 2…; {{input.business_name}} and the like work. The few templates the system fills itself (details_needed, order and cart messages) ignore them.' },
    ],
    channel: true,
  },
  'link.send': {
    label: 'Send site link',
    category: 'message',
    description: "Sends the recipient's Showcase preview, live or claim link on WhatsApp.",
    ports: ['ok', 'error'],
    fields: [TO, { key: 'link', label: 'Link', kind: 'select', required: true, options: LINKS, default: 'preview' }],
    channel: true,
  },

  // More messages
  'whatsapp.media': {
    label: 'Send WhatsApp media',
    category: 'message',
    description: 'Sends an image or a document from a link, with a caption. Only inside the 24-hour window after the recipient last wrote.',
    ports: ['ok', 'error'],
    fields: [
      TO,
      FROM,
      {
        key: 'mediaKind',
        label: 'Type',
        kind: 'select',
        required: true,
        default: 'image',
        options: [
          { value: 'image', label: 'Image' },
          { value: 'document', label: 'Document' },
        ],
      },
      { key: 'url', label: 'Link (https)', kind: 'text', required: true },
      { key: 'caption', label: 'Caption', kind: 'textarea' },
      { key: 'filename', label: 'File name', kind: 'text', help: 'For documents, like menu.pdf.' },
    ],
    channel: true,
  },
  'whatsapp.buttons': {
    label: 'WhatsApp buttons',
    category: 'message',
    description: 'Asks a question with up to 3 reply buttons and waits for the tap. One exit per button, plus "timeout". Inside the 24-hour window.',
    ports: casePorts('buttons', 'timeout'),
    fields: [
      TO,
      FROM,
      { key: 'body', label: 'Question', kind: 'textarea', required: true },
      { key: 'buttons', label: 'Buttons', kind: 'labels', required: true, help: 'One to three, up to 20 characters each.' },
      { key: 'timeoutMinutes', label: 'Time out after (minutes)', kind: 'minutes', required: true, default: 1440 },
    ],
    waits: true,
    channel: true,
  },
  'email.send': {
    label: 'Send email',
    category: 'message',
    description: 'Sends a plain email through the platform’s mail sender. Nothing is sent while mail is switched off.',
    ports: ['ok', 'error'],
    outputs: [
      { key: 'ok', type: 'boolean', help: 'Whether the send worked.' },
      { key: 'sent', type: 'boolean', help: 'True when a mail went out.' },
      { key: 'messageId', type: 'string', help: 'The mail id.' },
    ],
    fields: [
      { key: 'to', label: 'To', kind: 'text', required: true, default: '', help: 'An email address or an expression such as {{input.email}}' },
      { key: 'subject', label: 'Subject', kind: 'text', required: true },
      { key: 'body', label: 'Message', kind: 'textarea', required: true },
    ],
  },
})

export const MESSAGE_ORDERS = ['whatsapp,sms,email', 'whatsapp,email', 'whatsapp,sms', 'sms,email', 'email,whatsapp', 'whatsapp', 'sms', 'email'] as const

// Outside needContact: with only an email to reach it needs no phone (the executor says no_phone for a channel that lacks one).
MESSAGE_NODES['message.send'] = {
  label: 'Send message (best channel)',
  category: 'message',
  description: 'Tries the channels in order and stops at the first that goes out. A channel with nothing to send (no SMS template, no email, no phone) is skipped.',
  ports: ['ok', 'error'],
  outputs: [
    { key: 'ok', type: 'boolean', help: 'Whether a channel sent.' },
    { key: 'channel', type: 'string', help: 'The channel that went out: whatsapp, sms or email.' },
    { key: 'messageId', type: 'string', help: 'The provider message id.' },
    { key: 'tried', type: 'array', help: 'Each channel that did not go out: { channel, error }.' },
  ],
  fields: [
    { key: 'order', label: 'Try in this order', kind: 'select', required: true, default: 'whatsapp,sms,email', options: MESSAGE_ORDERS.map(o => ({ value: o, label: o.split(',').join(' → ') })) },
    TO,
    { key: 'email', label: 'Email address', kind: 'text', help: 'An address or {{input.email}}. Empty skips email.' },
    FROM,
    { key: 'waTemplate', label: 'WhatsApp template', kind: 'template', help: 'Set: WhatsApp sends this approved template (works outside the 24-hour window). Empty: WhatsApp sends the text.' },
    { key: 'variables', label: 'Variables', kind: 'args', help: 'The {{1}}, {{2}}… values of the WhatsApp and SMS templates, keyed 1, 2…' },
    { key: 'smsTemplate', label: 'SMS template', kind: 'sms_template', help: 'SMS needs a DLT template. Empty skips SMS.' },
    { key: 'subject', label: 'Email subject', kind: 'text' },
    { key: 'text', label: 'Message', kind: 'textarea', required: true, help: 'The WhatsApp text and the email body.' },
  ],
}

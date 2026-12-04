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
      { key: 'variables', label: 'Variables', kind: 'args', help: 'Template variables by name; {{input.business_name}} and the like work.' },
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
      { key: 'variables', label: 'Variables', kind: 'args' },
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

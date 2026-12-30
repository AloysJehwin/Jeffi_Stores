import { forOps, serviceFields, TOOL_FIELDS } from './ops'
import { casePorts } from './shared'
import { needContact, type NodeSpec, type OperationSpec } from './types'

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

// The n8n-style nodes (infra/docs/plans/WORKFLOW_N8N_NODES.md): one node per service, an operation picking what it does. A failed send
// takes the `error` exit (the run fails when nothing is connected to it); the old types above stay as aliases and upgrade to these.
const SEND_PORTS = ['out', 'error'] as const

const SEND_OUTPUTS = [
  { key: 'ok', type: 'boolean', help: 'Whether the send worked.' },
  { key: 'sent', type: 'boolean', help: 'True when it was sent (false when held back).' },
  { key: 'mode', type: 'string', help: 'sent, or why it was held.' },
  { key: 'messageId', type: 'string', help: 'The provider message id.' },
] as const

const REPLY_OUTPUTS = [
  { key: 'route', type: 'string', help: 'What came back: "reply", the tapped button’s label, or "timeout". Route on it with a Switch.' },
  { key: 'reply', type: 'string', help: 'The reply text, or the tapped button’s label. Empty on a timeout.' },
  { key: 'button', type: 'string', help: 'The tapped button’s label (empty for a typed reply).' },
  { key: 'timedOut', type: 'boolean', help: 'True when nothing came back in time, or the message could not be sent.' },
  { key: 'hasMedia', type: 'boolean', help: 'True when the reply carried media.' },
  { key: 'media', type: 'array', help: 'The files they sent, each with kind (image, video, audio, voice, document or sticker), mime, url (our copy, for the team), name, caption and size.' },
  { key: 'mediaUrl', type: 'string', help: 'The link to the first file, kept for the team; empty without media.' },
  { key: 'mediaKind', type: 'string', help: 'The kind of the first file: image, video, audio, voice, document or sticker.' },
  { key: 'location', type: 'object', help: 'A place they shared: lat, lng, name and address.' },
  { key: 'contacts', type: 'array', help: 'Contact cards they shared: name and phones.' },
  { key: 'messageId', type: 'string', help: 'The provider message id of the reply.' },
  { key: 'sent', type: 'boolean', help: 'Whether the question went out (false: held back, the run takes "timeout").' },
  { key: 'error', type: 'string', help: 'On the error exit: why our message did not arrive, in plain words (not on WhatsApp, phone off…).' },
] as const

const WA_OPERATIONS: readonly OperationSpec[] = [
  { value: 'send_message', label: 'Send message', description: 'Sends a WhatsApp message: text, an image, a document, a video, an audio file or reply buttons. Only inside the 24-hour window after the recipient last wrote.' },
  { value: 'send_template', label: 'Send template', description: 'Sends an approved utility template with its values. Works outside the 24-hour window.' },
  { value: 'send_and_wait', label: 'Send and wait for reply', description: 'Sends a message (optionally with reply buttons) and parks the run until the recipient answers or the time runs out.', waits: true, noTool: true, outputs: REPLY_OUTPUTS },
  { value: 'wait_reply', label: 'Wait for reply', description: 'Parks the run until the recipient replies on WhatsApp, or the time runs out.', waits: true, noTool: true, outputs: REPLY_OUTPUTS },
]

const WA_MEDIA = ['image', 'document', 'video', 'audio'] as const
const SENDS = ['send_message', 'send_template', 'send_and_wait']
const whenType = (types: readonly string[]) => ({ show: { operation: ['send_message'], messageType: types } })

const WHATSAPP: NodeSpec = {
  label: 'WhatsApp',
  category: 'message',
  description: 'Sends WhatsApp messages and templates, and waits for the answer. Consent, opt-out, test numbers, quiet hours and the per-phone lock apply to every send.',
  app: 'WhatsApp',
  icon: 'brand-whatsapp',
  ports: SEND_PORTS,
  outputs: SEND_OUTPUTS,
  usableAsTool: true,
  toolDescription: 'Sends a WhatsApp message to the person this run is about.',
  channel: true,
  operations: WA_OPERATIONS,
  fields: [
    ...serviceFields({ operations: WA_OPERATIONS, defaultOperation: 'send_message' }),
    { ...TO, displayOptions: forOps(SENDS) },
    { ...FROM, displayOptions: forOps(SENDS) },
    {
      key: 'messageType',
      label: 'Message type',
      kind: 'select',
      required: true,
      default: 'text',
      options: [
        { value: 'text', label: 'Text' },
        { value: 'image', label: 'Image' },
        { value: 'document', label: 'Document' },
        { value: 'video', label: 'Video' },
        { value: 'audio', label: 'Audio' },
        { value: 'buttons', label: 'Reply buttons' },
      ],
      displayOptions: forOps(['send_message']),
    },
    { key: 'text', label: 'Message', kind: 'textarea', required: true, displayOptions: whenType(['text', 'buttons']) },
    { key: 'text', label: 'Message', kind: 'textarea', required: true, help: 'The question when there are buttons.', displayOptions: forOps(['send_and_wait']) },
    { key: 'buttons', label: 'Reply buttons', kind: 'labels', required: true, help: 'One to three, up to 20 characters each.', displayOptions: whenType(['buttons']) },
    { key: 'buttons', label: 'Reply buttons', kind: 'labels', help: 'Optional, one to three. With buttons only a tap (or its label typed) counts as the answer; without, any reply does.', displayOptions: forOps(['send_and_wait']) },
    { key: 'url', label: 'Link (https)', kind: 'text', required: true, displayOptions: whenType(WA_MEDIA) },
    { key: 'caption', label: 'Caption', kind: 'textarea', displayOptions: whenType(['image', 'document', 'video']) },
    { key: 'filename', label: 'File name', kind: 'text', help: 'For documents, like menu.pdf.', displayOptions: whenType(['document']) },
    { key: 'template', label: 'Template', kind: 'select', required: true, loadOptions: 'wa_templates', help: 'The store’s approved utility templates.', displayOptions: forOps(['send_template']) },
    {
      key: 'params',
      label: 'Template values',
      kind: 'params',
      loadOptions: 'wa_template_params',
      dependsOn: ['template'],
      help: 'One value for each {{n}} of the template, its header media and its button link.',
      displayOptions: forOps(['send_template']),
    },
    { key: 'timeoutMinutes', label: 'Time out after (minutes)', kind: 'minutes', required: true, default: 1440, displayOptions: forOps(['send_and_wait', 'wait_reply']) },
    {
      key: 'endIfUndelivered',
      label: 'End if our message does not arrive',
      kind: 'boolean',
      default: false,
      help: 'When on: if the message this step is about fails, or still shows only "sent" an hour later, the step takes the error exit and says why. For "Wait for reply" that is the last message sent to them.',
      displayOptions: forOps(['send_and_wait', 'wait_reply']),
    },
    ...TOOL_FIELDS,
  ],
}

const SMS_OPERATIONS: readonly OperationSpec[] = [{ value: 'send', label: 'Send', description: 'Sends a DLT-registered SMS template.' }]

const SMS: NodeSpec = {
  label: 'SMS',
  category: 'message',
  description: 'Sends a DLT-registered SMS template.',
  app: 'SMS',
  icon: 'message',
  ports: SEND_PORTS,
  outputs: [
    { key: 'ok', type: 'boolean', help: 'Whether the send worked.' },
    { key: 'sent', type: 'boolean', help: 'True when it was sent.' },
    { key: 'messageId', type: 'string', help: 'The provider message id.' },
  ],
  usableAsTool: true,
  toolDescription: 'Sends an SMS to the person this run is about.',
  channel: true,
  operations: SMS_OPERATIONS,
  fields: [
    ...serviceFields({ operations: SMS_OPERATIONS }),
    TO,
    { key: 'template', label: 'SMS template', kind: 'sms_template', required: true },
    {
      key: 'variables',
      label: 'Template values',
      kind: 'params',
      loadOptions: 'sms_template_params',
      dependsOn: ['template'],
      help: 'One value for each {{name}} of the template; {{input.business_name}} and the like work. A store customer’s order and cart messages are filled by the store and ignore them.',
    },
    ...TOOL_FIELDS,
  ],
}

const EMAIL_OPERATIONS: readonly OperationSpec[] = [{ value: 'send', label: 'Send', description: 'Sends a plain email through the platform’s mail sender.' }]

const SEND_EMAIL: NodeSpec = {
  label: 'Send Email',
  category: 'message',
  description: 'Sends a plain email through the platform’s mail sender. Nothing is sent while mail is switched off.',
  app: 'Email',
  icon: 'mail',
  ports: SEND_PORTS,
  outputs: [
    { key: 'ok', type: 'boolean', help: 'Whether the send worked.' },
    { key: 'sent', type: 'boolean', help: 'True when a mail went out.' },
    { key: 'messageId', type: 'string', help: 'The mail id.' },
  ],
  usableAsTool: true,
  toolDescription: 'Sends an email.',
  operations: EMAIL_OPERATIONS,
  fields: [
    ...serviceFields({ operations: EMAIL_OPERATIONS }),
    { key: 'to', label: 'To', kind: 'text', required: true, default: '', help: 'An email address or an expression such as {{input.email}}' },
    { key: 'subject', label: 'Subject', kind: 'text', required: true },
    { key: 'body', label: 'Message', kind: 'textarea', required: true },
    ...TOOL_FIELDS,
  ],
}

// One question and its answer, an exit for each way the wait can end (nodes/ask.ts).
const ASK_KINDS = [
  { value: 'free', label: 'Free answer' },
  { value: 'buttons', label: 'Reply buttons (up to 3)' },
  { value: 'list', label: 'List (up to 10)' },
] as const
const forKinds = (kinds: string[]) => ({ show: { answerType: kinds } })

const ASK: NodeSpec = {
  label: 'Ask on WhatsApp and wait',
  category: 'message',
  description:
    'Asks one question on WhatsApp (a free answer, reply buttons or a list) and waits for the answer. Answered, no answer in time, stopped (they opted out) and failed (it could not be asked, or it did not arrive) each have their own exit. The answer is kept on the contact.',
  app: 'WhatsApp',
  icon: 'brand-whatsapp',
  ports: ['answered', 'no_answer', 'stopped', 'failed'],
  waits: true,
  channel: true,
  outputs: [
    { key: 'answer', type: 'string', help: 'The answer: the picked option, else what they wrote. Empty for a voice note or picture without words.' },
    { key: 'option', type: 'string', help: 'The option they picked; empty when the answer is not one of them.' },
    { key: 'index', type: 'number', help: 'The number of the picked option, 1 for the first; 0 for none.' },
    { key: 'hasMedia', type: 'boolean', help: 'True when the answer was a voice note, a picture or another file.' },
    { key: 'messageId', type: 'string', help: 'The id of the answer.' },
    { key: 'question', type: 'string', help: 'The question as it went.' },
    { key: 'via', type: 'string', help: '"question", or "template" when the chat was closed and the template went.' },
    { key: 'reminded', type: 'boolean', help: 'True when the reminder went.' },
    { key: 'reason', type: 'string', help: 'Why it stopped: opted_out, suppressed or taken_over; "timeout" on no answer.' },
    { key: 'error', type: 'string', help: 'Why it could not ask, or why the question did not arrive, in plain words (failed exit).' },
  ],
  fields: [
    TO,
    FROM,
    { key: 'question', label: 'Question', kind: 'textarea', required: true, help: 'Up to 1024 characters, in the language the person speaks.' },
    { key: 'answerType', label: 'Answer', kind: 'select', required: true, default: 'free', options: ASK_KINDS },
    { key: 'options', label: 'Options', kind: 'labels', required: true, help: 'Buttons: one to three, up to 20 characters each. List: up to ten, up to 24 characters each.', displayOptions: forKinds(['buttons', 'list']) },
    { key: 'listButton', label: 'List button', kind: 'text', default: 'Choose', help: 'The text on the button that opens the list, up to 20 characters.', displayOptions: forKinds(['list']) },
    {
      key: 'template',
      label: 'Template when the chat is closed',
      kind: 'select',
      loadOptions: 'wa_templates',
      help: 'WhatsApp lets a business write first only with an approved template. When the person has not written in the last 24 hours this template goes, and the question follows their reply. Without one the step takes "failed" then.',
    },
    { key: 'params', label: 'Template values', kind: 'params', loadOptions: 'wa_template_params', dependsOn: ['template'], help: 'One value for each {{n}} of the template, its header media and its button link.' },
    { key: 'templateAsks', label: 'The template asks the question', kind: 'boolean', default: false, help: 'On: the template goes every time, in the language of the person, and their reply to it is the answer.' },
    { key: 'timeoutMinutes', label: 'Wait for the answer (minutes)', kind: 'minutes', required: true, default: 1440 },
    { key: 'remindAfterMinutes', label: 'Remind after (minutes)', kind: 'minutes', help: 'Empty or 0: no reminder. Shorter than the wait.' },
    { key: 'reminder', label: 'Reminder', kind: 'textarea', help: 'Empty: the question again. When the chat is closed by then, the template goes again instead.' },
    { key: 'saveAs', label: 'Keep the answer as', kind: 'text', help: 'The name the answer is kept under on the contact, like opening_hours. Empty: the id of this step.' },
  ],
}

Object.assign(MESSAGE_NODES, needContact({ whatsapp: WHATSAPP, 'whatsapp.ask': ASK, sms: SMS }), { send_email: SEND_EMAIL })

// Retired here: kept so saved graphs and parked runs still work, upgraded on load (migrate/messaging.ts).
const RETIRED: Record<string, string> = {
  'whatsapp.template': 'whatsapp',
  'whatsapp.text': 'whatsapp',
  'whatsapp.media': 'whatsapp',
  'whatsapp.buttons': 'whatsapp',
  'link.send': 'whatsapp',
  'sms.template': 'sms',
  'email.send': 'send_email',
  'message.send': 'whatsapp',
}
for (const [type, replacedBy] of Object.entries(RETIRED)) MESSAGE_NODES[type] = { ...MESSAGE_NODES[type], deprecated: { replacedBy } }

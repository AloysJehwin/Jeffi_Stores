import { needContact, type NodeSpec } from './types'

export const CONTACT_NODES: Record<string, NodeSpec> = needContact({
  'contact.tag': {
    label: 'Tag contact',
    category: 'contact',
    description: 'Adds or removes tags on the contact’s record.',
    ports: ['ok', 'error'],
    fields: [
      { key: 'tags', label: 'Tags', kind: 'labels', required: true },
      {
        key: 'mode',
        label: 'Do',
        kind: 'select',
        default: 'add',
        options: [
          { value: 'add', label: 'Add the tags' },
          { value: 'remove', label: 'Remove the tags' },
        ],
      },
    ],
  },
  'contact.note': {
    label: 'Add note',
    category: 'contact',
    description: 'Keeps a short note on the contact’s record for your team.',
    ports: ['ok', 'error'],
    fields: [{ key: 'text', label: 'Note', kind: 'textarea', required: true }],
  },

  // Contact
  'contact.update': {
    label: 'Update contact',
    category: 'contact',
    description: 'Corrects the name, language, category or city, or adds a note.',
    ports: ['ok', 'error'],
    fields: [{ key: 'fields', label: 'Fields', kind: 'args', required: true }],
  },
  'contact.handoff': {
    label: 'Hand to a person',
    category: 'contact',
    description: 'Stops automation for this contact and flags them for your team.',
    ports: ['out'],
    fields: [{ key: 'reason', label: 'Reason', kind: 'text', required: true }],
  },
  'contact.optout': {
    label: 'Opt out',
    category: 'contact',
    description: 'Adds the contact to do-not-contact and ends the run.',
    ports: [],
    fields: [],
  },

  // Second wave: contact and store
  'contact.check': {
    label: 'Can we reach them?',
    category: 'contact',
    description: 'Checks the contact: opted out, suppressed, handed to a person, outreach off for this number, and for the channel you pick, consent, DND and the calling window. The reason is in the output.',
    ports: ['ok', 'blocked'],
    outputs: [
      { key: 'ok', type: 'boolean', help: 'True when the channel may be used.' },
      { key: 'blocked', type: 'boolean', help: 'True when it is blocked.' },
      { key: 'reason', type: 'string', help: 'The first reason it is blocked.' },
    ],
    fields: [
      { key: 'to', label: 'To (phone)', kind: 'phone', help: 'Empty: the number the run is about.' },
      {
        key: 'channel',
        label: 'For',
        kind: 'select',
        required: true,
        default: 'any',
        help: 'WhatsApp also needs consent; SMS and calls are held back by DND; a call needs the calling window.',
        options: [
          { value: 'any', label: 'any contact' },
          { value: 'whatsapp', label: 'a WhatsApp message' },
          { value: 'sms', label: 'an SMS' },
          { value: 'call', label: 'a phone call' },
        ],
      },
    ],
  },
})

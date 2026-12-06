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

  'contact.consent': {
    label: 'Record WhatsApp opt-in',
    category: 'contact',
    description:
      'Saves a WhatsApp opt-in the person gave you elsewhere, such as a ticked box on your form, with what they agreed to and where, so WhatsApp may reach them. Only a clear yes from the run’s data counts; it never lifts an opt-out and never replaces an earlier opt-in.',
    ports: ['yes', 'no', 'blocked'],
    outputs: [
      { key: 'consented', type: 'boolean', help: 'True when they have opted in (now or before).' },
      { key: 'recorded', type: 'boolean', help: 'True when this node saved the opt-in.' },
      { key: 'already', type: 'boolean', help: 'True when they had opted in before.' },
      { key: 'reason', type: 'string', help: 'Why not: not_given, opted_out or store_customer.' },
    ],
    fields: [
      { key: 'consent', label: 'Their answer', kind: 'text', required: true, help: 'From the run’s data, e.g. {{input.whatsapp_opt_in}}. Only true, yes, on or 1 counts as a yes.' },
      { key: 'wording', label: 'What they agreed to', kind: 'textarea', required: true, help: 'The exact text next to the box, naming your business and WhatsApp. Kept with the opt-in.' },
      { key: 'source', label: 'Where', kind: 'text', required: true, help: 'Where they agreed, e.g. Website signup form.' },
      { key: 'proof', label: 'Reference', kind: 'text', help: 'Optional: the form submission id or page, kept with the opt-in.' },
      { key: 'to', label: 'Phone', kind: 'phone', help: 'Empty: the number the run is about.' },
    ],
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

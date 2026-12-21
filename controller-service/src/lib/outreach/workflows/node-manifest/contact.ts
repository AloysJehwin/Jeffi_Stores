import { CONTROLLER_ROLES, ROLE_LABELS } from '@/lib/controller-auth/roles'
import { forOps, serviceFields, TOOL_FIELDS } from './ops'
import { needContact, type NodeSpec, type OperationSpec } from './types'

const OPERATIONS: OperationSpec[] = [
  {
    value: 'get',
    label: 'Get',
    description: "Reads what is known about the contact: business, owner's first name, category, city, language, status, WhatsApp consent, opt-out and hand-off state, website state and the last call. The phone is masked.",
  },
  {
    value: 'update',
    label: 'Update',
    description: "Corrects or adds to the contact's record: the owner's name, preferred language, category, city or a short note; saves the details they give for their website (business, what they do, customers, highlights, hours, address, the contact shown on the site, a style); and links the email they want their account under. Pass only what they just said. Never changes the contact's status.",
    outputs: [
      { key: 'updated', help: 'The record fields that were saved.', type: 'array' },
      { key: 'building', help: 'True when the website design is being made.', type: 'boolean' },
      { key: 'missing', help: 'What the website still needs to be designed.', type: 'array' },
      { key: 'accountLinked', help: 'True when the account email was saved.', type: 'boolean' },
    ],
  },
  {
    value: 'tag',
    label: 'Tag',
    description: "Adds or removes short tags on the contact's record, up to 20 tags of 40 characters.",
    outputs: [{ key: 'tags', help: "The contact's tags now.", type: 'array' }],
  },
  {
    value: 'add_note',
    label: 'Add note',
    description: "Keeps a short note on the contact's record for the team; the last 20 notes are kept.",
  },
  {
    value: 'record_consent',
    label: 'Record consent',
    description:
      'Saves a WhatsApp opt-in the person gave, with what they agreed to and where, so WhatsApp may reach them. Only a clear yes counts; it never lifts an opt-out and never replaces an earlier opt-in.',
    outputs: [
      { key: 'decision', help: 'yes when they opted in, no when they did not, blocked when they are opted out.' },
      { key: 'consented', help: 'True when they have opted in (now or before).', type: 'boolean' },
      { key: 'recorded', help: 'True when this step saved the opt-in.', type: 'boolean' },
      { key: 'already', help: 'True when they had opted in before.', type: 'boolean' },
      { key: 'reason', help: 'Why not: not_given, opted_out or store_customer.' },
    ],
  },
  {
    value: 'check_reachable',
    label: 'Check reachability',
    description:
      'Checks whether the contact may be reached now: opted out, suppressed, handed to a person, outreach off for this number, and for the channel you pick, consent, do-not-disturb and the calling window. Sends nothing and changes nothing; the item says reachable and why not.',
    outputs: [
      { key: 'reachable', help: 'True when the channel may be used.', type: 'boolean' },
      { key: 'reasons', help: 'Every reason it is blocked.', type: 'array' },
      { key: 'reason', help: 'The first reason it is blocked.' },
      { key: 'channel', help: 'The channel that was checked.' },
    ],
  },
  {
    value: 'hand_off',
    label: 'Hand to a person',
    description: 'Stops automation for this contact and flags them for the team, with the reason. For when they ask for a person or the matter is beyond the automation. Nothing is sent to them after this until the team resumes.',
    outputs: [
      { key: 'reason', help: 'The reason that was given.' },
      { key: 'teamChat', help: 'With "Open a Team WhatsApp chat": the chat opened for the team, its id and url.', type: 'object' },
      { key: 'teamChatError', help: 'Why no chat was opened: no_team_number (bind one in Providers → Numbers), no_phone or team_chat_failed.' },
      { key: 'teamChatHint', help: 'With no_team_number: where to bind the number (/providers/numbers#team).' },
    ],
  },
  {
    value: 'opt_out',
    label: 'Opt out',
    description: 'Puts the contact on the do-not-contact list because they asked not to be contacted again. In a workflow it ends the run.',
    ports: [],
    outputs: [{ key: 'optedOut', help: 'True once they are on the list (when used as an agent tool).', type: 'boolean' }],
  },
  {
    value: 'add_to_list',
    label: 'Add to list',
    description: 'Moves the contact to an outreach list.',
    outputs: [
      { key: 'listId', help: 'The list they are on now.' },
      { key: 'from', help: 'The list they were on.' },
    ],
  },
]

const LANGUAGE_OPTIONS = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'Hindi' },
  { value: 'ta', label: 'Tamil' },
  { value: 'te', label: 'Telugu' },
  { value: 'kn', label: 'Kannada' },
  { value: 'ml', label: 'Malayalam' },
  { value: 'mr', label: 'Marathi' },
  { value: 'bn', label: 'Bengali' },
  { value: 'gu', label: 'Gujarati' },
] as const

export const CONTACT_NODES: Record<string, NodeSpec> = needContact({
  contacts: {
    label: 'Contacts',
    category: 'contact',
    description: "The contact the run is about: read or correct their record, tag them, note something, record their WhatsApp consent, check they can be reached, hand them to a person, opt them out or move them to a list.",
    app: 'Contacts',
    icon: 'address-book',
    ports: ['out'],
    usableAsTool: true,
    toolDescription: 'Works on the record of the person you are talking to: read what is known, correct their details, tag them or add a note, record their consent, hand them to the team or opt them out when they ask.',
    operations: OPERATIONS,
    fields: [
      ...serviceFields({ operations: OPERATIONS, defaultOperation: 'get' }),
      { key: 'ownerName', label: 'Owner name', kind: 'text', displayOptions: forOps(['update']), help: 'As they said it.' },
      { key: 'language', label: 'Language', kind: 'select', options: LANGUAGE_OPTIONS, fromAI: true, displayOptions: forOps(['update']), help: 'Their preferred language.' },
      { key: 'category', label: 'Category', kind: 'text', displayOptions: forOps(['update']), help: 'What kind of business it is.' },
      { key: 'city', label: 'City', kind: 'text', displayOptions: forOps(['update']) },
      { key: 'note', label: 'Note', kind: 'textarea', displayOptions: forOps(['update']), help: 'A short note worth keeping for later.' },
      {
        key: 'siteDetails',
        label: 'Website details',
        kind: 'collection',
        displayOptions: forOps(['update']),
        help: 'What the owner says about their business, for the website. Only what they just said; leave out anything unknown. Owner name, city and language above are saved with these.',
        fields: [
          { key: 'businessName', label: 'Business name', kind: 'text' },
          { key: 'whatTheyDo', label: 'What they do', kind: 'text', help: 'What the business does or sells.' },
          { key: 'audience', label: 'Customers', kind: 'text', help: 'Who their customers are.' },
          { key: 'highlights', label: 'Highlights', kind: 'textarea', help: 'Up to 6, one per line.' },
          { key: 'phone', label: 'Phone on the site', kind: 'text' },
          { key: 'email', label: 'Email on the site', kind: 'text' },
          { key: 'whatsapp', label: 'WhatsApp on the site', kind: 'text' },
          { key: 'useCalledNumber', label: 'Show the number we called', kind: 'boolean', default: false },
          { key: 'hours', label: 'Opening hours', kind: 'text' },
          { key: 'address', label: 'Address', kind: 'text' },
          { key: 'style', label: 'Style', kind: 'text', help: 'A look they like.' },
        ],
      },
      { key: 'accountEmail', label: 'Account email', kind: 'text', displayOptions: forOps(['update']), help: 'The email their Jeffi Stores account is under, so the website shows when they sign in. Only when they offer one.' },
      { key: 'tags', label: 'Tags', kind: 'labels', required: true, fromAI: true, displayOptions: forOps(['tag']) },
      {
        key: 'mode',
        label: 'Do',
        kind: 'select',
        default: 'add',
        displayOptions: forOps(['tag']),
        options: [
          { value: 'add', label: 'Add the tags' },
          { value: 'remove', label: 'Remove the tags' },
        ],
      },
      { key: 'text', label: 'Note', kind: 'textarea', required: true, displayOptions: forOps(['add_note']), help: 'Up to 500 characters.' },
      { key: 'consent', label: 'Their answer', kind: 'text', required: true, displayOptions: forOps(['record_consent']), help: 'From the run’s data, such as {{= $json.whatsapp_opt_in }}, or left to the model under an agent. Only true, yes, on or 1 counts as a yes; a typed yes is refused.' },
      { key: 'wording', label: 'What they agreed to', kind: 'textarea', required: true, displayOptions: forOps(['record_consent']), help: 'The exact text next to the box, naming your business and WhatsApp. Kept with the opt-in.' },
      { key: 'source', label: 'Where', kind: 'text', required: true, displayOptions: forOps(['record_consent']), help: 'Where they agreed, such as Website signup form.' },
      { key: 'proof', label: 'Reference', kind: 'text', displayOptions: forOps(['record_consent']), help: 'Optional: the form submission id or page, kept with the opt-in. Under an agent: their exact words.' },
      { key: 'recordingAck', label: 'Heard the recording notice', kind: 'boolean', default: false, toolOnly: true, displayOptions: forOps(['record_consent']), help: 'On a call: they carried on after hearing it may be recorded. Kept with the opt-in as evidence.' },
      { key: 'to', label: 'Phone', kind: 'phone', displayOptions: forOps(['record_consent', 'check_reachable']), help: 'Empty: the number the run is about.' },
      {
        key: 'channel',
        label: 'For',
        kind: 'select',
        required: true,
        default: 'any',
        displayOptions: forOps(['check_reachable']),
        help: 'WhatsApp also needs consent; SMS and calls are held back by do-not-disturb; a call needs the calling window.',
        options: [
          { value: 'any', label: 'any contact' },
          { value: 'whatsapp', label: 'a WhatsApp message' },
          { value: 'sms', label: 'an SMS' },
          { value: 'call', label: 'a phone call' },
        ],
      },
      { key: 'reason', label: 'Reason', kind: 'text', required: true, displayOptions: forOps(['hand_off']), help: 'Why the team should take over.' },
      {
        key: 'teamChat',
        label: 'Open a Team WhatsApp chat',
        kind: 'boolean',
        default: false,
        displayOptions: forOps(['hand_off']),
        help: 'Opens their chat in Support → Team WhatsApp for the team below. Nothing is sent to them. Needs a Team WhatsApp number bound in Providers → Numbers; without one the hand-off still happens and the output says no_team_number.',
      },
      {
        key: 'teamRole',
        label: 'Team',
        kind: 'select',
        displayOptions: { show: { operation: ['hand_off'], teamChat: [true] } },
        help: 'The team the chat is assigned to. Empty: unassigned, or the member’s team.',
        options: CONTROLLER_ROLES.map(r => ({ value: r, label: ROLE_LABELS[r] })),
      },
      {
        key: 'teamMember',
        label: 'Member',
        kind: 'select',
        loadOptions: 'team_members',
        dependsOn: ['teamRole'],
        displayOptions: { show: { operation: ['hand_off'], teamChat: [true] } },
        help: 'Optional: one person on that team.',
      },
      { key: 'listId', label: 'List', kind: 'list', required: true, displayOptions: forOps(['add_to_list']) },
      ...TOOL_FIELDS,
    ],
  },
  'contact.tag': {
    label: 'Tag contact',
    category: 'contact',
    deprecated: { replacedBy: 'contacts' },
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
    deprecated: { replacedBy: 'contacts' },
    description: 'Keeps a short note on the contact’s record for your team.',
    ports: ['ok', 'error'],
    fields: [{ key: 'text', label: 'Note', kind: 'textarea', required: true }],
  },

  // Contact
  'contact.update': {
    label: 'Update contact',
    category: 'contact',
    deprecated: { replacedBy: 'contacts' },
    description: 'Corrects the name, language, category or city, or adds a note.',
    ports: ['ok', 'error'],
    fields: [{ key: 'fields', label: 'Fields', kind: 'args', required: true }],
  },
  'contact.handoff': {
    label: 'Hand to a person',
    category: 'contact',
    deprecated: { replacedBy: 'contacts' },
    description: 'Stops automation for this contact and flags them for your team.',
    ports: ['out'],
    fields: [{ key: 'reason', label: 'Reason', kind: 'text', required: true }],
  },
  'contact.optout': {
    label: 'Opt out',
    category: 'contact',
    deprecated: { replacedBy: 'contacts' },
    description: 'Adds the contact to do-not-contact and ends the run.',
    ports: [],
    fields: [],
  },

  'contact.consent': {
    label: 'Record WhatsApp opt-in',
    category: 'contact',
    deprecated: { replacedBy: 'contacts' },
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
    deprecated: { replacedBy: 'contacts' },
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

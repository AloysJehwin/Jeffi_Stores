import type { FieldSpec, NodeSpec } from './types'

// Reaching a business that never asked: a preview of its own store, and mails that keep the rules by themselves
// (docs/SHOP_EMAILS.md, docs/SHOP_CONTACT_RULES.md).

const COUNTRY: FieldSpec = { key: 'country', label: 'Country', kind: 'text', required: true, help: 'Its two letters (US, AU) or its English name.' }

const followUp = (n: number, days: number): FieldSpec[] => [
  { key: `followUp${n}`, label: `Follow-up ${n}`, kind: 'textarea', help: 'Goes only when nobody answered. Empty: none.' },
  { key: `followUp${n}Days`, label: `Days before follow-up ${n}`, kind: 'number', default: days, min: 2, max: 30, help: 'Counted from the mail before it.' },
]

export const OUTREACH_MAIL_NODES: Record<string, NodeSpec> = {
  'email.outreach': {
    label: 'Email a business and wait',
    category: 'message',
    app: 'Email',
    icon: 'mail',
    description:
      'Writes the first mail to a business that never asked, and up to two follow-ups, as drafts. A person releases them; they then go out in its working hours, inside the daily limit. Every mail names the sender and has a link to stop. Waits for an answer.',
    ports: ['replied', 'no_answer', 'stopped', 'failed'],
    waits: true,
    outputs: [
      { key: 'state', type: 'string', help: 'How it ended: replied, no_answer, stopped or failed.' },
      { key: 'reason', type: 'string', help: 'Why: signed_up when they took the store; said_no, link, preview, other_way or complaint when they want nothing more; no_contact when they had said so before.' },
      { key: 'answer', type: 'string', help: 'What they wrote. The whole conversation is in Support.' },
      { key: 'address', type: 'string', help: 'The address it was written to.' },
      { key: 'error', type: 'string', help: 'Why nothing was written: country_closed, not_seen, written_before, an address_… fault, and on a test not_a_test_address.' },
    ],
    fields: [
      { key: 'to', label: 'To (email)', kind: 'text', required: true, help: 'The address the business itself made public.' },
      { key: 'name', label: 'Business name', kind: 'text', required: true },
      COUNTRY,
      { key: 'region', label: 'State', kind: 'text', help: 'Like US-TX. Mails arrive in the working hours there.' },
      { key: 'foundOn', label: 'Where the address was found', kind: 'text', required: true, help: 'Every mail says it, like openstreetmap.org.' },
      { key: 'seen', label: 'What a person saw on their page', kind: 'textarea', help: 'Needed in Australia: the address stands on their own page, with no wish against such mails.' },
      { key: 'shopId', label: 'Shop on the list', kind: 'text', help: 'The id of its entry under Shops, when it has one.' },
      { key: 'preview', label: 'Link to their preview', kind: 'text', help: 'Its picture is shown under the link in the mail.' },
      { key: 'subject', label: 'Subject', kind: 'text', required: true, help: 'Says what the mail is about. The follow-ups keep it.' },
      { key: 'body', label: 'First mail', kind: 'textarea', required: true, help: 'Name, postal address, where we found them and the link to stop are added by themselves.' },
      ...followUp(1, 4),
      ...followUp(2, 7),
      { key: 'waitDays', label: 'Wait for an answer (days)', kind: 'number', default: 10, min: 1, max: 60, help: 'Counted from the last mail.' },
    ],
  },
  'store.preview': {
    label: 'Make a store preview',
    category: 'store',
    app: 'Stores',
    icon: 'building-store',
    description: 'Makes a page that shows a business how its own online store would look: its name, its kind of goods, its colours and products. Only who has the link sees it; it is deleted after 30 days.',
    ports: ['ok', 'error'],
    outputs: [
      { key: 'url', type: 'string', help: 'The link to the preview.' },
      { key: 'ownProducts', type: 'number', help: 'How many products are theirs; the others are examples.' },
      { key: 'expiresAt', type: 'string', help: 'When it is deleted.' },
      { key: 'error', type: 'string', help: 'Why there is none: trade when nobody can tell what they sell, removed when they want none.' },
    ],
    fields: [
      { key: 'name', label: 'Business name', kind: 'text', required: true },
      { key: 'category', label: 'What the business sells', kind: 'text', help: 'In their words, like "textile shop".' },
      { key: 'products', label: 'Their products', kind: 'textarea', help: 'One per line or with commas between them; a price at the end is shown. Empty: examples of their trade.' },
      { key: 'city', label: 'City', kind: 'text' },
      { ...COUNTRY, required: false, help: 'Its two letters or its English name. Empty: India.' },
      { key: 'language', label: 'Language', kind: 'text', help: 'Like en or ta. Empty: English.' },
      { key: 'colours', label: 'Their colours', kind: 'text', help: 'In words, like "dark red and gold".' },
      { key: 'shopId', label: 'Shop on the list', kind: 'text', help: 'The id of its entry under Shops, when it has one. A second preview for it adds to the first.' },
    ],
  },
}

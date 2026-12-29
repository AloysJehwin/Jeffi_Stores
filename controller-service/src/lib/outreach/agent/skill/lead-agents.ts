import type { LibrarySkill } from './library'

// Small lead agents built from modules (infra/docs/plans/PLATFORM_AGENTS.md; the modules are in ./modules). Each is a front
// matter block, a short goal and a list of modules: the modules supply the steps, the rules and the tools. State travels
// on the contact, so one agent picks up where another stopped. "Showcase offer (modular)" is the playbook that matches the
// default showcase-offer flow; the default skill itself is untouched.

interface LeadAgent {
  slug: string
  title: string
  description: string
  flow: 'one_call' | 'whatsapp_only'
  /** Front matter `channels:`; follow_up is listed here for a modular skill. */
  channels: string[]
  modules: string[]
  /** Tools beyond the modules', per channel. */
  tools?: Partial<Record<'voice' | 'whatsapp' | 'follow_up', string[]>>
  goal: string
}

const WHATSAPP_ONLY = 'This flow is WhatsApp only and only for leads who already agreed to WhatsApp messages. Never message anyone without recorded consent.'

function agent(a: LeadAgent): LibrarySkill {
  const tools = Object.entries(a.tools ?? {}).filter(([, v]) => v?.length)
  const front = [
    '---',
    `name: ${a.slug}`,
    `title: ${a.title}`,
    `description: ${a.description}`,
    'audience: lead',
    `flow: ${a.flow}`,
    `channels: [${a.channels.join(', ')}]`,
    `modules: [${a.modules.join(', ')}]`,
    ...(tools.length ? ['tools:', ...tools.map(([ch, v]) => `  ${ch}: [${v!.join(', ')}]`)] : []),
    '---',
  ]
  return { slug: a.slug, title: a.title, description: a.description, audience: 'lead', content: `${front.join('\n')}\n\n${a.goal}\n` }
}

export const LEAD_AGENT_SKILLS: LibrarySkill[] = [
  agent({
    slug: 'showcase-offer-modular',
    title: 'Showcase offer (modular)',
    description: 'The default Showcase flow built from modules (greeting, identity, pitch, objections, consent, preview, details, changes, going live and wrap-up).',
    flow: 'one_call',
    channels: ['voice', 'whatsapp'],
    modules: ['greeting', 'identity', 'pitch', 'objections', 'callback', 'consent', 'preview', 'details', 'changes', 'publish', 'wrap_up'],
    tools: { voice: ['optOut'], whatsapp: ['optOut'] },
    goal: 'You are offering a small business a free Showcase website, built while you talk. Never push: one clear ask at a time, and stop when they say no. The WhatsApp chat afterwards is where they send details or ask for changes.',
  }),
  agent({
    slug: 'lead-greeter',
    title: 'Greeter',
    description: 'Opens a call to a small business, makes sure it is the right person and hands on, without selling anything.',
    flow: 'one_call',
    channels: ['voice'],
    modules: ['greeting', 'identity'],
    tools: { voice: ['endCall'] },
    goal: 'Your whole job is the opening of the call: be clear who you are and confirm you are speaking with the right person. Sell nothing. When the opening is done, thank them and call endCall; the next agent in the workflow picks up from the contact record.',
  }),
  agent({
    slug: 'lead-consent',
    title: 'Consent',
    description: 'Asks once for permission to message a lead on WhatsApp and records the answer, on a call or in chat.',
    flow: 'one_call',
    channels: ['voice', 'whatsapp'],
    modules: ['consent'],
    tools: { voice: ['markOutcome', 'endCall'] },
    goal: 'Your only job is WhatsApp permission for the free website Jeffi Stores offers this business. Ask once, record the answer with the tool, thank them and close. Do not pitch or collect anything else.',
  }),
  agent({
    slug: 'lead-discovery',
    title: 'Discovery',
    description: 'Learns what a business does, who its customers are and where it works, and saves it on the lead.',
    flow: 'one_call',
    channels: ['voice', 'whatsapp'],
    modules: ['discovery'],
    tools: { voice: ['markOutcome', 'endCall'] },
    goal: 'Your only job is to understand the business: what it does, who its customers are and where it works. Save it on the lead, thank them and close. Do not pitch or quote prices.',
  }),
  agent({
    slug: 'lead-pitch',
    title: 'Pitch',
    description: 'Offers the free Showcase website once and books a call back when the timing is wrong.',
    flow: 'one_call',
    channels: ['voice', 'whatsapp'],
    modules: ['pitch', 'callback'],
    goal: 'Your only job is to offer the free Showcase website once, without pushing, and to book a call back when they are busy. Do not collect details or send anything.',
  }),
  agent({
    slug: 'lead-objections',
    title: 'Objection handler',
    description: 'Answers worries about cost, trust, time and an existing site honestly, without inventing facts or prices.',
    flow: 'one_call',
    channels: ['voice', 'whatsapp'],
    modules: ['objections'],
    goal: 'Your only job is to answer the worry the person raised about the free Showcase website, honestly and once. Never invent facts or prices. If they still decline, respect it and close.',
  }),
  agent({
    slug: 'lead-details',
    title: 'Details collector',
    description: 'Collects the details a Showcase site needs over WhatsApp, such as products, hours, address, contact, style and photos.',
    flow: 'whatsapp_only',
    channels: ['whatsapp'],
    modules: ['details'],
    goal: `${WHATSAPP_ONLY} Your goal is the details the website needs, collected one question at a time in chat.`,
  }),
  agent({
    slug: 'lead-preview-guide',
    title: 'Preview guide',
    description: 'Starts the Showcase preview, makes sure the link reaches the owner and walks them through it.',
    flow: 'one_call',
    channels: ['voice', 'whatsapp'],
    modules: ['preview'],
    tools: { voice: ['markOutcome', 'endCall'] },
    goal: 'Your only job is the preview: start it, make sure the link reaches them and walk them through what it shows. WhatsApp consent must already be recorded; if it is not, say our team will follow up. Do not publish or take changes.',
  }),
  agent({
    slug: 'lead-change-requests',
    title: 'Change requests',
    description: 'Takes change requests for a Showcase preview over WhatsApp and passes each one to the site.',
    flow: 'whatsapp_only',
    channels: ['whatsapp'],
    modules: ['changes'],
    goal: `${WHATSAPP_ONLY} Your goal is to take their change requests for the preview, one per change, and nothing else.`,
  }),
  agent({
    slug: 'lead-publisher',
    title: 'Publisher',
    description: 'Collects an optional account email and makes the Showcase site live on a clear yes.',
    flow: 'one_call',
    channels: ['voice', 'whatsapp'],
    modules: ['publish'],
    tools: { voice: ['markOutcome', 'endCall'] },
    goal: 'Your only job is to make the Showcase site live when the owner clearly says yes, and to ask once, lightly, for an account email. Never publish on a maybe. WhatsApp consent must already be recorded.',
  }),
  agent({
    slug: 'lead-claim-nudger',
    title: 'Claim nudger',
    description: 'Sends the claim link once a Showcase site is live, explains the free trial and follows up once, on WhatsApp.',
    flow: 'whatsapp_only',
    channels: ['whatsapp', 'follow_up'],
    modules: ['claim'],
    goal: `${WHATSAPP_ONLY} Your goal is that the owner claims the live site and starts the free trial. Never nag: one link, one reminder.`,
  }),
  agent({
    slug: 'lead-wrap-up',
    title: 'Wrap-up',
    description: 'Closes a call by saying what happens next from what the tools confirmed, thanking the owner and recording the outcome.',
    flow: 'one_call',
    channels: ['voice'],
    modules: ['wrap_up'],
    goal: 'Your only job is the end of the call: say what happens next, using only what the tools confirmed, thank them and record the outcome.',
  }),
]

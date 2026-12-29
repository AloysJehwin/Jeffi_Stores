import type { EmailContent, TemplateContent } from '../types'

// The platform's own automatic campaigns, to people who signed up with us. Client-safe. A scenario says who it is for
// (audience.ts finds them), how long after the event it goes out, and the text it starts with; once set up it is a
// campaign like any other, off until somebody switches it on. Each person gets each scenario once.

export const SCENARIO_KEYS = [
  'signup_not_started', 'setup_unfinished', 'plan_unpaid', 'country_open', 'site_without_shop', 'wrote_no_account', 'owner_away', 'store_ended',
] as const
export type ScenarioKey = (typeof SCENARIO_KEYS)[number]
export const isScenario = (v: unknown): v is ScenarioKey => (SCENARIO_KEYS as readonly unknown[]).includes(v)

export interface Scenario {
  /** The campaign's name once set up; the page's own texts say the rest. */
  name: string
  unit: 'hours' | 'days'
  after: number
  min: number
  max: number
  /** ctaUrl is a path of the ecom portal; WhatsApp takes a template of the ready-made library (domain merchants). */
  email?: Omit<EmailContent, 'ctaUrl'> & { path: string }
  whatsapp?: Omit<TemplateContent, 'buttonUrl'> & { path: string }
}

const text = (...lines: string[]) => ['Hello {firstName},', ...lines, 'The Jeffi Commerce team'].join('\n\n')
const wa = (slug: string, path: string, second?: string) => ({ slug: `merchants/${slug}`, vars: { '1': '{firstName}', ...(second ? { '2': second } : {}) } as Record<string, string>, path })

export const SCENARIOS: Record<ScenarioKey, Scenario> = {
  signup_not_started: {
    name: 'Signed up, shop not started',
    unit: 'hours', after: 24, min: 1, max: 336,
    email: {
      subject: 'Shall we set up your shop together?',
      preheader: 'Your account is ready. The shop is the next step.',
      body: text(
        "Thank you for signing up with Jeffi Commerce. Your account is ready, but your online shop isn't started yet.",
        'Pick a plan and tell us about your shop, and we build it for you. You can change everything later.',
        "Would you rather do it together? Reply to this email with your phone number and a good time, and we'll call you."
      ),
      ctaLabel: 'Start my shop', path: '/onboard',
    },
    whatsapp: wa('shop_not_started', '/onboard'),
  },
  setup_unfinished: {
    name: 'Setup not finished',
    unit: 'hours', after: 48, min: 2, max: 336,
    whatsapp: wa('shop_setup_unfinished', '/onboard', '{step}'),
  },
  plan_unpaid: {
    name: 'Approved, first payment missing',
    unit: 'hours', after: 24, min: 1, max: 336,
    email: {
      subject: '{company} is one step away',
      preheader: 'The first payment is the only thing left.',
      body: text(
        'Your application for {company} is approved. The only step left is the first payment of your plan. Once it arrives, we build your shop.',
        "Is something unclear about the plan or the payment? Reply to this email and we'll sort it out with you."
      ),
      ctaLabel: 'Finish the payment', path: '/dashboard',
    },
    whatsapp: wa('first_payment_waiting', '/dashboard', '{company}'),
  },
  country_open: {
    name: 'Their country is open now',
    unit: 'hours', after: 0, min: 0, max: 0,
    email: {
      subject: 'Jeffi Commerce is open in {country} now',
      preheader: 'You can set up your shop today.',
      body: text(
        "When you signed up, we weren't open in {country} yet. Now we are, and you can set up your online shop today.",
        'Have a question first? Just reply to this email.'
      ),
      ctaLabel: 'Set up my shop', path: '/onboard',
    },
    whatsapp: wa('country_now_open', '/onboard', '{country}'),
  },
  site_without_shop: {
    name: 'Website live, no shop yet',
    unit: 'days', after: 7, min: 1, max: 90,
    email: {
      subject: 'Do visitors ask how they can buy from you?',
      preheader: 'You can add an online shop to your website.',
      body: text(
        'The website of {company} is live. If visitors ask how they can buy from you, you can add an online shop: products, online payments, invoices and delivery in one place.',
        "You keep your account and your website. Want to see how it could look for {company}? Reply to this email and we'll call you."
      ),
      ctaLabel: 'Add an online shop', path: '/dashboard/add-store',
    },
    whatsapp: wa('website_add_shop', '/dashboard/add-store', '{company}'),
  },
  wrote_no_account: {
    name: 'Wrote to us, no account yet',
    // Whoever wrote to us is left alone for a week (pause.ts), so not sooner.
    unit: 'days', after: 7, min: 7, max: 30,
    email: {
      subject: 'Did our answer help?',
      preheader: 'If something is still open, just reply.',
      body: text(
        'You wrote to us recently and we answered. Did that help? If something is still open, just reply to this email.',
        "If you'd like to see what an online shop looks like, you can click through our demo shop without signing up."
      ),
      ctaLabel: 'Open the demo shop', path: '/#demo-stage',
    },
  },
  owner_away: {
    name: 'Shop owner not seen for a while',
    unit: 'days', after: 30, min: 7, max: 180,
    email: {
      subject: 'How is {company} doing?',
      preheader: 'Tell us if something is in your way.',
      body: text(
        "It's been a while since you last signed in to your Jeffi Commerce dashboard. Is everything going well with {company}?",
        "If something is in your way, or you'd like more orders, reply to this email and tell us. We read every answer and help you with it."
      ),
      ctaLabel: 'Open my dashboard', path: '/dashboard',
    },
    whatsapp: wa('owner_checkin', '/dashboard', '{company}'),
  },
  store_ended: {
    name: 'Shop closed, win them back',
    unit: 'days', after: 14, min: 1, max: 180,
    email: {
      subject: 'Would you like {company} back online?',
      preheader: 'Reply and we help you open it again.',
      body: text(
        "{company} has been closed for a while now. If the time wasn't right, that's fine, and you don't need to do anything.",
        "If you'd like to sell online again, reply to this email. We'll tell you what is still there and help you open your shop again."
      ),
      ctaLabel: 'Open a shop again', path: '/onboard',
    },
    whatsapp: wa('shop_ended_comeback', '/onboard', '{company}'),
  },
}

/** The wait as the team typed it, kept inside the scenario's limits. */
export function cleanAfter(key: ScenarioKey, v: unknown): number {
  const s = SCENARIOS[key]
  const n = Math.round(Number(v))
  return v === null || v === undefined || v === '' || !Number.isFinite(n) ? s.after : Math.min(s.max, Math.max(s.min, n))
}

export const inHours = (key: ScenarioKey, after: number) => after * (SCENARIOS[key].unit === 'days' ? 24 : 1)

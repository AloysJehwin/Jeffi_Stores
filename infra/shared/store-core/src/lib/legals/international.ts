import { countryInfo } from '@jeffi/i18n'
import { LEGAL_NOTICE, isEuMember, isEuropeanStore } from '@/lib/legals/europe'
import type { Policy, Section } from '@/lib/legals/policies'
import { MERCHANT_AGREEMENT_INTL } from '@/lib/legals/merchant-agreement'
import type { MessagingChannel } from '@/lib/messaging/audiences'

// The policies of a store outside India: the same pages, slugs and section numbers, with India's law, tax, payment,
// carrier and grievance-officer clauses replaced. Written in the flagship's name like the Indian text, so the tenant
// template (applyReplacements) puts in the store's own name, address and email. Pure: country, city and currency are
// passed in. Lawyer review pending.

const UPDATED = '24 Dec 2026'

export interface LegalTerms {
  /** ISO code of the store's country. */
  code: string
  /** The store's country as it reads in a sentence: 'Germany', 'the United Kingdom'. */
  country: string
  /** City and country for the courts clause, 'Munich, Germany'; the country alone when the city is unknown. */
  place: string
  /** Code and English name, e.g. 'EUR (Euro)'. */
  currency: string
  /** A store in the EU, the EEA or the UK: its consumers may withdraw from a purchase within 14 days. */
  europe: boolean
  /** The store's phone number in international form, for a store in an EU member state only: its legal pages name it. */
  phone?: string
  /** The channels besides email the store can send order updates on. */
  messages?: MessagingChannel[]
}

const CARRIED_BY: Record<MessagingChannel, string> = { sms: 'Amazon Web Services for SMS', whatsapp: 'Meta for WhatsApp' }

// Names read with "the": the United Kingdom, the Netherlands, the Cayman Islands.
const ARTICLE = /\b(?:United|Republic|Islands|Netherlands|Philippines|Bahamas|Maldives|Gambia|Comoros|Isle)\b/

function currencyLabel(code: string): string {
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'currency' }).of(code)
    return name && name !== code ? `${code} (${name})` : code
  } catch {
    return code
  }
}

export function legalTerms(region: { country: string; currency: string }, city?: string, phone?: string, messages?: MessagingChannel[]): LegalTerms {
  const code = region.country.trim().toUpperCase()
  const info = countryInfo(code)
  const name = info?.english ?? code
  const country = ARTICLE.test(name) ? `the ${name}` : name
  const town = city?.trim()
  return {
    code,
    country,
    place: town ? `${town}, ${name}` : country,
    currency: currencyLabel(region.currency),
    europe: isEuropeanStore(code),
    // Shoppers are never shown the store's phone number, except on the legal pages of a store in the EU.
    ...(isEuMember(code) && phone?.trim() ? { phone: phone.trim() } : {}),
    ...(messages?.length ? { messages } : {}),
  }
}

type Change = Section['body'] | Section | null

const isSection = (c: Section['body'] | Section): c is Section => typeof c === 'object' && !Array.isArray(c)

// Edits sections by their Indian heading: a body keeps the heading, a section replaces both, null drops it. A heading
// renamed in policies.ts stops matching here; the tests scan the output for Indian terms to catch that.
function rework(p: Policy, changes: Record<string, Change>, before: Section[] = []): Policy {
  const sections = [...before]
  for (const s of p.sections) {
    if (!Object.prototype.hasOwnProperty.call(changes, s.heading)) {
      sections.push(s)
      continue
    }
    const c = changes[s.heading]
    if (c !== null) sections.push(isSection(c) ? c : { heading: s.heading, body: c })
  }
  return { ...p, lastUpdated: UPDATED, sections }
}

/** The seller agreement for a store abroad. The agreement is with Jeffi, so its governing law (section 10) stays. */
export function internationalMerchantAgreement(indian: Policy): Policy {
  return {
    ...rework(indian, {
      '2. Eligibility & onboarding': [
        'You must be at least 18 years old and legally able to run the business you are registering.',
        'You must provide accurate business details: legal business name, business type, the country your business is registered in, your tax or VAT registration number where your country requires one, and a business address where you can receive post.',
        'You must hold, and give us on request, every registration, licence or certificate that the law of your country requires for your business and for what you sell (see section 6).',
        "You authorise us to generate your store's customer-facing legal pages, invoices and seal from the details you submit.",
        'We may decline or suspend an onboarding where details are incomplete, appear fraudulent, or where a required licence for a restricted category is missing.',
      ],
      '3. Your store & your responsibilities': [
        'You are the seller of record. You are responsible for your catalogue, prices, stock accuracy, product descriptions, images, and for fulfilling every order you accept.',
        'You are responsible for the legality of everything you list and sell, and for holding every licence, registration or certificate that your product category requires under the law of your country and of each country you sell to.',
        'You must keep your business and tax details current, issue invoices that meet the law of your country, and charge, collect, report and pay every tax due on your sales, such as VAT or sales tax.',
        "You must handle your customers' data lawfully under the data protection law that applies to you, honour your published returns and shipping policies and your customers' legal rights, and respond to customer complaints.",
      ],
      '4. Payments, settlement & shipping': [
        "Payments are collected through the payment providers offered in your country, which you connect during onboarding or later in your store settings. Each provider's own terms apply between you and that provider, and it settles your sales to your account under those terms.",
        "You ship with the carriers you choose. Where the platform offers a carrier account in your country and you use it, its shipping costs are debited from your prepaid wallet, which you must keep above its minimum balance to keep creating shipments; a carrier you contract yourself bills you directly.",
        'Plan subscription fees are charged per your selected plan and billing interval and are non-refundable except where required by law.',
      ],
      '5. Prohibited items': [
        'You may not list or sell anything illegal to sell in your country or in the country you ship to, counterfeit or infringing goods, stolen goods, weapons and ammunition, explosives, or hazardous materials outside their lawful licensed channels.',
        'No goods whose export or import is banned or needs a licence you do not hold, and no sales to people, organisations or places under sanctions.',
        'No wildlife, endangered species or products derived from them.',
        "No adult/sexual content, no tobacco to minors, and nothing that violates another party's intellectual property.",
        'No products that are recalled, expired, or unsafe.',
      ],
      // Same heading as the Indian section: the licences panel links to its anchor.
      '6. Restricted categories — licences & certificates required': [
        'Some categories are ALLOWED to sell on Jeffi Commerce but require you to hold and submit the relevant licence or certificate along with your onboarding documents. Selling in these categories without the valid document is a breach of this agreement.',
        'Medicines / pharmaceuticals: you may sell medicine and pharmaceutical products only where the law of your country, and of the country you ship to, allows them to be sold online. You must hold the pharmacy or medicines licence your country requires and submit it with your documents. You remain responsible for dispensing rules, prescription requirements, storage and expiry handling.',
        'Food & groceries: if you sell food, beverages or edible products, you must hold the food business registration or licence your country requires and submit it before you go live, and you must meet its food safety and labelling rules.',
        'Health & beauty / cosmetics, and any other category with statutory licensing (e.g. cosmetics, nutraceuticals): you must hold and submit the applicable registration or certificate for that category.',
        'You confirm that every licence or certificate you submit is genuine, current, and issued to the business you are onboarding. We may verify these and may suspend a store selling in a restricted category without a valid document on file.',
      ],
    }),
    slug: MERCHANT_AGREEMENT_INTL,
    title: 'Merchant Agreement & Acceptable Use (outside India)',
    description:
      'The terms for selling on Jeffi Commerce from a store outside India — onboarding, your obligations, payments and settlement, and what you may and may not sell.',
    unlisted: true,
  }
}

function privacy(p: Policy, t: LegalTerms): Policy {
  return rework(p, {
    '1. The short version': [
      'We collect what we need to run your account, fulfil your orders, keep the records tax and accounting law requires, and keep our platform secure — nothing more.',
      'We do not sell your data. Ever.',
      'Third parties only see what they need to do their job (the payment provider sees payment context; the carrier sees the shipping label; our hosting providers hold the data; Google sign-in sees your email if you choose it).',
      'You can download your data from your account, and ask us to correct or delete it anytime by writing to support@jeffistores.in.',
    ],
    '2. Who we are': `Jeffi Stores is operated from ${t.place}. When this policy says "we", "us", or "Jeffi Stores", we mean the business running jeffistores.in. Jeffi Stores is the controller of your personal data; its postal address is in the Contact section below.`,
    '3. Information you give us directly': [
      'Account: name, email, phone number if you add one, avatar (optional), and password if you set one.',
      'For business accounts: company name, VAT or tax number if you give one, business address, industry, and the contact person.',
      'Orders: shipping and billing addresses, a tax number if you add one for your invoice, and any notes you add to the order.',
      'Support: anything you type in the chatbox or send us by email.',
      'Reviews: the rating, photos, and text you submit alongside a review form.',
    ],
    '5. Why we use it': [
      'To run your account: sign you in, persist your cart, send transactional emails (sign-in codes, order, invoice, RFQ updates).',
      'To fulfil orders: print invoices and packing slips, create shipping labels with our carriers, and track delivery status.',
      'To meet tax and accounting law: keep invoices and order records for as long as that law requires.',
      'To prevent fraud and abuse: rate-limit suspicious sign-in attempts, flag risky payment patterns, log admin activity.',
      'To improve the product: aggregate, anonymised analytics. We never act on individual records here.',
      'To communicate, when you ask: order confirmations and shipping updates are mandatory. Marketing emails are opt-in (and there is an unsubscribe link in every email we send).',
      'To deliver business-customer features: discount tiers, RFQ negotiations, and credit-limit decisions for approved business accounts.',
      'Our legal grounds: our contract with you (your account and orders), the law (tax and accounting records), our legitimate interests (security, fraud prevention and improving the store), and your consent (marketing emails, analytics and advertising cookies), which you can withdraw at any time.',
    ],
    '6. How long we keep it': [
      'Account profile: while your account is active, plus 30 days after you close it (a window for account-recovery requests).',
      'Order history and invoices: for as long as tax and accounting law requires from the order date.',
      'Payment metadata (payment provider reference IDs, last 4 of card): 18 months for chargeback handling.',
      'Failed sign-in logs: 90 days, then aggregated and deleted.',
      'Anonymised analytics: indefinitely. These do not identify you.',
      'Backups: rolling 7-day window. Backups age out automatically.',
    ],
    '7. Who we share it with': [
      ...(t.europe
        ? ['Jeffi Commerce, which runs our online shop software: it hosts the store and its data, sends our emails and helps us with technical problems, only on our instructions.']
        : []),
      'Payment providers: the order amount, your name, email and the order id. They hold your card details, not us.',
      'Carriers: the recipient name, full shipping address, phone number if given, and the weight and size of the package.',
      'Hosting providers (Microsoft Azure and Amazon Web Services): our application servers and database, uploaded files such as product images and invoices, and outgoing email. They act only on our instructions, under their data processing terms.',
      'Google (sign-in, Maps autocomplete, Analytics, AdSense): your email and Google id when you choose Google sign-in; address autocomplete queries when you type in an address field; and, for ads, the pages you view and the cookie or device identifiers Google uses to serve and measure them.',
      'Meta (WhatsApp, Facebook, Instagram): when you message us on WhatsApp or interact with our Facebook or Instagram pages, Meta passes us your name, phone number or account id and the message. We use it only to reply to you and handle your order.',
      'AI providers (Anthropic and Azure OpenAI, through our own AI gateway): the prompt you type, or the message text our team asks the assistant to work from. We do not send your account email or phone to the model, and these providers do not train their models on it.',
      'Tax authorities: invoice data when the law requires us to report or file it.',
      'Law enforcement: only when compelled by valid legal process. We will tell you if we are required to share and the law lets us.',
      // Last, so the other lines keep their place: a page's translation is found by it.
      ...(t.messages?.length
        ? [`Message providers (${t.messages.map(c => CARRIED_BY[c]).join(', ')}): your phone number and the order update itself, only if you choose in your account to get updates that way.`]
        : []),
    ],
    '8. Where it is stored': `Your data is held by our hosting providers and may be processed outside ${t.country}, including in ${t.code === 'US' ? 'India' : 'India and the United States'}. ${
      t.europe
        ? "Where it leaves the European Economic Area or the United Kingdom, the transfer is covered by the providers' data processing terms, which include standard contractual clauses."
        : "Any such transfer relies on the providers' data processing terms."
    }`,
    '9. Your rights': [
      'Access — download your profile, saved addresses and orders from Download my data in your account, or ask us for a copy of anything else we hold.',
      'Correction — fix anything wrong in your profile or address book directly, or write to us for changes outside the account pages.',
      'Deletion — close your account and ask us to delete data that the law does not require us to keep.',
      'Withdraw consent — every marketing email has an unsubscribe link, your account preferences page lets you opt out, and Cookie settings changes your cookie choices.',
      'Portability — the download is a JSON file you can keep or take to another service.',
      'Objection and restriction — ask us to stop or limit a use of your data that rests on our legitimate interests.',
      'Complain — write to us first at support@jeffistores.in. You can also complain to the data protection or consumer authority where you live.',
    ],
    // The postal line keeps the flagship's wording: applyReplacements puts the store's operator and address there.
    '14. Contact': `Privacy questions: support@jeffistores.in.${t.phone ? ` Phone: ${t.phone}.` : ''} Complaints: see the Complaints page. Postal: Jeffi Stores, Raipur, Chhattisgarh.`,
  })
}

function terms(p: Policy, t: LegalTerms): Policy {
  return rework(p, {
    '2. Eligibility': [
      'You must be at least 18 years old.',
      'For business accounts you must be authorised to bind the business.',
      'You must provide accurate name, address and email — fraudulent details may cause your order to be cancelled and your account suspended.',
    ],
    '4. Catalog, prices, and stock': [
      `All prices are in ${t.currency}, and taxes are as stated at checkout and on your invoice.`,
      'We try hard to keep stock and prices accurate, but the canonical record is the order confirmation. Where a price is shown that is obviously a system error, we may decline the order and refund any payment.',
      'Product images are illustrative. Products may vary slightly in finish or branding from photo to photo; the product description is the source of truth.',
    ],
    '5. Orders, payments, and invoicing': [
      'An order placed online is an offer to buy. We accept the order when we dispatch it (or, for business credit orders, when we issue the invoice).',
      'We accept the payment methods shown at checkout.',
      'Invoices are emailed and available in your account.',
      'For quotes to business customers: a quoted price is valid for the period stated on the quotation; after that we may revise it based on stock and input cost.',
    ],
    '5a. Bank Offers & Cashback': null,
    '5b. Subscriptions & auto-debit': null,
    ...(t.europe
      ? {
          '6. Cancellation, returns, refunds':
            'See the dedicated Cancellation Policy and Return & Refund Policy. In short: cancellable until dispatch; you may withdraw from a purchase within 14 days of delivery without giving a reason, for example with "Withdraw from contract here" at the foot of every page; defective or wrong items are refunded or replaced, and your legal rights for faulty goods are not affected; refunds settle to the original payment method.',
          // No cap at the order's value: a shop may not limit its liability to a consumer for injury, intent or gross
          // negligence (§ 309 no. 7 BGB; Consumer Rights Act 2015, s. 65).
          '9. Liability': [
            'We do not guarantee that the shop is always available: there can be faults, and we may take it offline for maintenance.',
            'We are liable without limit for death or injury, for loss caused on purpose or by gross negligence, for what we have guaranteed, and wherever the law does not allow a limit.',
            'Otherwise we are liable only if we breach a duty your contract depends on, and only for the loss that could be expected when you ordered.',
            'A manufacturer warranty applies as marked on the product detail page and comes on top of your legal rights for faulty goods, which these terms do not limit.',
          ],
          '10. Changes': 'We update these terms from time to time. Each order follows the terms that were on our site when you placed it.',
        }
      : {}),
    '11. Governing law': `The law of ${t.country} applies. Disputes go to the courts in ${t.place}, unless the law gives you the right to go to the courts where you live. Nothing in these terms takes away the rights you have as a consumer under the law of the country where you live.`,
    '12. Contact': `For account, order, or terms-related queries write to support@jeffistores.in${t.phone ? ` or call ${t.phone}` : ''}. How to make a complaint is set out on the Complaints page.`,
  })
}

// The EU's model withdrawal information (Directive 2011/83/EU, Annex I), which the UK's 2013 regulations follow. The
// form's address is the flagship's so applyReplacements puts in the store's operator, address, email and host. The
// online line is § 356a BGB's withdrawal button (Art. 11a of the Directive). `phone`: a store in the EU's, named with
// its address and email where the model asks for them. WITHDRAWAL, without one, is exported for the order confirmation.
export const withdrawalSection = (phone?: string): Section => ({
  heading: 'Your Right of Withdrawal (14 Days)',
  body: [
    'You have the right to withdraw from your purchase within 14 days without giving any reason.',
    'The 14 days end 14 days after the day you, or someone you name other than the carrier, receive the goods. For an order delivered in several parts, they run from the day you receive the last part.',
    phone
      ? `To withdraw, tell us (Jeffi Stores, Sanjay Gandhi Chowk, Station Road, Raipur, CG 490092, phone ${phone}, email support@jeffistores.in) of your decision with a clear statement before the 14 days are over, for example by letter or email, or with the return option in My Orders. You may use the model form at the end of this section, but you do not have to.`
      : 'To withdraw, tell us of your decision with a clear statement before the 14 days are over, for example by email to support@jeffistores.in or with the return option in My Orders. You may use the model form at the end of this section, but you do not have to.',
    'You can also withdraw online with "Withdraw from contract here" at the foot of every page of our shop, at jeffistores.in/withdrawal. When you use it, we confirm receipt of your withdrawal by email without delay.',
    'We refund all payments received from you, including the standard delivery charge, without undue delay and within 14 days of the day we are told of your decision. We use the payment method you used unless you agree otherwise, and you pay no fee for the refund. We may hold the refund until we have the goods back or you have shown that you sent them, whichever is earlier.',
    'Send the goods back without undue delay and no later than 14 days after telling us. You bear the direct cost of returning them, unless we say we will.',
    'You are only liable for any loss in value of the goods caused by handling them beyond what is needed to establish their nature, characteristics and functioning.',
    'The right does not apply to goods made to your specifications or clearly personalised, goods that can spoil or expire quickly, sealed goods unsuitable for return for health or hygiene reasons once unsealed, sealed audio or video recordings or software once unsealed, or digital content you began to download or stream after agreeing that you would lose the right.',
    `Model withdrawal form — To Jeffi Stores, Sanjay Gandhi Chowk, Station Road, Raipur, CG 490092, ${phone ? `phone ${phone}, email ` : ''}support@jeffistores.in: I hereby give notice that I withdraw from my contract for the sale of the following goods: … Ordered on / received on: … Name: … Address: … Signature (only if this form is sent on paper): … Date: …`,
  ],
})

export const WITHDRAWAL: Section = withdrawalSection()

function returns(p: Policy, t: LegalTerms): Policy {
  const steps = [
    'Step 1: Contact us by email, or from My Orders, with your order number and defect details.',
    'Step 2: Submit photographic or video evidence of the defect.',
    'Step 3: Await approval — we will respond within 2 business days.',
    'Step 4: Return the product via the method we specify.',
    'Step 5: Refund issued within 7–10 business days of receiving the returned item.',
  ]
  const everywhere: Record<string, Change> = {
    '2. Monthly Return & Replacement Limit': [
      'Each customer is allowed a maximum of 1 return or replacement request per calendar month.',
      'This limit applies across all orders — regardless of the reason or the type of request (refund or replacement).',
      'The limit resets on the 1st of each month.',
      'Requests that are rejected by our team do not count toward this limit.',
      'This policy exists because every return pickup incurs a logistics cost that we bear on your behalf, and we want to keep prices fair for all customers.',
    ],
    '5. Return Process': steps,
    '7. Subscriptions & auto-debit': null,
  }
  if (!t.europe) return rework(p, everywhere)
  return rework(
    p,
    {
      ...everywhere,
      '1. Returns — Defective Products Only': {
        heading: '1. Defective, Damaged or Wrong Items',
        body: [
          'Apart from your right of withdrawal above, we take back products that are defective, damaged in transit, or not as described.',
          'Report the problem within 7 days of delivery for a quick refund or replacement under this policy.',
          'Provide photographs or video clearly showing the defect along with your order number.',
          'Your legal rights for faulty goods under the law where you live last longer than 7 days and are not affected by this policy.',
        ],
      },
      '2. Monthly Return & Replacement Limit': {
        heading: '2. No Monthly Limit',
        body: 'There is no limit on how many returns, replacements or withdrawals you can ask for in a month.',
      },
      '3. No Exchange Policy': 'We do not offer product exchanges. Please review product specifications carefully before ordering. Defective items will be repaired, replaced or refunded.',
      '4. Non-Returnable Items': [
        'These limits apply to returns under this policy, not to your right of withdrawal or your legal rights for faulty goods:',
        'Products that have been used, installed, or altered in any way.',
        'Products returned without original packaging.',
        'Custom or special-order items.',
        'Products reported after the 7-day return window.',
        'Consumable items (e.g. cutting discs, abrasives) once opened.',
      ],
      '5. Return Process': [
        'To withdraw within 14 days, use "Withdraw from contract here" at the foot of every page of our shop, or tell us by email or from My Orders. You do not need to give a reason or send photos.',
        'For a defective, damaged or wrong item:',
        ...steps,
      ],
      '6. Refunds': [
        'Refunds are credited to the original payment method only.',
        'Processing takes 7–10 business days after we receive and inspect the return.',
        'Shipping charges are non-refundable unless the defect was caused by our error.',
        'When you withdraw within 14 days, we also refund the standard delivery charge you paid.',
      ],
    },
    [withdrawalSection(t.phone)]
  )
}

function shipping(p: Policy, t: LegalTerms): Policy {
  return rework(p, {
    '1. Delivery Areas': 'We deliver to the countries and areas offered at checkout. Delivery to some remote areas may take additional time or may not be available — you will be told before you place the order.',
    '2. Delivery Timelines': [
      'Standard Delivery: 5–7 business days.',
      'Express Delivery: 2–3 business days (available in select areas).',
      'Heavy or bulk orders may require additional 2–3 business days.',
      'Timelines are estimates and may vary during peak seasons or due to logistics delays.',
    ],
    '5. Tracking': 'A tracking link will be shared by email once your order is dispatched. You can also track your order from the My Orders section of your account.',
    ...(t.europe
      ? {
          '6. Damaged in Transit':
            'Goods travel at our risk until they reach you. If your order arrives visibly damaged, please refuse the delivery or report it within 24 hours with photographic evidence. We will arrange a replacement or refund after verification.',
        }
      : {}),
  })
}

function cancellation(p: Policy, t: LegalTerms): Policy {
  return rework(p, {
    ...(t.europe
      ? {
          '2. Cancellation After Dispatch':
            'Once an order has been dispatched, it can no longer be cancelled, but you can still withdraw from the purchase within 14 days of delivery, as set out in the Return & Refund Policy, for example with "Withdraw from contract here" at the foot of every page. You may also refuse the delivery: we then treat the order as returned and refund it once the item is back with us.',
        }
      : {}),
    '5. Refund on Cancellation': 'Approved cancellation refunds are credited to the original payment method within 7–10 business days. Some payment methods may reflect sooner.',
  })
}

function warranty(p: Policy): Policy {
  return rework(p, {
    '1. Manufacturer Warranty':
      "Most products sold by Jeffi Stores carry the original manufacturer's warranty. The warranty period and terms vary by brand and product category. Warranty details are mentioned on the product packaging or datasheet. The warranty comes on top of your legal rights for faulty goods, which it does not affect.",
  })
}

function faq(p: Policy, t: LegalTerms): Policy {
  return rework(p, {
    Orders: [
      'How do I place an order? — Browse our products, add items to your cart, and proceed to checkout. You can pay online or use other available payment methods.',
      'Can I modify my order after placing it? — Orders can be modified before dispatch by contacting us immediately by email.',
      'How do I track my order? — Log in to your account and visit My Orders for real-time tracking updates.',
      'Do you accept bulk or wholesale orders? — Yes. Contact us directly for bulk pricing and wholesale terms.',
    ],
    Payments: [
      'What payment methods do you accept? — The payment methods shown at checkout.',
      'Is it safe to pay online? — Yes. All payments are processed via secure, PCI-compliant payment gateways. We do not store card information.',
      'Will I receive an invoice? — Yes. An invoice is generated for every order and available in your account under My Orders.',
    ],
    Delivery: [
      'How long does delivery take? — Standard delivery takes 5–7 business days. Express delivery (2–3 days) is available for select locations.',
      'Where do you deliver? — To the countries and areas offered at checkout. Remote areas may have longer delivery times.',
      'What if I am not available to receive the order? — The carrier will try again or leave a notice saying how to collect it. Packages that are not collected are returned to us.',
    ],
    ...(t.europe
      ? {
          'Returns & Refunds': [
            'Can I return a product I no longer need? — Yes, within 14 days of delivery: you have the right to withdraw from the purchase without giving a reason. Use "Withdraw from contract here" at the foot of every page and we confirm receipt by email. See the Return & Refund Policy.',
            'How long does a refund take? — Refunds are processed within 7–10 business days of receiving the returned item.',
            'What if my product arrives damaged? — Report it within 24 hours with photos. We will arrange a replacement or refund after verification.',
          ],
        }
      : {}),
  })
}

function accountDeletion(p: Policy): Policy {
  return rework(p, {
    '3. What we delete': [
      'Your profile: name, email, phone number, avatar and sign-in details, including Google sign-in.',
      'Your saved addresses, wishlist, cart, product reviews and their photos, reward points and referral codes.',
      'Your search history, support chats and sign-in sessions.',
      'Your marketing preferences and notification tokens. You will receive no further emails or messages from us.',
      'App analytics linked to your account are deleted or anonymised.',
    ],
    '4. What we keep, and for how long': [
      'Order history and invoices, including the name and billing or shipping address printed on them: for as long as tax and accounting law requires from the order date. Your email and phone number are removed from these orders, and they are no longer linked to an active account.',
      'Payment references (payment provider ids, last 4 digits of a card): 18 months, for chargebacks and refunds.',
      'Backups: removed automatically within 7 days of the deletion.',
    ],
    '6. Questions': 'See our Privacy Policy for how we handle your data, or use the Complaints page if a request is not handled in time.',
  })
}

// Same address as India's grievance page, which the support pages and the app link to; no grievance officer abroad.
function complaints(p: Policy, t: LegalTerms): Policy {
  return {
    ...p,
    title: 'Complaints',
    description: 'How to raise a complaint with us, and what you can do if it is not resolved.',
    lastUpdated: UPDATED,
    sections: [
      {
        heading: '1. Our Commitment',
        body: 'Jeffi Stores is committed to resolving customer complaints promptly and fairly. If you are dissatisfied with any aspect of our service, product, or policies, please use the process below.',
      },
      {
        heading: '2. How to Make a Complaint',
        body: [
          t.phone
            ? `Step 1: Contact us through the Support page, by email at support@jeffistores.in or by phone on ${t.phone}, with full details of your complaint.`
            : 'Step 1: Contact us through the Support page, or by email at support@jeffistores.in, with full details of your complaint.',
          'Step 2: You will receive an acknowledgement within 48 hours.',
          'Step 3: We aim to resolve every complaint within 15 business days, and will tell you what we decided and why.',
        ],
      },
      {
        heading: '3. Information to Include',
        body: [
          'Your full name and the email address on your account.',
          'Order number or invoice number (if applicable).',
          'Clear description of the complaint.',
          'Supporting documents or photographs (if applicable).',
        ],
      },
      {
        heading: '4. If You Are Not Satisfied',
        body: 'If we cannot resolve your complaint, you may contact the consumer protection authority or an alternative dispute resolution body where you live, or bring a claim before the courts. Your rights as a consumer are not affected by this process.',
      },
    ],
  }
}

/** A store in Europe's legal notice (§ 5 DDG, Art. 5 of Directive 2000/31/EC): who runs it, who acts for it, how to
 *  reach it and where it is registered. The flagship's details are swapped for the store's by applyReplacements; the
 *  rest only as far as the store has it, the phone only for a store in the EU (LegalTerms.phone). */
export function legalNotice(facts: { representative?: string; register?: string; registration?: string; vatId?: string; phone?: string } = {}): Policy {
  const representative = facts.representative?.trim()
  const register = facts.register?.trim()
  const registration = facts.registration?.trim()
  const vatId = facts.vatId?.trim()
  const phone = facts.phone?.trim()
  const entry = [...(register ? [`Register: ${register}`] : []), ...(registration ? [`Registration number: ${registration}`] : [])]
  return {
    slug: LEGAL_NOTICE,
    title: 'Legal Notice',
    description: 'Who runs this shop and how to reach us.',
    lastUpdated: UPDATED,
    sections: [
      { heading: 'Operator', body: 'Jeffi Stores, Sanjay Gandhi Chowk, Station Road, Raipur, CG 490092' },
      ...(representative ? [{ heading: 'Represented by', body: representative }] : []),
      { heading: 'Contact', body: ['Email: support@jeffistores.in', ...(phone ? [`Phone: ${phone}`] : []), 'Support page: jeffistores.in/support'] },
      ...(entry.length ? [{ heading: 'Register', body: entry.length > 1 ? entry : entry[0] }] : []),
      ...(vatId ? [{ heading: 'VAT', body: `VAT identification number: ${vatId}` }] : []),
    ],
  }
}

const ABROAD: Record<string, (p: Policy, t: LegalTerms) => Policy> = {
  'privacy-policy': privacy,
  'terms-and-conditions': terms,
  'return-refund-policy': returns,
  'shipping-policy': shipping,
  'cancellation-policy': cancellation,
  'warranty-policy': warranty,
  faq,
  'account-deletion': accountDeletion,
  'grievance-redressal': complaints,
}

/** The policies of a store outside India: same slugs and order; one without a version abroad passes through. */
export function internationalPolicies(list: readonly Policy[], t: LegalTerms): Policy[] {
  return list.map(p => ABROAD[p.slug]?.(p, t) ?? p)
}

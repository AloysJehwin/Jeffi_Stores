import { internationalMerchantAgreement } from '@/lib/legals/international'
import { MERCHANT_AGREEMENT, merchantAgreementSlug } from '@/lib/legals/merchant-agreement'

export type Section = { heading: string; body: string | string[] }

export type Policy = {
  slug: string
  title: string
  description: string
  lastUpdated: string
  sections: Section[]
  /** Reachable by its URL only: left out of the Legal & Policies list. */
  unlisted?: boolean
}

// Bump this version (and the lastUpdated date on relevant policies) whenever
// the privacy policy or T&C changes in a way that requires re-acceptance.
// Users whose users.policies_accepted_version != POLICY_VERSION will be asked
// to re-accept on next sign-in or first page load.
export const POLICY_VERSION = '2026-06-23'

// Slugs whose acceptance is gated by POLICY_VERSION.
export const CONSENT_POLICIES = ['privacy-policy', 'terms-and-conditions'] as const

const indian: Policy[] = [
  {
    slug: 'merchant-agreement',
    title: 'Merchant Agreement & Acceptable Use',
    description:
      'The terms for selling on Jeffi Commerce — onboarding, your obligations, payments and settlement, and what you may and may not sell.',
    lastUpdated: '5 Sep 2026',
    sections: [
      {
        heading: '1. Who this covers',
        body: [
          'This agreement is between Jeffi Commerce ("the platform", "we", "us") and any business or individual ("you", "the merchant", "the seller") who onboards a store on ecom.jeffistores.in or a *.jeffistores.in subdomain.',
          "It governs the store you run on the platform. Your own storefront's buyer-facing Terms, Privacy Policy, Returns and other policies are generated separately for your customers — this agreement is between you and Jeffi Commerce.",
          'By completing onboarding and accepting the legals at the final step, you accept this agreement and the Privacy Policy.',
        ],
      },
      {
        heading: '2. Eligibility & onboarding',
        body: [
          'You must be at least 18 years old and legally able to run the business you are registering.',
          'You must provide accurate business details: legal business name, business type, PAN, a valid 15-digit GSTIN, and a business address with a serviceable 6-digit pincode.',
          'You must provide a valid GST certificate and any category-specific licences that apply to what you sell (see section 6).',
          "You authorise us to generate your store's customer-facing legal pages, invoices and seal from the details you submit.",
          'We may decline or suspend an onboarding where details are incomplete, appear fraudulent, or where a required licence for a restricted category is missing.',
        ],
      },
      {
        heading: '3. Your store & your responsibilities',
        body: [
          'You are the seller of record. You are responsible for your catalogue, prices, stock accuracy, product descriptions, images, and for fulfilling every order you accept.',
          'You are responsible for the legality of everything you list and sell, and for holding every licence, registration or certificate that your product category requires under Indian law.',
          'You must keep your GSTIN and business details current, raise correct tax invoices, and meet your own GST filing obligations.',
          "You must handle your customers' data lawfully, honour your published returns and shipping policies, and respond to customer grievances.",
        ],
      },
      {
        heading: '4. Payments, settlement & shipping',
        body: [
          "Payments are collected through Razorpay. You may collect on the platform's account (with settlement routed to your linked bank account) or connect your own Razorpay account during onboarding.",
          'Buyer-facing shipping charges collected at checkout are retained by the platform; the actual courier cost incurred through Delhivery is reconciled against your account or prepaid wallet.',
          "Where you use the platform's Delhivery account, courier costs are debited from your prepaid wallet. You must keep the wallet above its minimum balance to keep creating shipments and pickups. If you connect your own Delhivery account, you are billed by Delhivery directly.",
          'Plan subscription fees are charged per your selected plan and billing interval and are non-refundable except where required by law.',
        ],
      },
      {
        heading: '5. Prohibited items',
        body: [
          'You may not list or sell anything illegal to sell in India, counterfeit or infringing goods, stolen goods, weapons and ammunition, explosives, or hazardous materials outside their lawful licensed channels.',
          'No wildlife, endangered species or products derived from them.',
          "No adult/sexual content, no tobacco to minors, and nothing that violates another party's intellectual property.",
          'No products that are recalled, expired, or unsafe.',
        ],
      },
      {
        heading: '6. Restricted categories — licences & certificates required',
        body: [
          'Some categories are ALLOWED to sell on Jeffi Commerce but require you to hold and submit the relevant licence or certificate along with your onboarding documents. Selling in these categories without the valid document is a breach of this agreement.',
          'Medicines / pharmaceuticals: selling medicine and pharmaceutical products IS permitted on the platform. You must hold a valid drug/pharmacy licence (e.g. a Drug Licence under the Drugs and Cosmetics Act, and a registered pharmacist where required) and submit it with your documents. You remain responsible for dispensing rules, prescription requirements, storage and expiry handling.',
          'Food & groceries: if you select "Food & Groceries" (or otherwise sell food, beverages or edible products), you MUST submit a valid FSSAI licence/registration certificate along with your onboarding documents before you go live. Food products may not be sold without a valid FSSAI certificate on file.',
          'Health & beauty / cosmetics, and any other category with statutory licensing (e.g. cosmetics, nutraceuticals): you must hold and submit the applicable registration or certificate for that category.',
          'You confirm that every licence or certificate you submit is genuine, current, and issued to the business you are onboarding. We may verify these and may suspend a store selling in a restricted category without a valid document on file.',
        ],
      },
      {
        heading: '7. Acceptable use of the platform',
        body: [
          'No scraping, automated probing, denial-of-service, or attempts to access data that is not yours.',
          'No reverse-engineering the platform APIs or circumventing plan limits, wallet checks, or settlement routing.',
          'No using the platform to defraud buyers, launder money, or evade tax.',
          "No content that is illegal, defamatory, infringing, or harmful to other merchants or to the platform's infrastructure.",
        ],
      },
      {
        heading: '8. Suspension & termination',
        body: [
          'We may suspend or terminate a store that breaches this agreement, sells prohibited items, sells a restricted item without the required licence, abuses payments or the wallet, or harms buyers or the platform.',
          'You may close your store at any time. Outstanding settlement, wallet balances, and tax records are handled per the applicable retention and settlement rules.',
          'On deprovisioning, store data is retained for a limited recovery window and then removed, subject to legal retention requirements.',
        ],
      },
      {
        heading: '9. Liability',
        body: [
          'The platform provides the software, payments routing, and logistics integration. You remain the seller of record and are liable for your products and your compliance.',
          'We run at normal SaaS uptime and may schedule maintenance. We are not liable for indirect or consequential losses, or for courier or payment-partner delays outside our control.',
          'You indemnify Jeffi Commerce against claims arising from your products, your listings, or your failure to hold a required licence for a restricted category.',
        ],
      },
      {
        heading: '10. Changes & governing law',
        body: [
          'We may update this agreement. Material changes will require you to re-accept the next time you sign in to the control plane.',
          'This agreement is governed by Indian law. Disputes are subject to the courts in Raipur, Chhattisgarh.',
        ],
      },
      {
        heading: '11. Contact',
        body: 'Merchant and onboarding queries: support@jeffistores.in. Grievance officer details are in the Grievance Redressal policy.',
      },
    ],
  },
  {
    slug: 'privacy-policy',
    title: 'Privacy Policy',
    description: 'What we collect, why we collect it, how long we keep it, and your rights over your data.',
    lastUpdated: '14 Dec 2026',
    sections: [
      {
        heading: '1. The short version',
        body: [
          'We collect what we need to run your account, fulfil your orders, file GST, and keep our platform secure — nothing more.',
          'We do not sell your data. Ever.',
          'Third parties only see what they need to do their job (Razorpay sees payment context; Delhivery sees the shipping label; AWS hosts the data; Google sign-in sees your email if you choose it).',
          'You can ask us to export, correct, or delete your data anytime by writing to support@jeffistores.in.',
        ],
      },
      {
        heading: '2. Who we are',
        body: 'Jeffi Stores is operated from Raipur, Chhattisgarh, India. When this policy says "we", "us", or "Jeffi Stores", we mean the entity running jeffistores.in (and the business.jeffistores.in / admin.jeffistores.in subdomains). The data controller is Jeffi Stores; the GSTIN, registered address and grievance officer details are listed in the Grievance Redressal page.',
      },
      {
        heading: '3. Information you give us directly',
        body: [
          'Account: name, email, phone (mobile OTP is the primary auth), avatar (optional), and password if you set one.',
          'For business accounts: company name, GSTIN, business address, industry, and the contact person.',
          'Orders: shipping and billing addresses (with PIN code), GSTIN if you want a tax invoice, and any notes you add to the order.',
          'Support: anything you type in the chatbox, send by email, or share on a phone call (which we do not record by default).',
          'Reviews: the rating, photos, and text you submit alongside a review form.',
        ],
      },
      {
        heading: '4. Information we collect automatically',
        body: [
          'Cart and browsing: products you view, items in your cart, search queries, and category filters — used to keep your session, recover an abandoned cart, and personalise recommendations.',
          'Device and connection: IP address, user-agent, approximate location (city-level), referrer, and the time of each visit — used for security and fraud detection.',
          'Cookies and similar: a session cookie for sign-in, a session id cookie for guest carts, and a theme preference. On the store, Google Analytics and Google AdSense set their own cookies only when you allow them in Cookie settings. Pages outside the store (invoice, quotation and purchase-order links, the business portal, forms) use Google Analytics for basic measurement only and set no advertising cookies.',
          'Advertising: stores on our platform may show ads served by Google AdSense. With your consent to marketing cookies, Google and its partners use cookies to show ads based on your visits to this and other websites; without it, ads are not personalised. You can turn off personalised ads at https://adssettings.google.com and read how Google uses this data at https://policies.google.com/technologies/partner-sites.',
          'Analytics: aggregated page views, conversion events, and click events via Google Analytics 4 / Google Tag Manager. We do not use Analytics for cross-site advertising.',
          'AI assistant: the prompt you type, the products our model retrieves to answer it, and a thumbs-up / thumbs-down rating if you give one. We do not link these prompts to your name in our analytics dashboards.',
        ],
      },
      {
        heading: '5. Why we use it',
        body: [
          'To run your account: sign you in, persist your cart, send transactional emails (OTP, order, invoice, RFQ updates).',
          'To fulfil orders: print invoices and packing slips, generate Delhivery shipping labels, and track delivery status.',
          'To comply with Indian tax law: store invoice copies and GST data per the GST rules (typically 8 financial years).',
          'To prevent fraud and abuse: rate-limit suspicious sign-in attempts, flag risky payment patterns, log admin activity.',
          'To improve the product: aggregate, anonymised analytics. We never act on individual records here.',
          'To communicate, when you ask: order confirmations and shipping updates are mandatory. Marketing emails are opt-in (and there is an unsubscribe link in every email we send).',
          'To deliver business-customer features: discount tiers, RFQ negotiations, and credit-limit decisions for approved business accounts.',
        ],
      },
      {
        heading: '6. How long we keep it',
        body: [
          'Account profile: while your account is active, plus 30 days after you close it (a window for account-recovery requests).',
          'Order history and invoices: 8 financial years from the order date — required by GST law.',
          'Payment metadata (Razorpay reference IDs, last 4 of card): 18 months for chargeback handling.',
          'Failed sign-in logs: 90 days, then aggregated and deleted.',
          'Anonymised analytics: indefinitely. These do not identify you.',
          'Backups: rolling 7-day window. Backups age out automatically.',
        ],
      },
      {
        heading: '7. Who we share it with',
        body: [
          'Razorpay (payments): order amount, your name, email, phone, and the order id. Razorpay is PCI-DSS Level 1 — they store your card data, not us.',
          'Delhivery (shipping): the recipient name, full shipping address, phone, and weight/dimensions of the package.',
          'Microsoft Azure (hosting): our application servers and main database run in Azure\'s Central India region. Microsoft is bound by its Data Protection Addendum.',
          'Amazon Web Services (files, email and store traffic): uploaded files such as product images, invoices and documents sit in AWS S3, emails are sent through AWS SES (the recipient address and the email body), and some store traffic passes through AWS servers, all in their us-east-1 region. AWS is bound by its Data Processing Addendum.',
          'Google (sign-in, Maps autocomplete, Analytics, AdSense): your email and Google id when you choose Google sign-in; address autocomplete queries when you type in an address field; and, for ads, the pages you view and the cookie or device identifiers Google uses to serve and measure them.',
          'Meta (WhatsApp, Facebook, Instagram): when you message us on WhatsApp or interact with our Facebook or Instagram pages, Meta passes us your name, phone number or account id and the message. We use it only to reply to you and handle your order.',
          'AI providers (Anthropic and Azure OpenAI, through our own AI gateway): the prompt you type, or the message text our team asks the assistant to work from, such as a WhatsApp chat turned into a quote. We do not send your account email or phone to the model, and these providers do not train their models on it.',
          'Tax authorities: invoice and GSTIN data when filing GSTR-1 / GSTR-3B / e-invoicing.',
          'Law enforcement: only when compelled by valid Indian legal process. We will tell you if we are required to share and the law lets us.',
        ],
      },
      {
        heading: '8. Where it is stored',
        body: 'Our main database and application servers are in India, in Microsoft Azure\'s Central India region. Uploaded files and outgoing email are held in AWS US-East-1 (Northern Virginia). We monitor the DPDP Act rules and will move these to India too if and when required. Any cross-border transfer relies on the providers\' Data Processing Addenda and the Indian data protection rules.',
      },
      {
        heading: '9. Your rights',
        body: [
          'Access — request a copy of your data.',
          'Correction — fix anything wrong in your profile or address book directly, or write to us for changes outside the UI.',
          'Deletion — close your account and ask us to delete data older than the legal retention windows above.',
          'Withdraw marketing consent — every marketing email has an unsubscribe link, and your account preferences page lets you opt out.',
          'Portability — get a JSON export of your orders and addresses.',
          'Complain — you can write to our grievance officer (see Grievance Redressal) or, in India, escalate to the relevant data protection regulator.',
        ],
      },
      {
        heading: '10. Cookies',
        body: 'We use first-party functional cookies (session, cart, theme), Google Analytics cookies, and Google AdSense advertising cookies. On the store, analytics and advertising cookies are set only if you allow them; change your choice anytime from Cookie settings at the foot of the store’s pages. Pages outside the store use analytics cookies for basic measurement and no advertising cookies. You can also clear cookies in your browser; some features (sign-in, cart) will need to be re-set.',
      },
      {
        heading: '11. Google account data (connected Google services)',
        body: [
          'A store can connect its own Google account to features of the admin panel. Each feature asks for its permission the first time it is used, the sign-in token is stored encrypted for that store only, and nothing is read or written in your Google account until someone in your store asks for it.',
          'Google Drive, only the files this app creates (https://www.googleapis.com/auth/drive.file): "Export to Google Sheets" creates a spreadsheet of a list such as products or orders and "Refresh sheet" rewrites that same spreadsheet; the product import can create a copy of our import template. This permission cannot see any other file in your Drive.',
          'Google Drive (https://www.googleapis.com/auth/drive): the Drive page lists and searches your My Drive and shared drives, previews a file you open, imports the files and folders you select into your store\'s Drive, uploads files you choose to a Google Drive folder you choose, and, for a folder you link, copies new and changed files both ways when you press "Sync now". It never deletes anything in either place and does not mirror your Drive in the background.',
          'Google Docs (https://www.googleapis.com/auth/documents): "Edit in Google Docs" creates a document holding the text of one field (a product description, page text or quotation notes), "Pull from Google Docs" reads that document back into the field, and "Import a Google Doc" reads the one document whose link you paste.',
          'Google Sheets, read only (https://www.googleapis.com/auth/spreadsheets.readonly): reads the rows of the product sheet you select, to create or update products. We do not change that spreadsheet.',
          'Google Ads (https://www.googleapis.com/auth/adwords): shows your campaigns, ads, keywords and reports, and creates, edits, pauses or enables them when you save.',
          'Data Manager (https://www.googleapis.com/auth/datamanager): when you turn it on, sends purchases that came from your ad clicks (order id, value, click id) and customer lists as hashed email and phone of customers who allowed advertising to your Google Ads account.',
          'Merchant Center (https://www.googleapis.com/auth/content): sends your products to Merchant Center and reads their approval status.',
          'Business Profile (https://www.googleapis.com/auth/business.manage): lists your business locations so you can pick one, publishes the posts you write to that listing, and shows its customer reviews and posts the replies you write.',
          'YouTube (https://www.googleapis.com/auth/youtube.upload, youtube.readonly and youtube.force-ssl): uploads the videos you choose to your channel, shows the channel name and the statistics of the videos you posted through the app, and shows the comments on those videos and posts the replies you write.',
          'Team hub, for each staff member who links their own Google account (the token is kept for that member only): Google Calendar events (https://www.googleapis.com/auth/calendar.events) puts the meetings they schedule on their own calendar with a Google Meet link, updates or cancels them, and shows their upcoming events beside the hub\'s meetings; Gmail send (https://www.googleapis.com/auth/gmail.send) sends the emails they write in Team hub, such as a meeting\'s details, from their Gmail to the addresses they type. We never read, list or delete their mail.',
          'What we keep: the files you import, the identifiers and links of the Google files, documents and sheets you connected, and the sign-in token. We do not send files or documents from your Google account to AI models, and we do not write their contents to our logs. Text you bring from a document into a product, page or quotation field becomes your store\'s content, like text you typed there.',
          'Limited Use: Jeffi Stores’ use and transfer of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements. We do not use this data for our own advertising, do not sell it, do not use it to train AI models, and do not transfer it to others except as needed to provide these features, for security, or to comply with law.',
          'Disconnecting: use "Google Workspace" on the Drive page, the Google card in Team hub → Meetings, the Disconnect button of the other connected feature, or remove access in your Google account. We then delete the stored token. Files you imported and files we created in your Google account stay where they are until you delete them.',
        ],
      },
      {
        heading: '12. Children',
        body: 'The platform is intended for users aged 18 and above. We do not knowingly collect data from minors. If you believe a child has created an account, write to support@jeffistores.in and we will close it.',
      },
      {
        heading: '13. Updates to this policy',
        body: 'When we change this policy, we update the version and date at the top, and ask you to re-accept the next time you sign in or open the site. Material changes (new third-party data sharing, new categories of data we collect) will additionally be emailed to you.',
      },
      {
        heading: '14. Contact',
        body: 'Privacy questions: support@jeffistores.in. Grievance officer: see the Grievance Redressal policy. Postal: Jeffi Stores, Raipur, Chhattisgarh.',
      },
    ],
  },
  {
    slug: 'terms-and-conditions',
    title: 'Terms & Conditions',
    description:
      'The rules of using Jeffi Stores — accounts, orders, payments, returns, and what we expect from each other.',
    lastUpdated: '26 Dec 2026',
    sections: [
      {
        heading: '1. Accepting these terms',
        body: 'By creating an account, placing an order, or otherwise using jeffistores.in (and our subdomains), you accept these terms and our Privacy Policy. If you do not agree, please do not use our shop.',
      },
      {
        heading: '2. Eligibility',
        body: [
          'You must be at least 18 years old.',
          'For business accounts you must be authorised to bind the business and provide a valid GSTIN.',
          'You must provide accurate name, address, phone, and email — fraudulent details may cause your order to be cancelled and your account suspended.',
        ],
      },
      {
        heading: '3. Your account',
        body: [
          'You are responsible for keeping your sign-in details safe. You normally sign in with a one-time code we send you; if you set a password, do not share it.',
          'Tell us immediately at support@jeffistores.in if you suspect unauthorised access.',
          'We may suspend or close accounts that violate these terms, attempt to abuse coupons or quote requests, or use the site to harm other users or our systems.',
        ],
      },
      {
        heading: '4. Catalog, prices, and stock',
        body: [
          'All prices are in Indian Rupees and inclusive of GST unless stated otherwise.',
          'We try hard to keep stock and prices accurate, but the canonical record is the order confirmation. Where a price is shown that is obviously a system error (e.g. a 99% mismatch from MRP), we may decline the order and refund.',
          'Product images are illustrative. Industrial parts may vary slightly in finish or branding from photo to photo; the SKU and HSN code are the source of truth.',
        ],
      },
      {
        heading: '5. Orders, payments, and invoicing',
        body: [
          'An order placed online is an offer to buy. We accept the order when we dispatch it (or, for business credit orders, when we issue the invoice).',
          'We accept Razorpay (cards/UPI/netbanking), UPI QR, bank transfer, and approved-business credit terms.',
          'Tax invoices are emailed and available in your account. Provide a valid GSTIN at checkout if you want input tax credit on the invoice.',
          'For quotes to business customers: a quoted price is valid for the period stated on the quotation; after that we may revise it based on stock and input cost.',
        ],
      },
      {
        heading: '5a. Bank Offers & Cashback',
        body: [
          "We display bank-specific offers (cashback, instant discounts, no-cost EMI) on product pages as a convenience to you. These offers are sourced from Razorpay's partner banks and are subject to each bank's terms and conditions.",
          'Jeffi Stores does not guarantee the availability, accuracy, or continued validity of any bank offer shown. Offer eligibility (minimum purchase, card type, issuing bank) is determined solely by the respective bank.',
          'Cashback and instant discounts are applied by your bank at the time of transaction settlement — they do not reduce the amount you pay at checkout. Jeffi Stores is not a party to the cashback arrangement between you and your bank.',
          'No-cost EMI is facilitated by the card-issuing bank. The interest component is subvented by the bank; Jeffi Stores does not subsidise or guarantee this.',
          'For any dispute or non-credit of a bank offer, contact your card-issuing bank directly using the number on the back of your card.',
        ],
      },
      {
        heading: '5b. Subscriptions & auto-debit',
        body: [
          'Some products can be bought as a subscription (weekly, monthly, every 3 months or yearly). Subscribing sets up a recurring payment mandate (UPI Autopay, card or e-mandate) through Razorpay, and you authorise us to charge the per-cycle amount shown at sign-up automatically each cycle until you cancel.',
          'The first cycle is charged when you authorise the mandate. Each later cycle is charged automatically and a new order (and tax invoice) is created for it. Subscriptions are limited to ₹15,000 per cycle and are available in India only.',
          'You can pause, resume or cancel any time from My subscriptions in your account. A cancellation takes effect at the end of the current paid cycle; you will not be charged again, and digital access continues until that cycle ends.',
          'Some subscriptions have a fixed number of charges, after which they end automatically, or a minimum commitment shown before you subscribe; a subscription with a minimum commitment cannot be paused or cancelled until that many charges have been made.',
          'If a charge fails after the retries made by your bank or payment provider, the subscription is halted and no further orders are created until the mandate is restored.',
          'Your bank or UPI app shows the merchant on the mandate as the payment collector: "Jeffi" where the store collects payments through the Jeffi Commerce platform, otherwise the store\'s own name.',
        ],
      },
      {
        heading: '6. Cancellation, returns, refunds',
        body: 'See the dedicated Cancellation Policy and Return & Refund Policy. In short: cancellable until dispatch; returnable for manufacturing defects or wrong-item shipped within 7 days of delivery; refunds settle to the original payment method within 7 working days of pickup confirmation.',
      },
      {
        heading: '7. Use of our shop',
        body: [
          'No scraping, automated probing, or denial-of-service activity.',
          'No reverse engineering of the software behind the shop, and no attempts to reach data that is not yours.',
          'No reselling Jeffi-Stores-only-priced products (business discount catalog) on other marketplaces — abuse will result in account termination.',
          'Reviews and submissions must be your own work and not contain illegal, defamatory, or infringing content.',
        ],
      },
      {
        heading: '8. Intellectual property',
        body: 'Site content, layout, brand marks, and Jeffi-Stores-authored product descriptions belong to Jeffi Stores. Manufacturer brand marks belong to their respective owners. Nothing here grants you a licence to use these marks beyond browsing and ordering.',
      },
      {
        heading: '9. Liability',
        body: [
          'We do not guarantee that the shop is always available: there can be faults, and we may take it offline for maintenance.',
          'Our liability for any single order is capped at the order value. We are not liable for indirect or consequential losses.',
          'Manufacturer warranty applies as marked on the product detail page. We facilitate warranty claims but the manufacturer remains the warranty principal.',
        ],
      },
      {
        heading: '10. Changes',
        body: 'We update these terms from time to time. When we make material changes (anything that affects your rights, pricing, or how we use your data), we ask you to re-accept the next time you sign in. Continued use after that is acceptance.',
      },
      {
        heading: '11. Governing law',
        body: 'Indian law. Disputes go to the courts in Raipur, Chhattisgarh.',
      },
      {
        heading: '12. Contact',
        body: 'For account, order, or terms-related queries write to support@jeffistores.in. Grievance officer details are in the Grievance Redressal policy.',
      },
    ],
  },
  {
    slug: 'return-refund-policy',
    title: 'Return & Refund Policy',
    description: 'Our policy on returns, refunds, and defective product claims.',
    lastUpdated: '7 Oct 2026',
    sections: [
      {
        heading: '1. Returns — Defective Products Only',
        body: [
          'We accept returns only for products that are defective, damaged in transit, or not as described.',
          'The defect must be reported within 7 days of delivery.',
          'Provide photographs or video clearly showing the defect along with your order number.',
          'The product must be in its original, unused condition and packaging.',
        ],
      },
      {
        heading: '2. Monthly Return & Replacement Limit',
        body: [
          'Each customer is allowed a maximum of 1 return or replacement request per calendar month.',
          'This limit applies across all orders — regardless of the reason or the type of request (refund or replacement).',
          'The limit resets on the 1st of each month.',
          'Requests that are rejected by our team do not count toward this limit.',
          'This policy exists because every return pickup incurs a logistics cost that we bear on your behalf, and we want to keep prices fair for all customers.',
        ],
      },
      {
        heading: '3. No Exchange Policy',
        body: 'We do not offer product exchanges. Please review product specifications carefully before ordering. Defective items will be refunded or replaced subject to the monthly limit above.',
      },
      {
        heading: '4. Non-Returnable Items',
        body: [
          'Products that have been used, installed, or altered in any way.',
          'Products returned without original packaging.',
          'Custom or special-order items.',
          'Products reported after the 7-day return window.',
          'Consumable items (e.g. cutting discs, abrasives) once opened.',
        ],
      },
      {
        heading: '5. Return Process',
        body: [
          'Step 1: Contact us via email or phone with your order number and defect details.',
          'Step 2: Submit photographic or video evidence of the defect.',
          'Step 3: Await approval — we will respond within 2 business days.',
          'Step 4: Return the product via the method we specify.',
          'Step 5: Refund issued within 7–10 business days of receiving the returned item.',
        ],
      },
      {
        heading: '6. Refunds',
        body: [
          'Refunds are credited to the original payment method only.',
          'Processing takes 7–10 business days after we receive and inspect the return.',
          'Shipping charges are non-refundable unless the defect was caused by our error.',
        ],
      },
      {
        heading: '7. Subscriptions & auto-debit',
        body: [
          'Subscriptions renew automatically each cycle through your payment mandate until you cancel. You can cancel any time from My subscriptions; cancellation takes effect at the end of the current cycle, and cycles already charged are not refunded by cancelling.',
          'Where a subscription has a minimum commitment (shown before you subscribe), it cannot be cancelled or paused until that many charges have been made.',
          'A charged cycle of a digital subscription is non-refundable once access has been granted for that cycle.',
          'Each delivered cycle of a physical subscription is a separate order and follows this Return & Refund Policy like any other order.',
          'Your bank or UPI app shows the merchant on the mandate as the payment collector: "Jeffi" where the store collects payments through the Jeffi Commerce platform, otherwise the store\'s own name.',
        ],
      },
    ],
  },
  {
    slug: 'shipping-policy',
    title: 'Shipping Policy',
    description: 'Delivery timelines, charges, and shipping terms for Jeffi Stores orders.',
    lastUpdated: '1 May 2025',
    sections: [
      {
        heading: '1. Delivery Areas',
        body: 'We ship across India. Delivery to remote or restricted PIN codes may take additional time or may not be available — you will be notified before order confirmation.',
      },
      {
        heading: '2. Delivery Timelines',
        body: [
          'Standard Delivery: 5–7 business days.',
          'Express Delivery: 2–3 business days (available for select PIN codes).',
          'Heavy or bulk orders may require additional 2–3 business days.',
          'Timelines are estimates and may vary during peak seasons or due to logistics delays.',
        ],
      },
      {
        heading: '3. Shipping Charges',
        body: 'Shipping charges are calculated at checkout based on order weight, dimensions, and delivery location. Orders above a threshold amount may qualify for free shipping — check the website for current offers.',
      },
      {
        heading: '4. Order Processing',
        body: 'Orders are processed within 1–2 business days of payment confirmation. Orders placed on weekends or public holidays are processed the next business day.',
      },
      {
        heading: '5. Tracking',
        body: 'A tracking link will be shared via email or SMS once your order is dispatched. You can also track your order from the My Orders section of your account.',
      },
      {
        heading: '6. Damaged in Transit',
        body: 'If your order arrives visibly damaged, please refuse the delivery or report it within 24 hours with photographic evidence. We will arrange a replacement or refund after verification.',
      },
      {
        heading: '7. Delays',
        body: 'Jeffi Stores is not responsible for delays caused by courier partners, natural disasters, strikes, or other events beyond our control. We will keep you informed and work to resolve delays as quickly as possible.',
      },
    ],
  },
  {
    slug: 'cancellation-policy',
    title: 'Cancellation Policy',
    description: 'When and how you can cancel an order placed on Jeffi Stores.',
    lastUpdated: '1 May 2025',
    sections: [
      {
        heading: '1. Cancellation Before Dispatch',
        body: 'You may cancel your order at any time before it is dispatched. Log in to your account, go to My Orders, and use the Cancel Order option. A full refund will be issued within 7–10 business days.',
      },
      {
        heading: '2. Cancellation After Dispatch',
        body: 'Once an order has been dispatched, it cannot be cancelled. You may refuse delivery, in which case the order will be treated as a return. Refunds for refused deliveries are processed after we receive the item back — shipping costs may be deducted.',
      },
      {
        heading: '3. Cancellation by Jeffi Stores',
        body: [
          'We reserve the right to cancel orders in the following circumstances:',
          'Product is out of stock or discontinued after order placement.',
          'Pricing errors or technical issues at the time of ordering.',
          'Payment failure or suspected fraudulent transaction.',
          'Unable to deliver to the provided address.',
        ],
      },
      {
        heading: '4. Custom & Special Orders',
        body: 'Custom or special-order items cannot be cancelled once production or procurement has begun. This will be communicated to you at the time of placing such orders.',
      },
      {
        heading: '5. Refund on Cancellation',
        body: 'Approved cancellation refunds are credited to the original payment method within 7–10 business days. UPI and wallet payments may reflect sooner.',
      },
    ],
  },
  {
    slug: 'warranty-policy',
    title: 'Warranty Policy',
    description: 'Manufacturer warranty terms and how to raise a warranty claim at Jeffi Stores.',
    lastUpdated: '1 May 2025',
    sections: [
      {
        heading: '1. Manufacturer Warranty',
        body: "Most products sold by Jeffi Stores carry the original manufacturer's warranty. The warranty period and terms vary by brand and product category. Warranty details are mentioned on the product packaging or datasheet.",
      },
      {
        heading: '2. What Is Covered',
        body: [
          'Manufacturing defects in materials or workmanship.',
          'Failure under normal use conditions within the warranty period.',
          'Products with valid proof of purchase from Jeffi Stores.',
        ],
      },
      {
        heading: '3. What Is Not Covered',
        body: [
          'Damage caused by misuse, improper installation, or neglect.',
          'Normal wear and tear.',
          'Damage from power surges, accidents, or unauthorised modifications.',
          'Consumable parts (belts, brushes, blades) unless defective on arrival.',
          'Products with removed or tampered serial numbers.',
        ],
      },
      {
        heading: '4. How to Raise a Warranty Claim',
        body: [
          'Step 1: Contact us at jeffistoress@gmail.com with your order number, product details, and description of the defect.',
          'Step 2: We will coordinate with the manufacturer on your behalf.',
          "Step 3: Depending on the manufacturer's process, the product may be repaired, replaced, or refunded.",
          'Step 4: Turnaround time varies by manufacturer — typically 15–30 business days.',
        ],
      },
      {
        heading: '5. Out-of-Warranty Repairs',
        body: 'For products outside the warranty period, we can help connect you with authorised service centres. Repair costs will be borne by the customer.',
      },
    ],
  },
  {
    slug: 'faq',
    title: 'Frequently Asked Questions',
    description: 'Answers to common questions about orders, payments, delivery, and more.',
    lastUpdated: '1 May 2025',
    sections: [
      {
        heading: 'Orders',
        body: [
          'How do I place an order? — Browse our products, add items to your cart, and proceed to checkout. You can pay online or use other available payment methods.',
          'Can I modify my order after placing it? — Orders can be modified before dispatch by contacting us immediately via phone or email.',
          'How do I track my order? — Log in to your account and visit My Orders for real-time tracking updates.',
          'Do you accept bulk or wholesale orders? — Yes. Contact us directly for bulk pricing and wholesale terms.',
        ],
      },
      {
        heading: 'Payments',
        body: [
          'What payment methods do you accept? — We accept UPI, credit/debit cards, net banking, and bank transfers for wholesale orders.',
          'Is it safe to pay online? — Yes. All payments are processed via secure, PCI-compliant payment gateways. We do not store card information.',
          'Will I receive a GST invoice? — Yes. A GST invoice is generated for every order and available in your account under My Orders.',
        ],
      },
      {
        heading: 'Delivery',
        body: [
          'How long does delivery take? — Standard delivery takes 5–7 business days. Express delivery (2–3 days) is available for select locations.',
          'Do you deliver across India? — Yes, we ship pan-India. Remote areas may have longer delivery times.',
          'What if I am not available to receive the order? — Our courier partner will attempt delivery twice. After that, the package is held at the local facility for 3 days before being returned.',
        ],
      },
      {
        heading: 'Returns & Refunds',
        body: [
          'Can I return a product I no longer need? — We only accept returns for defective or damaged products. Change-of-mind returns are not accepted.',
          'How long does a refund take? — Refunds are processed within 7–10 business days of receiving the returned item.',
          'What if my product arrives damaged? — Report it within 24 hours with photos. We will arrange a replacement or refund after verification.',
        ],
      },
      {
        heading: 'Account & Support',
        body: [
          'Do I need an account to order? — You can browse without an account, but an account is required to place orders and track them.',
          'How do I reset my password? — Click "Forgot Password" on the login page and follow the instructions sent to your email.',
          'How can I contact support? — Via the Support page on our website, or email at jeffistoress@gmail.com.',
        ],
      },
    ],
  },
  {
    slug: 'account-deletion',
    unlisted: true,
    title: 'Delete Your Account',
    description: 'How to delete your Jeffi Stores account (website and Android app) and what happens to your data.',
    lastUpdated: '24 Oct 2026',
    sections: [
      {
        heading: '1. Who this applies to',
        body: 'This page is for customers of Jeffi Stores who have an account on jeffistores.in or in the Jeffi Stores app for Android (com.jeffistores.app). It is one account for both, so deleting it removes your access to the website and the app.',
      },
      {
        heading: '2. How to delete your account',
        body: [
          'In the app: open Account, tap "Delete account" under Sign Out, type DELETE and confirm.',
          'On the website: sign in at jeffistores.in, come back to this page, choose "Delete my account" at the bottom, type DELETE and confirm.',
          'Deletion happens straight away and signs you out on every device. It cannot be undone.',
          'If you cannot sign in, email support@jeffistores.in from the email address on your account with the subject "Delete my account". We confirm within 2 business days and complete it within 30 days.',
          'An account cannot be deleted while an order, return or refund is still in progress, or while a subscription is active. The delete screen tells you which; cancel the subscription and wait for the rest to finish.',
        ],
      },
      {
        heading: '3. What we delete',
        body: [
          'Your profile: name, email, phone number, avatar and sign-in details, including Google sign-in.',
          'Your saved addresses, wishlist, cart, product reviews and their photos, reward points and referral codes.',
          'Your search history, support chats and sign-in sessions.',
          'Your marketing preferences and notification tokens. You will receive no further emails, SMS or WhatsApp messages from us.',
          'App analytics linked to your account are deleted or anonymised.',
        ],
      },
      {
        heading: '4. What we keep, and for how long',
        body: [
          'Order history and tax invoices, including the name and billing or shipping address printed on them: 8 financial years from the order date, as required by the GST rules. Your email and phone number are removed from these orders, and they are no longer linked to an active account.',
          'Payment references (Razorpay ids, last 4 digits of a card): 18 months, for chargebacks and refunds.',
          'Backups: removed automatically within 7 days of the deletion.',
        ],
      },
      {
        heading: '5. Deleting part of your data',
        body: 'You can remove saved addresses, wishlist items and marketing consent yourself in Account settings, or email support@jeffistores.in to ask us to delete specific data without closing your account.',
      },
      {
        heading: '6. Questions',
        body: 'See our Privacy Policy for how we handle your data, or contact our Grievance Officer (Grievance Redressal page) if a request is not handled in time.',
      },
    ],
  },
  {
    slug: 'grievance-redressal',
    title: 'Grievance Redressal',
    description:
      'How to raise a complaint and our escalation process — as required under the IT Act and Consumer Protection Act.',
    lastUpdated: '1 May 2025',
    sections: [
      {
        heading: '1. Our Commitment',
        body: 'Jeffi Stores is committed to resolving customer grievances promptly and fairly. If you are dissatisfied with any aspect of our service, product, or policies, please use the escalation process below.',
      },
      {
        heading: '2. Grievance Officer',
        body: [
          'Name: Jeffi Stores Management',
          'Email: jeffistoress@gmail.com',
          'Address: Sanjay Gandhi Chowk, Station Road, Raipur, CG 490092',
          'Working Hours: Monday – Friday, 9:00 AM – 7:00 PM IST',
        ],
      },
      {
        heading: '3. How to Raise a Grievance',
        body: [
          'Step 1: Contact our support team via the Support page, email, or phone with full details of your complaint.',
          'Step 2: You will receive an acknowledgement within 48 hours.',
          'Step 3: We aim to resolve all grievances within 15 business days.',
          'Step 4: If unresolved, escalate directly to the Grievance Officer at the contact above.',
        ],
      },
      {
        heading: '4. Information to Include',
        body: [
          'Your full name and registered email or phone number.',
          'Order number or invoice number (if applicable).',
          'Clear description of the grievance.',
          'Supporting documents or photographs (if applicable).',
        ],
      },
      {
        heading: '5. Consumer Forum',
        body: "If your grievance is not resolved to your satisfaction, you may approach the National Consumer Disputes Redressal Commission (NCDRC) or the appropriate State Consumer Forum. You may also raise a complaint on the Government of India's consumer portal at consumerhelpline.gov.in.",
      },
      {
        heading: '6. Legal Compliance',
        body: 'This grievance mechanism is established in accordance with the Information Technology Act, 2000 and the Consumer Protection (E-Commerce) Rules, 2020.',
      },
    ],
  },
]

// A store outside India accepts its own version of the seller agreement (merchantAgreementSlug): unlisted, and hidden
// from tenants' shoppers like India's.
export const policies: Policy[] = [...indian, internationalMerchantAgreement(indian.find(p => p.slug === MERCHANT_AGREEMENT)!)]

export function getPolicyBySlug(slug: string): Policy | undefined {
  return policies.find(p => p.slug === slug)
}

/** The seller agreement a store in `country` accepts: India's when the country is missing or unknown. */
export function getMerchantAgreement(country?: string | null): Policy {
  return getPolicyBySlug(merchantAgreementSlug(country))!
}

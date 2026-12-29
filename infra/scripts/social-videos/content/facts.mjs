// Every claim a video may make, with where it comes from. Sources are repo paths:
// `file#a.b.c` is a key in a JSON file (the checker resolves it), `file~text` is text the file contains.
// A video lists the facts it relies on; check-content.mjs rejects unknown ids and numbers no fact states.

export const E = 'infra/shared/i18n/messages/en/controller.ecom.json'
const APPS = 'controller-service/src/app/(ecom)/ecom/apps.ts'
const LOCALES = 'infra/shared/i18n/src/config.ts'
const app = (k, ...f) => f.map(x => `${E}#apps.items.${k}.${x}`)

export const FACTS = {
  // Platform
  'plat.hero': { claim: 'Sell anything. We run the store.', src: [`${E}#site.home.heroLine1`, `${E}#site.home.heroLine2`] },
  'plat.store': { claim: 'A complete online store on your own subdomain: storefront, admin, payments, delivery and GST, managed for you.', src: [`${E}#site.home.heroBody`] },
  'plat.servers': { claim: 'Payments, delivery and GST invoices built in, on your own web address and in 9 languages. We run the servers, you run the business.', src: [`${E}#meta.homeDescription`] },
  'plat.chips': { claim: 'Your own subdomain. Razorpay and Delhivery built in. GST-ready invoices.', src: [`${E}#site.home.v2.heroChip1`, `${E}#site.home.v2.heroChip2`, `${E}#site.home.v2.heroChip3`] },
  'plat.live': { claim: 'A new store goes live 1–2 business days after review.', src: [`${E}#site.planFacts.paidPlans`, `${E}#site.how.step3Copy`] },
  'plat.steps': { claim: 'Live in 3 steps: sign up (account, business details, plan); we review and set up your subdomain, storefront and admin with payments, delivery and GST configured; start selling.', src: [`${E}#site.how.title`, `${E}#site.how.step1Copy`, `${E}#site.how.step2Copy`, `${E}#site.how.step3Copy`] },
  'plat.grow': { claim: 'Grow with the apps: add campaigns, B2B pricing, Showcase sites and messaging whenever you are ready.', src: [`${E}#site.home.v2.howStep4Title`, `${E}#site.home.v2.howStep4Copy`] },
  'plat.apps': { claim: '58 store apps in 10 areas, in one admin behind one login.', src: [`${APPS}~export const APP_GROUPS`, `${E}#apps.grid.countLabel`, `${E}#apps.index.statAreas`] },
  'plat.oneRecord': { claim: 'One login, one catalogue and one set of records across every app.', src: [`${E}#apps.detail.ctaBody`] },
  'plat.devices': { claim: 'Works on your own subdomain, on desktop and mobile.', src: [`${E}#apps.detail.ownSubdomain`] },
  'plat.switchOn': { claim: 'Store apps, Showcase sites, messaging, documents, domains and your own server. Switch on only what you need.', src: [`${E}#site.home.v2.servicesBody`] },
  'plat.oneSub': { claim: 'One subscription for the plan and your store\'s own server, with its database.', src: [`${E}#pricing.faq.includesA`, `${E}#pricing.includes.server`] },
  'plat.cancel': { claim: 'Monthly or yearly, cancel anytime.', src: [`${E}#pricing.includes.cancel`] },
  'plat.yearly': { claim: 'Yearly is charged at 10 times the monthly price: 12 months for the price of 10.', src: [`${E}#pricing.twelveForTen`, `${E}#pricing.faq.yearlyA`] },
  'plat.fullStorefront': { claim: 'Every plan, Basic included, ships with the complete storefront: catalogue, cart, checkout, wishlist, compare and cash on delivery.', src: [`${E}#pricing.faq.limitedA`] },
  'plat.plans': { claim: 'Plans from Basic to Enterprise, so you can start small and move up as you grow.', src: [`${E}#site.faq.pricingA`] },
  'plat.upgrade': { claim: 'Upgrade anytime with a prorated credit; a downgrade takes effect at the next renewal.', src: [`${E}#pricing.faq.upgradeA`] },
  'plat.support': { claim: 'Support from the initial setup of your store to whenever you have a question.', src: [`${E}#site.faq.supportA`] },
  'plat.moveCatalogue': { claim: 'Bring your existing products across in bulk instead of rebuilding your catalogue.', src: [`${E}#site.faq.catalogueA`] },
  'plat.payouts': { claim: 'Customer payments are split at checkout and settled to your verified bank account, weekly by default or daily for an extra 5% of each sale.', src: [`${E}#pricing.faq.payoutsA`] },
  'plat.domainBuy': { claim: 'On any plan you can buy a domain through Jeffi and it is connected for you, with the certificate and DNS handled.', src: [`${E}#site.domain.buy`] },
  'plat.domainOwn': { claim: 'A domain you already own connects with two DNS records (on the higher plans).', src: [`${E}#domains.connect.introStore`, `${E}#site.domain.owned`] },
  'plat.domainPrivacy': { claim: 'A bought domain is registered in your name with privacy protection, with HTTPS, and renewed yearly.', src: [`${E}#domains.buy.storeIntro`, `${E}#onboard.store.ownDomainBody`] },
  'plat.servers2': { claim: 'Medium servers run two copies of the storefront so a restart never takes the store down; large servers scale the storefront up to four copies under load.', src: [`${E}#compute.preset.medium.blurb`, `${E}#compute.preset.large.blurb`] },
  'plat.licences': { claim: 'Jeffi shows what Indian law asks of the products you sell, reviews each licence and emails you before one expires.', src: [`${E}#licences.description`] },
  'plat.bankCheck': { claim: 'Your bank account for settlements is verified instantly with a bank check.', src: [`${E}#onboard.wizard.head.bank.description`] },
  'plat.mobileAdmin': { claim: 'Every admin page fits on a phone: sign in from the phone browser, nothing to install, camera barcode scanning.', src: app('mobileAdmin', 'headline', 'step1Text', 'feature3') },

  // Payments and checkout
  'pay.methods': { claim: 'Online payments run through Razorpay: cards, UPI, netbanking and wallets. Cash on Delivery is built in. Both are settled and reconciled automatically.', src: [`${E}#site.faq.paymentsA`] },
  'pay.split': { claim: 'See the gross amount, the gateway fee and your share for each payment, and follow each settlement to your bank account.', src: app('payments', 'step2Text', 'step3Text', 'feature3', 'feature4') },
  'pay.offers': { claim: 'Show Razorpay bank offers and your own themed offers on product pages, for the dates you set.', src: app('offers', 'feature1', 'feature2', 'feature4') },
  'pay.cashSale': { claim: 'Cash sale: scan items by barcode, take cash, UPI or card, and a GST receipt is ready as soon as the sale is done. Stock drops as you bill.', src: app('cashSale', 'step1Text', 'step2Text', 'step3Text', 'feature2') },

  // GST and documents
  'gst.invoices': { claim: 'Orders generate GST-ready invoices with your details filled in.', src: [`${E}#site.faq.invoicesA`] },
  'gst.everySale': { claim: 'Compliant GST invoices are generated automatically on every order, quotation and cash sale.', src: [`${E}#pricing.faq.gstA`] },
  'gst.split': { claim: 'CGST and SGST within a state, IGST across states, worked out for each line.', src: app('gst', 'step2Text').concat(app('invoices', 'step1Text')) },
  'gst.hsn': { claim: 'Invoice numbers run in sequence with the HSN code on each line.', src: app('gst', 'step1Text') },
  'gst.returns': { claim: 'Export GSTR-1 when the month closes; GSTR-1 and GSTR-3B views; ITC ledger.', src: app('gst', 'step3Text', 'feature1', 'feature4') },
  'gst.einvoice': { claim: 'e-Invoice status, with IRN coverage for B2B invoices, and the buyer GSTIN on B2B invoices.', src: app('gst', 'feature2', 'feature3').concat(app('invoices', 'feature3')) },
  'gst.share': { claim: 'Download the invoice PDF, email it or show a UPI QR, and amend it later if something changes.', src: app('invoices', 'step3Text') },
  'gst.allSales': { claim: 'GST invoices for online, offline, business and credit sales, with add-ons like packing or delivery as GST lines.', src: app('invoices', 'feature1', 'feature2') },
  'gst.slips': { claim: 'Packing slips carry items, HSN codes and the tax split from the order, with your business details and seal.', src: app('packingSlips', 'step2Text', 'feature3') },
  'gst.quotes': { claim: 'Quotations go out as PDFs with your GST details and a validity date, and turn into an order when accepted.', src: app('quotations', 'step2Text', 'step3Text', 'feature2') },

  // Delivery and fulfilment
  'del.delhivery': { claim: 'Delivery is powered by Delhivery: create shipments from the admin and share live tracking with customers.', src: [`${E}#site.faq.deliveryA`] },
  'del.carriers': { claim: 'Delhivery and Shiprocket on one screen: one click gets the AWB and the label, request a pickup, and tracking and COD remittance show on every order.', src: app('delivery', 'step1Text', 'feature1', 'feature3', 'feature4') },
  'del.accounts': { claim: 'Ship on your own carrier account with no wallet charge, or on Jeffi\'s account with courier charges paid from your wallet.', src: app('delivery', 'feature2').concat([`${E}#delivery.ourAccount`]) },
  'del.courierRule': { claim: 'Shiprocket picks the courier by your rule: recommended, cheapest or fastest.', src: [`${E}#delivery.settings.rule.recommended`, `${E}#delivery.settings.rule.cheapest`, `${E}#delivery.settings.rule.fastest`] },
  'del.labels': { claim: '4×6 thermal shipping labels with the AWB barcode, and product labels with barcodes and QR codes.', src: app('labels', 'feature1', 'feature2', 'feature3') },
  'del.packing': { claim: 'Packing station: scan or tick each item, pick a box, weigh it and take proof photos; hold an order for short, damaged or wrong items.', src: app('packingStation', 'step2Text', 'feature4') },
  'del.boxes': { claim: 'The box is suggested from the product\'s package type.', src: app('packingStation', 'feature1') },
  'del.quickscan': { claim: 'QuickScan: point the camera at a packing slip QR or product label; an order shows its status, a product its stock, price and shelf; mark it confirmed, processing, shipped or delivered.', src: app('quickscan', 'step1Text', 'step2Text', 'step3Text') },
  'del.returns': { claim: 'Returns: approve or decline, reverse pickup with Delhivery, refunds through Razorpay to the original method or a replacement order, with the return rate and reasons in one place.', src: app('returns', 'step1Text', 'feature1', 'feature2', 'feature3', 'feature4') },
  'del.warehouses': { claim: 'Ship from more than one warehouse: separate stock per warehouse, orders routed by your rules with tie-breakers such as the nearest pincode, and pickups per warehouse.', src: app('warehouses', 'feature1', 'feature2', 'feature3', 'feature4') },
  'del.shelving': { claim: 'Aisles, racks, shelves and bins, with location labels carrying a barcode and QR code; the shelf shows up when you scan a product.', src: app('shelving', 'feature1', 'step3Text', 'feature4') },

  // WhatsApp, messaging, conversations
  'wa.inbox': { claim: 'Your WhatsApp inside the admin: your own number linked in about a minute, with labels, assignment and reminders, and orders, quotations and payments beside the chat.', src: app('whatsapp', 'headline', 'feature1', 'feature2', 'feature3') },
  'wa.keep': { claim: 'Keep your WhatsApp Business app or use a new number.', src: app('whatsapp', 'step1Text') },
  'wa.send': { claim: 'Share invoices and payment links in the chat, and use approved templates after 24 hours.', src: app('whatsapp', 'step3Text', 'feature4') },
  'wa.updates': { claim: 'Customers get email and WhatsApp updates about their order.', src: app('orders', 'feature2') },
  'wa.templates': { claim: 'Approved WhatsApp templates with an image header and a link button.', src: [`${E}#site.apiPoints.messaging.templates`] },
  'wa.library': { claim: 'A WhatsApp template library in many languages; your own copies stay drafts until you publish, and WhatsApp templates go to Meta for review.', src: app('templates', 'feature3', 'feature4', 'step3Text') },
  'wa.sample': { claim: 'Sample message from the landing page: your order is out for delivery and arrives today by 7 pm.', src: [`${E}#site.preview.orderMessage`] },
  'sms.dlt': { claim: 'SMS in India carries DLT registration and operator charges, so it costs more than WhatsApp.', src: [`${E}#site.api.smsNote`] },
  'sup.inbox': { claim: 'Website, app, WhatsApp and email chats land in one support inbox; the assistant answers first and chats that need a person are listed first.', src: app('support', 'step1Text', 'step2Text', 'feature1') },
  'team.hub': { claim: 'Team hub: staff chat with photos, video, voice notes and files; orders, invoices and products shared as live cards; tasks, pins and Google Meet meetings.', src: app('teamHub', 'feature1', 'feature2', 'feature4') },
  'team.roles': { claim: 'Staff accounts with scoped roles; each person signs in as themselves with a one-time code, so there is no password to manage.', src: app('team', 'step3Text', 'feature2', 'feature3') },

  // Languages
  'lang.nine': { claim: '9 languages: English, Hindi, Tamil, Telugu, Kannada, Malayalam, Marathi, Bengali and Gujarati.', src: [`${E}#meta.homeDescription`, `${LOCALES}~export const LOCALE_INFO`] },
  'lang.buyNow': { claim: 'The store\'s Buy now and Add to cart buttons, translated into each of the 9 languages.', src: ['infra/shared/i18n/messages/hi/business.json#product.buyNow', 'infra/shared/i18n/messages/ta/business.json#product.addToCart'] },
  'lang.showcase': { claim: 'Showcase Multilingual adds a language footer and translates the whole page, your own words included, into the language each visitor picks.', src: [`${E}#showcaseMultilingual.offer`] },

  // Catalogue
  'cat.products': { claim: 'Products with variants that have their own price and stock, several images and SEO text; drafts stay hidden until you publish.', src: app('products', 'feature1', 'feature2', 'feature3', 'step3Text') },
  'cat.categories': { claim: 'Categories and sub-categories; the storefront menu follows the same tree.', src: app('categories', 'feature1', 'feature4', 'step3Text') },
  'cat.import': { claim: 'Load your catalogue from Excel or CSV, up to 5,000 rows, or sync a Google Sheet; every skipped row comes with its reason.', src: app('dataSource', 'feature2', 'feature3', 'step3Text') },
  'cat.enrich': { claim: 'AI drafts descriptions and tags in bulk; nothing changes until you review and apply.', src: app('enrichment', 'step2Text', 'step3Text', 'feature1', 'feature3') },
  'cat.controls': { claim: 'Change prices, tax, stock, shipping and images on many products at once; prices recalculate from MRP and GST; every change is logged and can be undone.', src: app('controls', 'feature1', 'feature2', 'feature3') },
  'cat.brands': { claim: 'Brand pages with logo and story, return and replacement windows, warranty and origin per brand.', src: app('brands', 'feature1', 'feature2', 'feature3') },
  'cat.barcodes': { claim: 'EAN and ASIN filled in from Amazon\'s catalogue through your own seller connection; an existing barcode is never overwritten.', src: app('barcodes', 'headline', 'step1Text', 'step3Text') },
  'cat.drive': { claim: 'Drive: team files in folders, invoices, quotations and slips filed for you, deleted files kept in the trash for 30 days.', src: app('drive', 'feature1', 'feature2', 'feature3') },

  // Stock
  'inv.alerts': { claim: 'Low-stock alerts against your minimums, batches, serial numbers and expiry dates; stock drops as you sell, online or at the counter.', src: app('inventory', 'feature2', 'feature3', 'feature4') },
  'inv.reorder': { claim: 'Reorder suggestions show items that will run out before a supplier can deliver; receive in part or in full and stock goes up.', src: app('purchaseOrders', 'step1Text', 'step3Text', 'feature3') },
  'inv.suppliers': { claim: 'Suppliers with terms and lead times, purchase orders with a clear status and goods receipts against each order.', src: app('suppliers', 'step1Text', 'feature1', 'feature2') },

  // Sales
  'ord.orders': { claim: 'One list for prepaid and COD orders, with the packing slip and label from the order and returns and refunds linked to it.', src: app('orders', 'feature1', 'feature3', 'feature4') },
  'ord.flow': { claim: 'Confirm the order, pick and pack by scanning each SKU, then book the courier and follow it to the door.', src: app('orders', 'step1Text', 'step2Text', 'step3Text') },
  'cpn.coupons': { claim: 'Coupons: percentage or fixed, a maximum discount and minimum cart, total and per-customer limits, start and end dates.', src: app('coupons', 'feature1', 'feature2', 'feature3', 'feature4') },
  'rev.reviews': { claim: 'Ask for a review once the order is delivered, by email and WhatsApp; approve each one before it shows on the product page.', src: app('reviews', 'step1Text', 'feature1', 'feature3') },
  'rev.forms': { claim: 'Review forms for Google reviews, feedback and testimonials, with a coupon as the reward if you like.', src: app('reviewForms', 'feature1', 'feature2') },
  'sub.plans': { claim: 'Subscriptions: weekly, monthly, quarterly and yearly plans billed through the customer\'s mandate; renewals due in the next 7 days listed ahead.', src: app('subscriptions', 'feature1', 'step1Text', 'step2Text') },
  'prog.loyalty': { claim: 'Loyalty points and tiers on delivered orders, Refer & Earn, and birthday greetings with an optional coupon.', src: app('programs', 'feature1', 'feature2', 'feature3') },

  // Finance
  'fin.reports': { claim: 'Receivables and payables ageing, profit and loss by month and cashflow over any period.', src: app('financial', 'feature1', 'feature2', 'feature3') },
  'fin.payouts': { claim: 'Payout history with references, your share kept separate from fees, supplier payments recorded with UTR.', src: app('payouts', 'feature1', 'feature2', 'feature3') },

  // Marketing
  'mkt.campaigns': { claim: 'Triggered email and WhatsApp journeys, segments from what customers bought, unsubscribed people left out, and the opens, clicks and orders that followed.', src: app('campaigns', 'feature1', 'feature2', 'feature3', 'step3Text') },
  'mkt.mailer': { claim: 'Mailer: newsletter, product launch or win-back templates, send now or schedule, unsubscribes handled, open and click reports.', src: app('mailer', 'step1Text', 'feature2', 'feature3', 'feature4') },
  'mkt.social': { claim: 'Link Instagram and Facebook once, post a product with its details from the catalogue, publish now or schedule.', src: app('social', 'step1Text', 'feature2', 'feature3') },
  'mkt.crm': { claim: 'CRM health scores from recency, frequency and value; champions, loyal, at risk and lost; win-back journeys by email and WhatsApp.', src: app('crm', 'step1Text', 'step2Text', 'feature4') },
  'mkt.traffic': { claim: 'Traffic analytics built in: visits by day and device, sources, and the funnel from product view to cart to order, with no extra script.', src: app('traffic', 'step1Text', 'step2Text', 'step3Text', 'feature4') },

  // Channels
  'mkp.four': { claim: 'One catalogue, four marketplaces: Amazon, Flipkart, Myntra and AJIO, with orders and returns in one place.', src: app('marketplaces', 'headline', 'blurb', 'step2Text') },
  'mkp.stock': { claim: 'Stock is pushed to your listings with a buffer you set, and settlements are matched to orders.', src: app('marketplaces', 'step3Text', 'feature3') },
  'mkp.brandGate': { claim: 'Prepare listings and photo packs before you connect; a brand that is not approved is never pushed.', src: app('brandApprovals', 'step3Text', 'feature1', 'feature2') },
  'mkp.google': { claim: 'Google Merchant Center: free listings and Shopping ads, with product status and issues from Google.', src: app('googleMerchant', 'feature1', 'feature2') },
  'mkp.googleAds': { claim: 'Google Ads on your catalogue: Search, Shopping, Performance Max or Demand Gen, with cost, clicks, conversions and ROAS.', src: app('googleAds', 'step2Text', 'step3Text') },
  'mkp.metaAds': { claim: 'Facebook and Instagram ads with true ROAS from your own orders; a new campaign starts paused.', src: app('metaAds', 'headline', 'step2Text', 'feature2') },
  'mkp.ads': { claim: 'Marketplace ads: profit after ads for each product, and alerts when ACoS goes too high.', src: app('marketplaceAds', 'feature3', 'feature4') },

  // B2B
  'b2b.accounts': { claim: 'Business buyers apply with their GSTIN; you approve them before wholesale prices show, in a separate portal.', src: app('business', 'step1Text', 'feature2', 'feature4') },
  'b2b.rfq': { claim: 'RFQs: buyers send items and quantities, you negotiate in one thread, and an accepted offer becomes an order.', src: app('rfqs', 'step1Text', 'step2Text', 'step3Text') },
  'b2b.pricing': { claim: 'Category discounts for each business buyer, applied when they sign in, while retail prices stay unchanged.', src: app('b2bPricing', 'feature1', 'feature2', 'step3Text') },

  // Admin, AI and site
  'adm.dashboard': { claim: 'The dashboard shows pending orders, low stock and open returns, revenue and orders over your range, and each item opens where you fix it.', src: app('dashboard', 'step1Text', 'step2Text', 'step3Text') },
  'adm.tasks': { claim: 'Tasks sort into overdue, today, this week and later, with a priority, and can be handed to a teammate.', src: app('tasks', 'step1Text', 'step2Text') },
  'ai.agent': { claim: 'Ask the AI assistant in plain words; it shows the steps it will take and each change waits for your yes.', src: app('agent', 'step1Text', 'step2Text', 'step3Text') },
  'site.builder': { claim: 'Site builder: pages laid out from blocks for desktop, phone browsers and the app, with templates, AI and your own colours and fonts.', src: app('siteBuilder', 'step1Text', 'feature2', 'feature3') },
  'site.themes': { claim: 'Five styles with five colour palettes each, filled in with your name, logo and contact details.', src: [`${E}#studio.themes.introStore`] },
  'site.ai': { claim: 'Describe your store and pick a look; once your plan is paid, the AI designs your home, product, cart and checkout pages on desktop and phone, free for new stores.', src: [`${E}#studio.site.introBody`, `${E}#studio.site.optionAiDesc`] },
  'site.refs': { claim: 'The AI takes the colours, type and layout feel of sites you like, never their words or pictures.', src: [`${E}#studio.references.note`] },

  // Showcase
  'show.what': { claim: 'Showcase: a one-page website for your business with your work, reviews and contact details; enquiries come straight to you.', src: [`${E}#pricing.noStore.showcaseCopy`] },
  'show.ai': { claim: 'Made with AI in a few minutes; you can change anything after. Your first design is free.', src: [`${E}#showcase.list.emptyDescription`, `${E}#showcase.onboard.siteBlurb`] },
  'show.noStore': { claim: 'Showcase runs on its own, without a store plan, with a free trial and then a monthly price from your wallet.', src: [`${E}#pricing.noStore.body`, `${E}#pricing.noStore.showcasePrice`] },
  'show.steps': { claim: 'Showcase in 3 steps: add your name, what you do and how to reach you; pick a look and change the words, pictures and order; publish at its own address.', src: [`${E}#showcase.home.steps.tell.body`, `${E}#showcase.home.steps.design.body`, `${E}#showcase.home.steps.publish.body`] },
  'show.share': { claim: 'Share your Showcase on your WhatsApp status, social profiles, bills and visiting cards.', src: [`${E}#showcase.home.tips.share.body`] },
  'show.analytics': { claim: 'Showcase analytics: who visits, where they come from, what they tap and which visits bring enquiries.', src: [`${E}#showcase.site.visitorsBody`] },
  'show.included': { claim: 'Every store plan includes one Showcase site.', src: [`${E}#keepOnline.upgradeBody`] },

  // APIs
  'api.messaging': { claim: 'Messaging API: WhatsApp, SMS and email from one POST /v1/messages call, with bulk sends from a CSV.', src: [`${E}#site.apiPoints.messaging.oneCall`, `${E}#site.apiPoints.messaging.bulk`] },
  'api.documents': { claim: 'Documents API: invoices, quotations, receipts, packing slips, labels and purchase orders, with GST per line, in ten designs with your logo, as a PDF plus a shareable link.', src: [`${E}#site.apiPoints.documents.types`, `${E}#site.apiPoints.documents.gst`, `${E}#site.apiPoints.documents.designs`] },
  'api.wallet': { claim: 'Pay per use from a prepaid wallet, no store plan needed, with a welcome credit to start.', src: [`${E}#site.api.body`, `${E}#pricing.noStore.apiPrice`] },

  // Partners and referrals
  'prt.who': { claim: 'Chartered accountants, software dealers, digital agencies and creators earn a commission on what the merchants they bring pay.', src: [`${E}#partners.metaDescription`] },
  'prt.same': { claim: 'Merchants a partner brings pay the same prices; the commission is not added to their bill.', src: [`${E}#partners.faq.a4`] },
  'prt.dash': { claim: 'Partners get a personal referral link with a WhatsApp share button and a dashboard of merchants, earnings and payouts.', src: [`${E}#partners.get.link.body`, `${E}#partners.get.dashboard.body`] },
  'ref.credit': { claim: 'Invite another merchant; when they make their first payment, you both get wallet credit.', src: [`${E}#refer.description`] },

  // Free tools
  'tool.all': { claim: 'Free tools: GST calculator, GST invoice generator, margin calculator, UPI QR code maker and store policy generator. No sign-up; they run in your browser and save nothing on a server.', src: [`${E}#tools.metaDescription`, `${E}#tools.intro`] },
  'tool.gst': { claim: 'GST calculator: add or remove GST and see the CGST, SGST or IGST split, at 0%, 0.25%, 3%, 5%, 18% and 40%. 18% GST on ₹1,000 is ₹180, a total of ₹1,180.', src: [`${E}#tools.gst.metaDescription`, `${E}#tools.gst.faq1a`] },
  'tool.invoice': { claim: 'GST invoice generator: seller and buyer GSTIN, items with HSN or SAC, CGST, SGST or IGST worked out, the amount in words, print or save as PDF.', src: [`${E}#tools.invoice.metaDescription`] },
  'tool.margin': { claim: 'Margin calculator: profit per unit after commission, gateway fee, shipping and GST, and the price you need for a target margin.', src: [`${E}#tools.margin.metaDescription`] },
  'tool.qr': { claim: 'UPI QR code maker: your UPI ID and name become a payment QR; download the PNG or print a counter card.', src: [`${E}#tools.qr.metaDescription`] },
  'tool.policy': { claim: 'Store policy generator: a returns and refunds policy, a shipping policy and a short privacy notice to copy or download. A template, not legal advice.', src: [`${E}#tools.policy.metaDescription`] },

  // Added for the library
  'plat.domainIn': { claim: 'Get a domain like yourbrand.in for your store; it is bought from your wallet once your store is approved, renewed yearly and set up for you.', src: [`${E}#onboard.store.ownDomainBody`] },
  'plat.fssai': { claim: 'An FSSAI certificate is required for food and a drug licence for medicine.', src: [`${E}~an FSSAI certificate for food and a drug licence for medicine`] },
  'plat.restricted': { claim: 'Narcotic, psychotropic and Schedule X drugs can\'t be sold online.', src: [`${E}#onboard.compliance.note.health`] },
  'plat.domainWallet': { claim: 'Domain prices are per year, renew at the same rate and are paid from your wallet.', src: [`${E}#domains.search.pricing`] },
  'plat.saveTwo': { claim: 'Yearly billing saves 2 months.', src: [`${E}#pricing.saveTwoMonths`] },
  'plat.mobileCards': { claim: 'On a phone, lists become cards, toolbars stay on one line and every button is easy to tap.', src: app('mobileAdmin', 'step2Text') },
  'gst.quotesBuild': { claim: 'Build a quote with lines, quantities and your price, and follow its status from draft to accepted.', src: app('quotations', 'step1Text', 'feature3') },
  'gst.slipsMore': { claim: 'Put the slip in the box and mark the order packed; slips, shipping labels and invoices together.', src: app('packingSlips', 'step3Text', 'feature4') },
  'gst.explain': { claim: 'Inside your own state the tax is shared equally between CGST for the Centre and SGST for the state; for a sale to another state the whole amount is IGST. The rate is the same; only the split changes.', src: [`${E}#tools.gst.explain2`, `${E}#tools.gst.faq3a`] },
  'gst.hsnRate': { claim: 'The GST rate depends on the product\'s HSN code or the service\'s SAC code; check the official GST rate finder.', src: [`${E}#tools.gst.faq4a`] },
  'gst.totals': { claim: 'Unpaid ageing and GST totals by rate.', src: app('invoices', 'feature4') },
  'del.labelsMore': { claim: 'Item labels per order line or per unit; print on a thermal label and hand over the parcel.', src: app('labels', 'feature4', 'step3Text') },
  'del.returnsStock': { claim: 'Inspect the returned item and put it back into stock.', src: app('returns', 'step2Text') },
  'del.warehouseSetup': { claim: 'Add each warehouse with its address, working days and daily cut-off, registered with your carriers; new orders get a warehouse by your rules and you can change any of them.', src: app('warehouses', 'step1Text', 'step3Text') },
  'del.packingMore': { claim: 'Save a packing draft and resume it from a link; print item labels, seal the box and hand the parcel over at the dispatch dock.', src: app('packingStation', 'feature3', 'step3Text') },
  'del.second': { claim: 'Shiprocket as a second carrier.', src: [`${E}#pricing.rows.shiprocket`] },
  'sup.takeover': { claim: 'Reply, add team notes, then hand back or close the chat; quick replies and private team notes.', src: app('support', 'step3Text', 'feature3') },
  'team.invite': { claim: 'Invite a person by email, choose a role for what they can see and change, and they sign in with a one-time code; change or remove access any time.', src: app('team', 'step1Text', 'step2Text', 'step3Text', 'feature4') },
  'msg.templates': { claim: 'Email, SMS and WhatsApp templates: standard ones kept up to date for you, plus your own copies and new templates; copy one before you change it.', src: app('templates', 'step1Text', 'feature1', 'feature2', 'step2Text') },
  'cat.seo': { claim: 'An SEO title and description for search on every product.', src: app('products', 'feature3') },
  'cat.hsn': { claim: 'Add a product with its name, category, price and HSN code.', src: app('products', 'step1Text') },
  'cat.addons': { claim: 'Paid services and warranty plans sold with a product.', src: app('products', 'feature4') },
  'cat.catShow': { claim: 'Show or hide a category on the storefront, and brand pages for the brands you stock.', src: app('categories', 'feature3', 'feature2') },
  'cat.driveShare': { claim: 'Give a person or a role permission to view, edit or manage a file, and link a folder to Google Drive.', src: app('drive', 'step2Text', 'feature4') },
  'cat.controlsFilter': { claim: 'Narrow the list by category, brand, status or stock; changes apply to variants and sub-variants too, and every change is logged in History and can be rolled back.', src: app('controls', 'step1Text', 'feature4', 'step3Text') },
  'cat.enrichPick': { claim: 'Pick the products with missing or thin details; fields stay editable afterwards.', src: app('enrichment', 'step1Text', 'feature4') },
  'cat.importSteps': { claim: 'Download the template and add one row for each SKU; new SKUs create products and old ones update.', src: app('dataSource', 'step1Text', 'feature1') },
  'cat.barcodesReview': { claim: 'Safe matches fill in the EAN and ASIN; the doubtful ones wait for your review.', src: app('barcodes', 'step2Text', 'feature2') },
  'inv.suppliersMore': { claim: 'Short deliveries stay open on the order and supplier bills flow into your payables.', src: app('suppliers', 'feature3', 'feature4') },
  'inv.po': { claim: 'Raise a purchase order: pick a supplier, add the line items and set an expected date; draft, sent, partial and received statuses.', src: app('purchaseOrders', 'step2Text', 'feature1') },
  'cpn.checkout': { claim: 'Shoppers apply the coupon at checkout and you see redemptions.', src: app('coupons', 'step3Text') },
  'rev.stars': { claim: 'Star ratings on product pages.', src: app('reviews', 'feature2') },
  'rev.formsFlow': { claim: 'Share the form\'s link, then check each response and approve or reject it; custom fields for text, photo and star rating.', src: app('reviewForms', 'step2Text', 'step3Text', 'feature3') },
  'sub.problems': { claim: 'Failed renewals are flagged for follow-up; retry a failed payment, pause a plan, or cancel now or at the end of the cycle.', src: app('subscriptions', 'feature3', 'step3Text') },
  'prog.reports': { claim: 'Choose what a purchase earns and what a point is worth; reports on points, members and referrals.', src: app('programs', 'step2Text', 'feature4') },
  'fin.reportsMore': { claim: 'Know who owes you and for how long, and see supplier bills that are due or overdue.', src: app('financial', 'step1Text', 'step2Text') },
  'fin.payoutsDue': { claim: 'What is still due, at a glance.', src: app('payouts', 'feature4') },
  'mkt.socialMore': { claim: 'Pick a product and add a caption and hashtags; one post to both networks.', src: app('social', 'step2Text', 'feature1') },
  'mkp.map': { claim: 'Link each product to its SKU on every marketplace; field maps fill in the rest.', src: app('marketplaces', 'step1Text') },
  'mkp.fieldMaps': { claim: 'Field maps: your fields beside the marketplace\'s, a chain of fallbacks for each field, Amazon\'s if-then rules checked for every listing, and a unit the marketplace would reject held back with the missing fields named.', src: app('fieldMaps', 'step1Text', 'step2Text', 'feature3', 'step3Text') },
  'mkp.brandSteps': { claim: 'Fill the marketplace\'s listing template from your own catalogue, make photo packs the way each marketplace asks, and track approval for each brand; no seller keys needed to prepare.', src: app('brandApprovals', 'step1Text', 'step2Text', 'feature3', 'feature1') },
  'mkp.googleMore': { claim: 'See disapproved products with Google\'s fix links and read click reports; price benchmarks and best sellers.', src: app('googleMerchant', 'step3Text', 'feature3') },
  'mkp.googleAdsMore': { claim: 'Customer lists built from your orders, and purchases uploaded as conversions.', src: app('googleAds', 'feature2', 'feature3') },
  'mkp.metaAdsMore': { claim: 'Set the budget, audience and placements; purchases are sent to Meta through the Conversions API.', src: app('metaAds', 'step2Text', 'feature3') },
  'mkp.adsMore': { claim: 'Amazon ads sync after sign-in; Flipkart, Myntra and AJIO reports are imported; see spend, ad sales and campaigns by day.', src: app('marketplaceAds', 'step1Text', 'step2Text') },
  'adm.tasksMore': { claim: 'Some tasks are created automatically, overdue tasks stand out at a glance, and workload shows by assignee.', src: app('tasks', 'feature2', 'feature4', 'feature3') },
  'ai.more': { claim: 'The assistant knows the page you are on and looks things up across your store; no menus to hunt through.', src: app('agent', 'feature1', 'feature2', 'feature4') },
  'site.builderDraft': { claim: 'Change text, pictures and colours; edits save as a draft until you make the site live.', src: app('siteBuilder', 'step2Text', 'step3Text') },
  'show.enquiries': { claim: 'Enquiries from the Showcase contact form land in your inbox and by email.', src: [`${E}#showcase.list.pointEnquiries`] },
  'api.flow': { claim: 'Verify your business, add Messaging or Documents, Jeffi reviews the request, then create an API key and send; each use is charged from your wallet.', src: [`${E}#services.flow.verify`, `${E}#services.flow.add`, `${E}#services.flow.review`, `${E}#services.flow.send`] },
  'prt.steps': { claim: 'Apply and every application is reviewed; share your referral link with the businesses you work with; when your merchants pay, you earn a share of each payment, shown in your dashboard.', src: [`${E}#partners.steps.apply.body`, `${E}#partners.steps.share.body`, `${E}#partners.steps.earn.body`] },
  'ref.share': { claim: 'Copy your referral link or share it on WhatsApp; merchants who sign up through it appear in your referrals list.', src: [`${E}#refer.copy`, `${E}#refer.whatsapp`, `${E}#refer.emptyBody`] },
}

// Free tool paths under ecom.jeffistores.in, from controller-service/src/app/(ecom)/ecom/tools/.
export const TOOL_PATHS = {
  gst: '/tools/gst-calculator',
  invoice: '/tools/gst-invoice-generator',
  margin: '/tools/profit-margin-calculator',
  qr: '/tools/upi-qr-code-generator',
  policy: '/tools/store-policy-generator',
}

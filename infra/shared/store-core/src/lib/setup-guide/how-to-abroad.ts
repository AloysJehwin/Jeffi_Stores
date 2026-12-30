import type { GuideLink } from './registry'
import type { HowTo } from './how-to'

// The walkthroughs a store outside India sees in place of HOW_TO's: no GST, PAN, IFSC, UPI, MRP or rupees, and
// those of the steps whose abroad variant (registry) asks for something else.

const GOOGLE_ADS: GuideLink = { label: 'Google Ads', url: 'https://ads.google.com/' }

export const HOW_TO_ABROAD: Record<string, HowTo> = {
  // ── Store basics ───────────────────────────────────────────────────────
  'legal-details': {
    before: ['Your legal name exactly as in your business registration', 'The registered address, and your VAT or other tax number if you have one'],
    steps: [
      'Open Settings → Site Controls → Store tab → Legal & Banking.',
      'Enter the Legal name exactly as registered, and the Trade name if you sell under a different name.',
      'Enter the registered address in the fields your country uses, with its postal code.',
      'Optional: enter your Tax ID (a VAT number or other tax registration number) and the Registration number your business is entered under.',
      'Open your privacy policy, terms and refund pages on the storefront (footer links) and check your name and address appear.',
      'Stores: if the owner portal asks you to accept updated legal terms, accept them there.',
    ],
    notes: [
      'Google Merchant Center, Meta and payment providers such as PayPal check these pages. A name or address that differs from your registration is one of the most common rejection reasons.',
      'A store in the EU must show a phone number and an email address in its legal notice.',
    ],
  },
  'invoice-setup': {
    before: ['A short invoice prefix, for example ABC/', 'A scan of your seal or signature as a transparent PNG'],
    steps: [
      'Open Settings → Site Controls → Numbers tab and open Invoices. Set the fixed text at the start before your first invoice, and keep it short.',
      'On the Store tab, under Legal & Banking, upload your seal or signature under Seal / signature URL. It prints at the foot of every invoice.',
      'Optional: fill in your bank account there too, with its IBAN or account number and the SWIFT / BIC. It prints on invoices and quotations.',
      'Open any order and preview its invoice to check the layout.',
    ],
    notes: ['Invoice numbers should run in one unbroken series, so avoid changing the prefix once you have issued invoices.'],
  },
  'google-tag': {
    before: ['A Google account'],
    steps: [
      'Go to Google Analytics → Admin → Create → Property. Name it after your store and set its time zone and currency to your store’s.',
      'Choose Web as the platform, enter your store’s address and a stream name. Google shows a Measurement ID like G-XXXXXXXXXX.',
      'Open Settings → Site Controls → Storefront tab → Google tag card and paste the ID into Google tag ID.',
      'Open your store in another tab. In Google Analytics → Reports → Realtime you should see yourself within a minute.',
      'For Google Ads conversion tracking: in Google Ads, Goals → Conversions → New conversion action → Website → Purchase. Copy the conversion ID (AW-…) and label from the send_to value into the Ads conversion ID and label fields on the same card.',
      'Link Google Ads to Analytics: Analytics Admin → Product links → Google Ads links.',
    ],
    links: [{ label: 'Google Analytics', url: 'https://analytics.google.com/' }, GOOGLE_ADS],
  },

  // ── Get paid and ship ──────────────────────────────────────────────────
  'kyc-bank': {
    before: ['Where customers should pay you: your PayPal or Wise account, or a bank account in your currency with its IBAN or account number and the SWIFT / BIC'],
    steps: [
      'Open Settings → Site Controls → Payments & tax tab → Other ways to pay. Only the store owner can add a method.',
      'Select Add method and pick the Type. The ways to pay of your own country, such as a SEPA transfer, come first; PayPal, Wise and an international bank transfer work everywhere.',
      'Fill in the Name shown to customers and where to pay: your PayPal or Wise email, or the account holder and bank account. A payment link or QR code is optional.',
      'Optional: add Instructions (what to write in the payment note, which currency to send), and ask for the transaction ID or a screenshot.',
      'Select Save methods, then turn on Offer these methods at checkout.',
      'Place a test order on your storefront and pay with the method. The order stays unpaid until you check the payment against your account and approve it.',
    ],
    notes: ['Checkout offers no way to pay until at least one method is on and filled in.'],
  },
  'shipping-rates': {
    steps: [
      'Open Settings → Shipping zones and select Add zone.',
      'Name the zone and add the countries it delivers to (Add a country, or Add EU countries). Leave Postcodes empty for the whole country, or list the postcodes it covers.',
      'Under Price by, choose Flat price for one price per order, or Weight to price parcels by weight bands. A parcel heavier than the last band can’t be shipped to that zone.',
      'Optional: set Free from (orders at or above it ship free) and Days in transit for the delivery estimate.',
      'Add a zone for each other area you deliver to. The first zone in the list that takes an address prices it; Every other country takes the rest.',
      'Select Save zones, then check the delivery price at checkout with an address in each zone.',
    ],
    notes: [
      'Checkout refuses an address that no active zone takes.',
      'The delivery estimate adds the handling days to a zone’s Days in transit. A zone without them takes Other destinations from Settings → Site Controls → Orders & delivery → Delivery estimate.',
    ],
  },
  wallet: {
    steps: [
      'Open Wallet in the admin to see the balance and what was charged.',
      'When the balance runs out, the platform services it pays for (messaging and AI) pause until it is topped up.',
      'Statements are in the owner portal → Wallet and Ledger.',
    ],
  },

  // ── Catalogue ──────────────────────────────────────────────────────────
  brands: {
    steps: [
      'Open Catalogue → Brands → add your brand with its logo and a short description.',
      'If you resell other brands, add each one.',
      'Set the brand on every product. Google Shopping needs it.',
    ],
  },
  products: {
    before: ['Product names and prices: the list price and the price you sell at', 'Clear photos: square, at least 1000 px, on a plain or white background'],
    steps: [
      'Open Catalogue → Products → add a product: name, category, brand, list price and price, stock and weight.',
      'Upload images. The first image is the main one; use at least one per product.',
      'Add variants (size, colour) with their own SKU, price and stock where needed.',
      'Many products at once: import them from a spreadsheet (Data Source), and use AI Enrichment to write descriptions.',
      'Delete or deactivate the starter products.',
      'Open a product page on the storefront to check it.',
    ],
    notes: ['Google Merchant Center and marketplaces reject images with watermarks, borders, logos or text overlays.'],
  },
}

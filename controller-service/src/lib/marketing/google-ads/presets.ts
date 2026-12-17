import { INDIA, type CampaignSpec, type KeywordSpec } from '@/lib/google-ads/campaign-spec'
import { cleanKeyword } from '@/lib/google-ads/limits'
import { utmUrl } from '@/lib/google-ads/ecom-presets'

// Ready-made campaigns for ecom's own account: Search for merchant intent (store builder, marketplaces, GST billing,
// apps, plans), one Performance Max for sign-ups and one YouTube video ad (Demand Gen). Client-safe; the server passes the ecom origin and brand in.
// Every preset is created paused and edited before it is sent.

export type EcomPresetKind = 'SEARCH' | 'PERFORMANCE_MAX' | 'DEMAND_GEN'

export interface EcomAdsPreset {
  id: string
  kind: EcomPresetKind
  label: string
  blurb: string
  spec: CampaignSpec
}

const EN = 'languageConstants/1000'
const HI = 'languageConstants/1023'

const kw = (list: string[], matchType: KeywordSpec['matchType']): KeywordSpec[] => list.map(text => ({ text: cleanKeyword(text), matchType }))

const NEGATIVES = [
  'jobs', 'job', 'salary', 'course', 'courses', 'tutorial', 'training', 'internship', 'download', 'crack', 'pdf',
  'apk', 'mod', 'open source', 'github', 'login', 'sign in', 'customer care', 'complaint', 'refund', 'free download',
]

interface SearchSeed {
  id: string
  label: string
  blurb: string
  name: string
  dailyBudget: number
  adGroup: string
  exact: string[]
  phrase: string[]
  negatives?: string[]
  headlines: string[]
  descriptions: string[]
  path: [string, string]
  page: string
}

function searchSpec(origin: string, s: SearchSeed): CampaignSpec {
  return {
    type: 'SEARCH',
    name: s.name,
    dailyBudget: s.dailyBudget,
    bidding: { strategy: 'MAXIMIZE_CONVERSIONS', targetCpa: null, targetRoas: null },
    status: 'PAUSED',
    startDate: null,
    endDate: null,
    locations: [INDIA],
    excludedLocations: [],
    languages: [EN, HI],
    schedule: null,
    networks: { searchPartners: false, display: false },
    adGroups: [
      {
        name: s.adGroup,
        cpcBid: null,
        keywords: [...kw(s.exact, 'EXACT'), ...kw(s.phrase, 'PHRASE')],
        negatives: kw([...NEGATIVES, ...(s.negatives ?? [])], 'PHRASE'),
        ad: { headlines: s.headlines, descriptions: s.descriptions, path1: s.path[0], path2: s.path[1], finalUrl: utmUrl(origin, s.page, s.id) },
      },
    ],
    extensions: {
      sitelinks: [
        { linkText: 'See the plans', description1: 'Pick a plan that fits', description2: 'Basic has no platform fee', finalUrl: utmUrl(origin, '/pricing', s.id) },
        { linkText: 'Browse the apps', description1: 'Billing, stock, marketing', description2: 'Add what you need', finalUrl: utmUrl(origin, '/apps', s.id) },
        { linkText: 'Create your account', description1: 'Sign up in minutes', description2: 'Then pick your apps', finalUrl: utmUrl(origin, '/signup', s.id) },
      ],
      callouts: ['Made for India', 'GST invoices built in', 'UPI and card payments', 'Amazon and Flipkart sync'],
      snippets: [],
      promotions: [],
      prices: [],
    },
  }
}

export function buildEcomAdsPresets(origin: string, brand: string): EcomAdsPreset[] {
  const seeds: SearchSeed[] = [
    {
      id: 'ecom_store_builder',
      label: 'Online store builder',
      blurb: 'People looking to start an online store. Lands on the home page.',
      name: 'Ecom - Store builder',
      dailyBudget: 500,
      adGroup: 'Store builder',
      exact: ['online store builder india', 'create online store', 'ecommerce website builder', 'start online store'],
      phrase: ['online store for my business', 'build ecommerce website', 'ecommerce platform india', 'shopify alternative india'],
      negatives: ['shopify login', 'dropshipping course'],
      headlines: ['Start Your Online Store', 'Online Store Builder India', 'Your Own Branded Store', 'Sell Online Across India', 'UPI and Card Payments', 'Launch in Minutes', brand],
      descriptions: [
        'Launch your own online store with payments, delivery and GST invoices. Sign up today.',
        `Products, orders and customers in one place. Create your store on ${brand}.`,
        'Sell to customers across India with your own store and checkout. No platform fee on Basic.',
      ],
      path: ['online-store', 'india'],
      page: '/',
    },
    {
      id: 'ecom_marketplaces',
      label: 'Sell on Amazon and Flipkart',
      blurb: 'Sellers who list on marketplaces. Lands on the apps page.',
      name: 'Ecom - Marketplaces',
      dailyBudget: 400,
      adGroup: 'Marketplaces',
      exact: ['sell on amazon and flipkart', 'multi channel selling software', 'amazon flipkart inventory sync', 'marketplace listing software'],
      phrase: ['sell on amazon india', 'sell on flipkart', 'manage amazon and flipkart orders', 'one dashboard for amazon flipkart'],
      negatives: ['amazon seller login', 'flipkart seller login', 'amazon job', 'flipkart job'],
      headlines: ['Sell on Amazon and Flipkart', 'One Dashboard, Every Channel', 'Sync Stock Across Channels', 'Orders From All Marketplaces', 'List Once, Sell Everywhere', brand],
      descriptions: [
        'Manage Amazon, Flipkart and your own store from one place. Stock stays in sync.',
        'List products once and sell on every marketplace. Orders arrive in one dashboard.',
      ],
      path: ['marketplaces', 'sync'],
      page: '/apps',
    },
    {
      id: 'ecom_gst_billing',
      label: 'GST billing software',
      blurb: 'Businesses looking for GST invoicing. Lands on the apps page.',
      name: 'Ecom - GST billing',
      dailyBudget: 300,
      adGroup: 'GST billing',
      exact: ['gst billing software', 'gst invoice software', 'online billing software india', 'billing software for small business'],
      phrase: ['gst billing app', 'e invoice software', 'billing and inventory software', 'gst invoice maker'],
      negatives: ['gst registration', 'gst return filing job', 'gst course'],
      headlines: ['GST Billing Software', 'GST Invoices in Seconds', 'Billing and Stock Together', 'Track Stock as You Sell', 'Made for Indian Businesses', brand],
      descriptions: [
        'Make GST invoices, track stock and get paid online. Built for Indian businesses.',
        'Billing, inventory and your online store in one place. No platform fee on Basic.',
      ],
      path: ['gst-billing', 'software'],
      page: '/apps',
    },
    {
      id: 'ecom_apps',
      label: 'Business apps',
      blurb: 'Owners looking for business software. Lands on the apps page.',
      name: 'Ecom - Business apps',
      dailyBudget: 300,
      adGroup: 'Business apps',
      exact: ['business management software india', 'inventory management software', 'small business software'],
      phrase: ['all in one business software', 'erp for small business', 'online business tools'],
      headlines: ['Apps for Your Business', 'Billing, Stock, Marketing', 'Pick the Apps You Need', 'One Login for Everything', brand],
      descriptions: [
        'Add billing, stock, marketing and more as your business grows. One login for all.',
        'Run your business from one dashboard. Pick the apps you need and pay as you grow.',
      ],
      path: ['apps', 'business'],
      page: '/apps',
    },
    {
      id: 'ecom_plans',
      label: 'Plans and pricing',
      blurb: 'People comparing prices for store software. Lands on the pricing page.',
      name: 'Ecom - Plans',
      dailyBudget: 300,
      adGroup: 'Pricing',
      exact: ['ecommerce website cost india', 'online store price', 'ecommerce platform pricing'],
      phrase: ['cheap ecommerce website', 'online store monthly plan', 'ecommerce website price'],
      headlines: ['Plans for Every Business', 'No Platform Fee on Basic', 'Clear Monthly Pricing', 'Upgrade as You Grow', brand],
      descriptions: [
        'Clear monthly plans for your online store and business apps. No platform fee on Basic.',
        'Pick a plan that fits today and upgrade as you grow. Pay monthly.',
      ],
      path: ['pricing', 'plans'],
      page: '/pricing',
    },
    {
      id: 'ecom_showcase',
      label: 'Business website (Showcase)',
      blurb: 'Small businesses wanting a simple website. Lands on sign-up.',
      name: 'Ecom - Showcase website',
      dailyBudget: 300,
      adGroup: 'Business website',
      exact: ['free business website', 'create business website', 'small business website india'],
      phrase: ['website for my business', 'business website builder', 'website for my shop'],
      negatives: ['web hosting', 'portfolio template', 'personal website'],
      headlines: ['Website for Your Business', 'One-Page Site in Minutes', 'Get Found Online Today', 'Enquiries Straight to You', `${brand} Showcase`],
      descriptions: [
        'Make a one-page website with your work, reviews and contact details. Free trial.',
        'No design skills needed. Add your details and go live. Enquiries come straight to you.',
      ],
      path: ['website', 'free-trial'],
      page: '/signup',
    },
  ]
  const search = seeds.map(s => ({ id: s.id, kind: 'SEARCH' as const, label: s.label, blurb: s.blurb, spec: searchSpec(origin, s) }))
  const pmax: EcomAdsPreset = {
    id: 'ecom_signups_pmax',
    kind: 'PERFORMANCE_MAX',
    label: 'Sign-ups everywhere (Performance Max)',
    blurb: 'Search, YouTube, Display and Gmail, steered by sign-ups. Needs images and a logo.',
    spec: {
      type: 'PERFORMANCE_MAX',
      name: 'Ecom - Sign-ups PMax',
      dailyBudget: 700,
      bidding: { strategy: 'MAXIMIZE_CONVERSIONS', targetCpa: null, targetRoas: null },
      status: 'PAUSED',
      startDate: null,
      endDate: null,
      locations: [INDIA],
      excludedLocations: [],
      languages: [EN, HI],
      schedule: null,
      assetGroup: {
        name: 'Merchants India',
        finalUrl: utmUrl(origin, '/signup', 'ecom_signups_pmax'),
        feedOnly: false,
        headlines: ['Start Your Online Store', 'Sell on Amazon and Flipkart', 'GST Billing Built In', 'Run Your Business Online', brand],
        longHeadlines: [
          'Your own online store, GST billing and marketplace sync in one place',
          `Start selling online across India with ${brand}`,
        ],
        descriptions: [
          'Store, billing and marketplaces in one place.',
          'Launch your store with payments, delivery and GST invoices. No platform fee on Basic.',
        ],
        businessName: brand.slice(0, 25),
        imageIds: [],
        useStoreLogo: false,
        searchThemes: ['online store builder', 'sell on amazon and flipkart', 'gst billing software', 'ecommerce platform india', 'inventory software'],
      },
    },
  }
  const video: EcomAdsPreset = {
    id: 'ecom_youtube_video',
    kind: 'DEMAND_GEN',
    label: 'YouTube video ad',
    blurb: 'Your YouTube videos as ads on YouTube in-stream, in-feed and Shorts. Pick a video and add the logo link.',
    spec: {
      type: 'DEMAND_GEN',
      name: 'Ecom - YouTube video',
      dailyBudget: 500,
      bidding: { strategy: 'MAXIMIZE_CONVERSIONS', targetCpa: null, targetRoas: null },
      status: 'PAUSED',
      startDate: null,
      endDate: null,
      locations: [INDIA],
      excludedLocations: [],
      languages: [EN, HI],
      schedule: null,
      imageAd: {
        adGroupName: 'YouTube video',
        finalUrl: utmUrl(origin, '/signup', 'ecom_youtube_video'),
        headlines: ['Start Your Online Store', 'Sell on Amazon and Flipkart', 'GST Billing Built In', brand],
        longHeadline: `Your own online store, GST billing and marketplace sync with ${brand}`,
        descriptions: ['Store, billing and marketplaces in one place.', 'Launch your store with payments, delivery and GST invoices. No platform fee on Basic.'],
        businessName: brand.slice(0, 25),
        callToAction: 'Sign up',
        imageIds: [],
        channels: 'YOUTUBE_ONLY',
        audiences: [],
        format: 'video',
        videos: [],
      },
    },
  }
  return [...search, pmax, video]
}

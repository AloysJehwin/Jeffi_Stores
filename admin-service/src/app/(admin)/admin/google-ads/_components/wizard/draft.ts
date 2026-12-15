import type { WizardBootstrap } from '@/lib/google-ads/manage-data'
import {
  DAYS,
  FEED_TYPES,
  IMAGE_AD_TYPES,
  INDIA,
  STRATEGIES_FOR,
  filled,
  type ImageAdSpec,
  type BidStrategy,
  type CampaignSpec,
  type CampaignType,
  type Day,
  type KeywordSpec,
  type ListingDimension,
  type MatchType,
} from '@/lib/google-ads/campaign-spec'
import { cleanKeyword } from '@/lib/google-ads/limits'
import type { EcomPreset } from '@/lib/google-ads/ecom-presets'
import { toExtensions, type ExtDraft } from './ExtensionsEditor'

// The wizard's form state (strings for inputs) and its conversion to the CampaignSpec the server takes.

export interface DraftAdGroup {
  key: string
  name: string
  categoryId: string
  cpcBid: string
  keywords: KeywordSpec[]
  negatives: string
  headlines: string[]
  descriptions: string[]
  path1: string
  path2: string
  finalUrl: string
}

export interface Draft {
  type: CampaignType
  name: string
  dailyBudget: string
  strategy: BidStrategy
  targetCpa: string
  /** Percent, as Google shows it (400 = 4x). */
  targetRoas: string
  status: 'PAUSED' | 'ENABLED'
  startDate: string
  endDate: string
  locations: { id: string; name: string }[]
  languages: string[]
  scheduleOn: boolean
  days: Day[]
  startHour: number
  endHour: number
  searchPartners: boolean
  display: boolean
  devices: { mobile: string; desktop: string; tablet: string }
  defaultCpc: string
  adGroups: DraftAdGroup[]
  campaignNegatives: string
  listingDimension: ListingDimension
  listingValues: string[]
  assetGroup: {
    name: string
    finalUrl: string
    feedOnly: boolean
    headlines: string[]
    longHeadlines: string[]
    descriptions: string[]
    businessName: string
    imageIds: string[]
    useStoreLogo: boolean
  }
  /** Demand Gen / Display ad. */
  imageAd: {
    adGroupName: string
    finalUrl: string
    headlines: string[]
    longHeadline: string
    descriptions: string[]
    businessName: string
    callToAction: string
    imageIds: string[]
    channels: ImageAdSpec['channels']
    audiences: string[]
    format: ImageAdSpec['format']
    videos: string[]
  }
}

let seq = 0
export const newAdGroup = (baseUrl: string, name = ''): DraftAdGroup => ({
  key: `ag${++seq}`,
  name,
  categoryId: '',
  cpcBid: '',
  keywords: [],
  negatives: '',
  headlines: ['', '', ''],
  descriptions: ['', ''],
  path1: '',
  path2: '',
  finalUrl: baseUrl,
})

export function newDraft(b: WizardBootstrap): Draft {
  return {
    type: 'SEARCH',
    name: '',
    dailyBudget: String(b.budget.suggestedDaily),
    strategy: 'MAXIMIZE_CONVERSIONS',
    targetCpa: '',
    targetRoas: '',
    status: 'PAUSED',
    startDate: '',
    endDate: '',
    locations: b.shipTo.allIndia ? [INDIA] : [],
    languages: ['languageConstants/1000'],
    scheduleOn: false,
    days: [...DAYS],
    startHour: 8,
    endHour: 22,
    searchPartners: false,
    display: false,
    devices: { mobile: '', desktop: '', tablet: '' },
    defaultCpc: '',
    adGroups: [newAdGroup(b.store.baseUrl)],
    campaignNegatives: '',
    listingDimension: 'ALL',
    listingValues: [],
    assetGroup: {
      name: 'All products',
      finalUrl: b.store.baseUrl,
      feedOnly: true,
      headlines: ['', '', ''],
      longHeadlines: [''],
      descriptions: ['', ''],
      businessName: b.store.name,
      imageIds: [],
      useStoreLogo: true,
    },
    imageAd: {
      adGroupName: '',
      finalUrl: b.store.baseUrl,
      headlines: ['', '', ''],
      longHeadline: '',
      descriptions: ['', ''],
      businessName: b.store.name,
      callToAction: '',
      imageIds: [],
      channels: 'ALL_CHANNELS',
      audiences: [],
      format: 'image',
      videos: [],
    },
  }
}

/** A fresh YouTube video draft (Demand Gen, YouTube only) with one video picked. */
export function videoDraft(base: Draft, videoId: string): Partial<Draft> {
  const day = new Date().toISOString().slice(0, 10)
  return {
    type: 'DEMAND_GEN',
    name: `YouTube video - ${day}`,
    strategy: STRATEGIES_FOR.DEMAND_GEN.includes(base.strategy) ? base.strategy : STRATEGIES_FOR.DEMAND_GEN[0],
    imageAd: { ...base.imageAd, format: 'video', channels: 'YOUTUBE_ONLY', videos: [videoId] },
  }
}

/** A fresh Search draft filled from an ecom preset (the admin still reviews and edits every field). */
export function draftFromPreset(p: EcomPreset, b: WizardBootstrap): Draft {
  const base = newDraft(b)
  const negatives = p.negatives.map(k => (k.matchType === 'EXACT' ? `[${k.text}]` : k.text)).join('\n')
  return {
    ...base,
    type: 'SEARCH',
    name: p.name,
    dailyBudget: String(p.dailyBudget),
    strategy: 'MAXIMIZE_CONVERSIONS',
    locations: p.locations,
    languages: p.languages,
    adGroups: [
      {
        ...newAdGroup(p.finalUrl, p.adGroupName),
        keywords: p.keywords,
        negatives,
        headlines: [...p.headlines],
        descriptions: [...p.descriptions],
        path1: p.path1,
        path2: p.path2,
        finalUrl: p.finalUrl,
      },
    ],
  }
}

const n = (s: string): number | null => {
  const v = Number(String(s).replace(/,/g, '').trim())
  return s.trim() === '' || !Number.isFinite(v) ? null : v
}

/** One keyword per line; a line may start with [exact] / "phrase" / plain = the default match. */
export function parseKeywordLines(text: string, match: MatchType = 'EXACT'): KeywordSpec[] {
  return text
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)
    .map(l => {
      if (/^\[.*\]$/.test(l)) return { text: cleanKeyword(l.slice(1, -1)), matchType: 'EXACT' as MatchType }
      if (/^".*"$/.test(l)) return { text: cleanKeyword(l.slice(1, -1)), matchType: 'PHRASE' as MatchType }
      return { text: cleanKeyword(l), matchType: match }
    })
    .filter(k => k.text)
}

export function toSpec(d: Draft, ext: ExtDraft | null): CampaignSpec {
  const roas = n(d.targetRoas)
  const devices = { mobile: n(d.devices.mobile), desktop: n(d.devices.desktop), tablet: n(d.devices.tablet) }
  return {
    type: d.type,
    name: d.name.trim(),
    dailyBudget: n(d.dailyBudget) ?? 0,
    bidding: {
      strategy: d.strategy,
      targetCpa: d.strategy === 'MAXIMIZE_CONVERSIONS' ? n(d.targetCpa) : null,
      targetRoas: d.strategy === 'MAXIMIZE_CONVERSION_VALUE' && roas ? roas / 100 : null,
    },
    status: d.status,
    startDate: d.startDate || null,
    endDate: d.endDate || null,
    locations: d.locations,
    excludedLocations: [],
    languages: d.languages,
    schedule: d.scheduleOn ? { days: d.days, startHour: d.startHour, endHour: d.endHour } : null,
    networks: { searchPartners: d.searchPartners, display: d.type === 'SEARCH' && d.display },
    devices: d.type === 'PERFORMANCE_MAX' || d.type === 'DEMAND_GEN' ? undefined : devices,
    defaultCpc: n(d.defaultCpc),
    adGroups:
      d.type === 'SEARCH'
        ? d.adGroups.map(g => ({
            name: g.name.trim() || 'Ad group',
            cpcBid: n(g.cpcBid),
            keywords: g.keywords,
            negatives: parseKeywordLines(g.negatives, 'PHRASE'),
            ad: { headlines: filled(g.headlines), descriptions: filled(g.descriptions), path1: g.path1.trim(), path2: g.path2.trim(), finalUrl: g.finalUrl.trim() },
          }))
        : undefined,
    campaignNegatives: d.type === 'SEARCH' || d.type === 'SHOPPING' ? parseKeywordLines(d.campaignNegatives, 'PHRASE') : undefined,
    listing: !FEED_TYPES.includes(d.type) ? undefined : { dimension: d.listingDimension, values: d.listingDimension === 'ALL' ? [] : d.listingValues },
    assetGroup:
      d.type === 'PERFORMANCE_MAX'
        ? {
            ...d.assetGroup,
            name: d.assetGroup.name.trim() || 'All products',
            headlines: filled(d.assetGroup.headlines),
            longHeadlines: filled(d.assetGroup.longHeadlines),
            descriptions: filled(d.assetGroup.descriptions),
          }
        : undefined,
    imageAd: IMAGE_AD_TYPES.includes(d.type)
      ? {
          ...d.imageAd,
          adGroupName: d.imageAd.adGroupName.trim(),
          headlines: filled(d.imageAd.headlines),
          longHeadline: d.imageAd.longHeadline.trim(),
          videos: d.imageAd.format === 'video' ? [...new Set(d.imageAd.videos.map(v => v.trim()).filter(Boolean))] : [],
          descriptions: filled(d.imageAd.descriptions),
          callToAction: (d.imageAd.callToAction || null) as ImageAdSpec['callToAction'],
          audiences: d.type === 'DEMAND_GEN' ? d.imageAd.audiences : [],
        }
      : undefined,
    // Sitelinks, callouts, promotions and price lists are for Search, Shopping and Performance Max.
    extensions: ext && !IMAGE_AD_TYPES.includes(d.type) ? toExtensions(ext) : undefined,
  }
}

// The video library: every series file's entries with their defaults filled in.
import { SERIES } from './series/index.mjs'
import { resolveI18n } from './i18n.mjs'

export const FORMATS = {
  '9x16': { w: 1080, h: 1920, label: 'Reels, Shorts, Stories' },
  '4x5': { w: 1080, h: 1350, label: 'Instagram and Facebook feed' },
  '1x1': { w: 1080, h: 1080, label: 'Feeds, LinkedIn, X' },
  '16x9': { w: 1920, h: 1080, label: 'YouTube, LinkedIn' },
}

export const TEMPLATES = ['steps', 'checklist', 'kinetic', 'myth-fact', 'before-after', 'storefront', 'chat', 'invoice', 'parcel', 'dashboard', 'scan', 'stat', 'languages', 'festive', 'app-wall']
export const THEMES = ['sand', 'band', 'burgundy', 'rose', 'gold']
export const URL = 'ecom.jeffistores.in'
export const DEFAULT_CTA = 'Start your store'

// Per series: the label shown above the hook when an entry gives none, its formats and its base hashtags.
export const SERIES_INFO = {
  feature: { name: 'Feature spotlights', formats: ['9x16', '4x5', '1x1', '16x9'], tags: ['#JeffiCommerce', '#Ecommerce', '#SmallBusinessIndia'] },
  steps: { name: 'How it works', formats: ['9x16', '4x5', '1x1', '16x9'], tags: ['#JeffiCommerce', '#OnlineStore', '#SellOnline'] },
  business: { name: 'For your business', formats: ['9x16', '4x5', '1x1'], tags: ['#JeffiCommerce', '#SmallBusinessIndia', '#OnlineStore'] },
  india: { name: 'Made for India', formats: ['9x16', '4x5', '1x1'], tags: ['#JeffiCommerce', '#MadeForIndia', '#DigitalIndia'] },
  myth: { name: 'Myths and FAQs', formats: ['9x16', '4x5', '1x1', '16x9'], tags: ['#JeffiCommerce', '#EcommerceTips', '#SmallBusiness'] },
  'before-after': { name: 'Before and after', formats: ['9x16', '4x5', '1x1', '16x9'], tags: ['#JeffiCommerce', '#BusinessGrowth', '#SmallBusinessIndia'] },
  tip: { name: 'Quick tips', formats: ['9x16', '4x5', '1x1'], tags: ['#JeffiCommerce', '#SellerTips', '#EcommerceTips'] },
  festive: { name: 'Festive season', formats: ['9x16', '4x5', '1x1'], tags: ['#JeffiCommerce', '#FestiveSale', '#SmallBusinessIndia'] },
  platform: { name: 'The platform', formats: ['9x16', '4x5', '1x1', '16x9'], tags: ['#JeffiCommerce', '#Ecommerce', '#Startup'] },
}

export function loadLibrary() {
  const all = []
  for (const [file, entries] of Object.entries(SERIES)) {
    for (const v of entries) {
      if (v.hold) continue
      const info = SERIES_INFO[v.series] || {}
      all.push(resolveI18n({
        theme: undefined,
        cta: DEFAULT_CTA,
        duration: 17,
        formats: info.formats || ['9x16', '4x5', '1x1'],
        hashtags: [],
        data: {},
        ...v,
        file,
      }))
    }
  }
  return all
}

export function byIds(videos, ids) {
  if (!ids || !ids.length) return videos
  const want = new Set(ids)
  return videos.filter(v => want.has(v.id))
}

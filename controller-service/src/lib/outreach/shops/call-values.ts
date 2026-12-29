import { hoursInEnglish } from './hours'
import type { ShopRow, ShopTrade } from './model'
import type { StartValues } from './start-form'

/** In English, whatever the shop speaks: the agent reads it. */
const CATEGORY: Record<ShopTrade, string> = {
  clothes: 'clothes shop', shoes: 'shoe and bag shop', jewellery: 'jewellery shop', beauty: 'cosmetics shop', gifts: 'gift and toy shop',
  home: 'furniture and home shop', food: 'food and sweets shop', grocery: 'grocery shop', electronics: 'electronics shop', hardware: 'hardware shop',
  books: 'book and stationery shop', sports: 'sports shop', music: 'music shop', baby: 'baby goods shop', pets: 'pet shop', garden: 'flower and garden shop', auto: 'vehicle parts shop',
}

const filled = (all: Record<string, string | null | undefined>): StartValues => Object.fromEntries(Object.entries(all).filter((e): e is [string, string] => !!e[1]))

/** A listed shop as the inputs of a call. The map's own link stays out: the workflows ask for one of Google Maps. */
export const callValues = (s: ShopRow): StartValues =>
  filled({
    business_name: s.name, phone: s.phone, category: CATEGORY[s.trade], city: s.city, address: s.address, language: s.language,
    hours: hoursInEnglish(s.hours), source: 'open_map',
  })

/** The same shop as the inputs of a mail. */
export const mailValues = (s: ShopRow): StartValues =>
  filled({
    business_name: s.name, email: s.email, category: CATEGORY[s.trade], city: s.city, country: s.country, region: s.region, found_on: 'openstreetmap.org', seen: s.seen?.note, shop: s.id,
  })

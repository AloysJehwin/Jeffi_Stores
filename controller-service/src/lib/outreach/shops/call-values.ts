import { hoursInEnglish } from './hours'
import type { ShopRow, ShopTrade } from './model'
import type { StartValues } from './start-form'

/** In English, whatever the shop speaks: the agent reads it. */
const CATEGORY: Record<ShopTrade, string> = {
  clothes: 'clothes shop', shoes: 'shoe and bag shop', jewellery: 'jewellery shop', beauty: 'cosmetics shop', gifts: 'gift and toy shop',
  home: 'furniture and home shop', food: 'food and sweets shop', grocery: 'grocery shop', electronics: 'electronics shop', hardware: 'hardware shop',
  books: 'book and stationery shop', sports: 'sports shop', music: 'music shop', baby: 'baby goods shop', pets: 'pet shop', garden: 'flower and garden shop', auto: 'vehicle parts shop',
}

/** A listed shop as the inputs of a call. The map's own link stays out: the workflows ask for one of Google Maps. */
export function callValues(s: ShopRow): StartValues {
  const all = {
    business_name: s.name, phone: s.phone, category: CATEGORY[s.trade], city: s.city, address: s.address, language: s.language,
    hours: hoursInEnglish(s.hours), source: 'open_map',
  }
  return Object.fromEntries(Object.entries(all).filter((e): e is [string, string] => !!e[1]))
}

// The states shops are searched in, by their ISO 3166-2 code as the open map carries it, with the language a shop owner
// there is most likely spoken to in. Client-safe.

export interface ShopRegion {
  code: string
  name: string
  language: string
}

const states = (country: string, language: string, list: string): ShopRegion[] =>
  list
    .split('|')
    .map(s => s.split(':'))
    .map(([code, name, own]) => ({ code: `${country}-${code}`, name, language: own ?? language }))
    .sort((a, b) => a.name.localeCompare(b.name))

export const SHOP_REGIONS: Readonly<Record<string, ShopRegion[]>> = {
  IN: states(
    'IN', 'hi',
    'AN:Andaman and Nicobar Islands|AP:Andhra Pradesh:te|AR:Arunachal Pradesh:en|AS:Assam:en|BR:Bihar|CH:Chandigarh|CG:Chhattisgarh|' +
      'DH:Dadra and Nagar Haveli and Daman and Diu:gu|DL:Delhi|GA:Goa:en|GJ:Gujarat:gu|HR:Haryana|HP:Himachal Pradesh|JK:Jammu and Kashmir|' +
      'JH:Jharkhand|KA:Karnataka:kn|KL:Kerala:ml|LA:Ladakh|LD:Lakshadweep:ml|MP:Madhya Pradesh|MH:Maharashtra:mr|MN:Manipur:en|ML:Meghalaya:en|' +
      'MZ:Mizoram:en|NL:Nagaland:en|OD:Odisha|PY:Puducherry:ta|PB:Punjab|RJ:Rajasthan|SK:Sikkim:en|TN:Tamil Nadu:ta|TS:Telangana:te|TR:Tripura:bn|' +
      'UP:Uttar Pradesh|UK:Uttarakhand|WB:West Bengal:bn'
  ),
  US: states(
    'US', 'en',
    'AL:Alabama|AK:Alaska|AZ:Arizona|AR:Arkansas|CA:California|CO:Colorado|CT:Connecticut|DE:Delaware|DC:District of Columbia|FL:Florida|GA:Georgia|' +
      'HI:Hawaii|ID:Idaho|IL:Illinois|IN:Indiana|IA:Iowa|KS:Kansas|KY:Kentucky|LA:Louisiana|ME:Maine|MD:Maryland|MA:Massachusetts|MI:Michigan|' +
      'MN:Minnesota|MS:Mississippi|MO:Missouri|MT:Montana|NE:Nebraska|NV:Nevada|NH:New Hampshire|NJ:New Jersey|NM:New Mexico|NY:New York|' +
      'NC:North Carolina|ND:North Dakota|OH:Ohio|OK:Oklahoma|OR:Oregon|PA:Pennsylvania|RI:Rhode Island|SC:South Carolina|SD:South Dakota|' +
      'TN:Tennessee|TX:Texas|UT:Utah|VT:Vermont|VA:Virginia|WA:Washington|WV:West Virginia|WI:Wisconsin|WY:Wyoming'
  ),
  AU: states('AU', 'en', 'ACT:Australian Capital Territory|NSW:New South Wales|NT:Northern Territory|QLD:Queensland|SA:South Australia|TAS:Tasmania|VIC:Victoria|WA:Western Australia'),
}

export const regionOf = (code: string): ShopRegion | null => SHOP_REGIONS[code.slice(0, 2)]?.find(r => r.code === code) ?? null

const SCRIPTS: [RegExp, string][] = [
  [/[\u0B80-\u0BFF]/, 'ta'], [/[\u0C00-\u0C7F]/, 'te'], [/[\u0C80-\u0CFF]/, 'kn'], [/[\u0D00-\u0D7F]/, 'ml'],
  [/[\u0980-\u09FF]/, 'bn'], [/[\u0A80-\u0AFF]/, 'gu'], [/[\u0900-\u097F]/, 'hi'],
]

/** The script on the shop's sign says more than its state: a Tamil sign in Bengaluru means Tamil. */
export function shopLanguage(name: string, region: ShopRegion): string {
  const script = SCRIPTS.find(([re]) => re.test(name))?.[1]
  // Hindi and Marathi share one script: the state decides.
  if (script === 'hi' && region.language === 'mr') return 'mr'
  return script ?? region.language
}

import type { LeftOut } from './brief'

// "Remove the address", "don't show our opening hours", "the address should not be shown": a detail they want off the
// site, which no section change reaches. Only a plain request counts: in doubt ("remove Sunday from the hours", "remove the
// address and write Anna Nagar", "should we remove the address?") it stays, and the words go on as an ordinary change.

const FILLER = 'the our my their your his her its this both full whole entire complete exact home house shop store business office street personal working opening open please kindly sir madam just now completely entirely altogether anymore anywhere too again so'.split(' ')
const DETAIL = '(?:address|location|hours|timings?)(?: (?:section|part|line|row|details?|info|information))?'
/** Other things on the page. They can't be taken off here: asked for beside a detail, they are an ordinary change. */
const PART = '(?:(?:phone|mobile|contact|whatsapp) numbers?|phone|mobile|whatsapp|e-?mail(?: id)?|instagram|facebook|maps?|photos?|pictures?|images?|videos?|gallery|logo|banner|buttons?|menu|form|headings?|headlines?|titles?|taglines?|text|fonts?|colou?rs?|themes?|background|services?|products?|items?|prices?|offers?|reviews?|ratings?|city|area|pin ?code|landmark|tamil|english|hindi|malayalam|telugu|kannada|marathi|bengali|gujarati|languages?)'
const THING = `(?:${DETAIL}|${PART}|contact|numbers?)`
/** Some of them as one: `clauses` joins "the address and the phone number" with a plus. */
const LIST = `(?<what>${THING}(?: \\+ ${THING})*)`
const JOINED = new RegExp(`\\b(${THING}),? (?:and|or|&|plus|as well as)(?: also)? (?=(?:(?:${FILLER.join('|')}) )*${THING}\\b)`, 'gi')
const SITE = '(?:web ?site|web ?page|site|page|preview|design|contact (?:section|page|part|details?|info))'
const at = (where: string) => `(?: (?:${where}) ${SITE}| online)?$`
const AT = at('from|on|off|in|of|at')
const SHOW = '(?:show|display|put|include|mention|list|add|write|publish|give|share)'
const SHOWN = '(?:shown?|displayed|display|visible|listed|included|mentioned|there|public)'
const GONE = `(?:removed|hidden|deleted|dropped|private|gone|off(?: ${SITE})?|left out|taken (?:off|out|down|away))`
const MUST_NOT = "(?:should|must|need|shall)(?: not| never|n'?t)"
const NOT_WANT = "(?:do not|don'?t|does not|doesn'?t|never|no longer) (?:want|need)"

// Each reads one clause without its filler; `lead` is what stands before the request.
const form = (words: string, end = AT) => new RegExp(`^(?<lead>.*? )??${words}${end}`)
const OFF = [
  form(`(?:remove|hide|delete|omit|drop|get rid of|leave (?:out|off)|take (?:off|out|down|away)|no need (?:for|of|to ${SHOW})|${MUST_NOT} ${SHOW}|${NOT_WANT} to ${SHOW}) ${LIST}`),
  form(`${NOT_WANT} ${LIST}(?: (?:to be )?${SHOWN})?`),
  form(`(?:take|leave) ${LIST} (?:off|out|down|away)(?: ${SITE})?`),
  form(`(?:wants?|wanted|needs?|likes?|keep|have|get|make) ${LIST} (?:to be )?${GONE}`),
  form(`${LIST} ${MUST_NOT} (?:be )?(?:${SHOWN}|on ${SITE})`),
  form(`${LIST} (?:should|must|needs? to|has to|have to) be ${GONE}`),
  form(`${LIST} (?:is |are )?not (?:needed|required|necessary)`),
  // Only with nothing before them: "you don't show the address" and "there is no address" are complaints.
  new RegExp(`^(?:do not|don'?t|never) ${SHOW} ${LIST}${AT}`),
  new RegExp(`^no ${LIST}(?: (?:needed|required|necessary))?$`),
]
/** "No address on the site" may be a complaint too, unless they say please. */
const NONE = new RegExp(`^no ${LIST}${AT}`)
const BACK = [form(`(?:show|display|put|include|mention|add|bring|restore|unhide|want|need)(?: back)? ${LIST}(?: back)?`, at('on|in|of|at|to'))]
const ALONE = new RegExp(`^${LIST}(?: back)?${AT}`)
/** "Don't hide the address", "why did you remove it", "if you remove it", "should we remove it". */
const DOUBT = /\b(?:not|never|no|nobody|without|cannot|why|who|if|unless|whether|before|did|(?:do|does|did|is|are|was|were|should|must|need|can|could|would|wo|have|has|ca)n'?t)\b|^(?:do|does|is|are|was|were|has|have|should|shall|may(?! be)|will(?! you)|would(?! you| like)) \w/

const NAMED: [LeftOut, RegExp][] = [['address', /\b(?:address|location)\b/i], ['hours', /\b(?:hours|timings?)\b/i]]
const named = (s: string) => NAMED.filter(([, name]) => name.test(s)).map(([k]) => k)
const ASKS = /(?<!\bthey )\b(?:make|change|add|put|show|use|move|write|replace|update|set|turn|give|remove|hide|delete)\b/i
const WRITES = '(?<!\\bthey )\\b(?:add|put|show|use|write|type|enter|give|set|say|include|mention|keep|leave|move|place|display|change|replace|update|make(?= it))\\b'
/** Something new: a number, a name ("Gandhi Road") or words to write. */
const GIVES = [/\d/, /\s(?!I\b)[A-Z][a-z]/, new RegExp(`\\binstead\\b|${WRITES}`, 'i')]
const ABOUT_IT = new RegExp(`${WRITES}.*\\b(?:it|them|one)\\b`, 'i')
const OF_PART = new RegExp(`\\b${PART}\\b`, 'i')

const clauses = (text: string) =>
  text
    .replace(/[’‘]/g, "'")
    .replace(/\bopen(?:ing)? (?:and|&|or|to) clos(?:e|ing)\b/gi, 'opening')
    .replace(/\b(?:opening|working) times?\b/gi, 'timings')
    .replace(JOINED, '$1 + ')
    .split(/[.,;!?&]|\b(?:and|but|then|also|because|since|until|or|as(?= (?:we|i|it|they|he|she|customers|people)\b))\b/i)
    .map(s => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
const bare = (clause: string) =>
  clause
    .toLowerCase()
    .replace(/\b(?:for now|at all|any more|as well)\b|^(?:ok|okay|yes|yeah|no(?= (?:do not|don'?t)\b))\b/g, '')
    .split(' ')
    .filter(w => w && !FILLER.includes(w.replace(/'s$/, '')))
    .join(' ')
/** What the first form that fits asks for; '' when none does. */
const found = (words: string, forms: RegExp[]) => forms.map(f => f.exec(words)?.groups).find(g => g && !DOUBT.test(g.lead ?? ''))?.what ?? ''

type Ask = 'off' | 'back'
const toGo = (words: string, clause: string) => found(words, /\bplease\b/i.test(clause) ? [...OFF, NONE] : OFF)
const ASKED: Record<Ask, (words: string, clause: string) => string> = { off: toGo, back: (words, clause) => (toGo(words, clause) ? '' : found(words, BACK)) }

/** The details a request asks it for, and what else it says. A thing named alone after one goes with it ("the hours too"). */
function read(text: string, ask: Ask): { said: LeftOut[]; rest: string[] } {
  const said: LeftOut[] = []
  const rest: string[] = []
  let on = false
  for (const clause of clauses(text)) {
    const words = bare(clause)
    const what = ASKED[ask](words, clause) || (on && ALONE.exec(words)?.groups?.what) || ''
    on = !!what
    if (!on) rest.push(clause.replaceAll(' + ', ' and '))
    for (const thing of on ? what.split(' + ') : []) {
      if (named(thing).length) said.push(...named(thing))
      else rest.push(`${ask === 'off' ? 'remove' : 'show'} the ${thing}`)
    }
  }
  return { said: [...new Set(said)], rest }
}

/** The details a request wants off the site; [] for any other change. */
export function takenOff(text: string): LeftOut[] {
  const { said, rest } = read(text, 'off')
  // What else they say may give another one ("write Anna Nagar"), or say where it goes instead.
  const given = rest.filter(s => GIVES.some(g => g.test(s)))
  if (given.some(s => ABOUT_IT.test(s) || !(named(s).length || OF_PART.test(s)))) return []
  return said.filter(k => !given.some(s => named(s).includes(k)))
}

/** The details a request wants shown (again). */
export const askedBack = (text: string): LeftOut[] => read(text, 'back').said

/** What such a request asks for besides: its other clauses that name a change; '' for none. */
export const besides = (text: string, ask: Ask): string => read(text, ask).rest.filter(s => s.split(' ').length >= 3 && ASKS.test(s)).join(', ')

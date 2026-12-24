import type { LeftOut } from './brief'

// "Remove the address", "don't show our opening hours", "the address should not be shown": a detail they want off the
// site, which no section change reaches. Only a plain request counts: in doubt ("remove Sunday from the hours", "no need
// to change the address") the detail stays, and the words go on as an ordinary change.

const FILLER = new Set('the our my their your his her its full whole entire complete exact home shop store business office street working opening open please kindly just now completely entirely altogether anymore too again so ok okay yes'.split(' '))
const DETAIL = '(?:address|location|hours|timings?|times?)(?: (?:section|part|line|row|details?|info|information))?'
/** Named beside a detail, these are to go with it, and we cannot take them off. */
const OTHER = /^(?:phone|mobile|contact|number|e-?mail|map|whatsapp|photos?|pictures?|logo|name|city|area|pin ?code|landmark|reviews?|ratings?|prices?|services?|menu|form)\b/
const SITE = '(?:this )?(?:web ?site|web ?page|site|page|preview|design)'
const AT = `(?: (?:from|on|off|in|of|at) ${SITE})?$`
const SHOW = '(?:show|display|put|include|mention|list|add|write|publish|give|share)'
const SHOWN = '(?:shown?|displayed|display|visible|listed|included|mentioned|there|public)'
const GONE = '(?:removed|hidden|deleted|dropped|private|gone|off|left out|taken (?:off|out|down|away))'
const MUST_NOT = "(?:should|must|need|shall)(?: not| never|n'?t)"
const NOT_WANT = "(?:do not|don'?t|does not|doesn'?t|never|no longer) (?:want|need)"

// Each reads one clause without its filler; `lead` is what stands before the request.
const form = (words: string) => new RegExp(`^(?<lead>.*? )??${words}${AT}`)
const OFF = [
  form(`(?:remove|hide|delete|omit|drop|leave (?:out|off)|take (?:off|out|down|away)|no need (?:for|to ${SHOW})|${MUST_NOT} ${SHOW}|${NOT_WANT} to ${SHOW}) ${DETAIL}`),
  form(`${NOT_WANT} ${DETAIL}(?: (?:to be )?${SHOWN})?`),
  form(`(?:take|leave) ${DETAIL} (?:off|out|down|away)(?: ${SITE})?`),
  form(`(?:wants?|wanted|needs?|likes?|keep|have|get) ${DETAIL} (?:to be )?${GONE}`),
  form(`${DETAIL} ${MUST_NOT} (?:be )?(?:${SHOWN}|on ${SITE})`),
  form(`${DETAIL} (?:should|must|needs? to|has to|have to) be ${GONE}`),
  form(`${DETAIL} (?:is |are )?not (?:needed|required|necessary)`),
]
/** Requests only with nothing before them: "you don't show the address" and "there is no address" are complaints. */
const ORDER = new RegExp(`^(?:(?:do not|don'?t|never) ${SHOW}|no) ${DETAIL}${AT}`)
const BACK = [form(`(?:show|display|put|include|mention|add|bring|restore|want|need)(?: back)? ${DETAIL}(?: back)?`)]
const ALONE = new RegExp(`^${DETAIL}(?: back)?${AT}`)
/** "Don't hide the address", "why did you remove it", "if you remove it". */
const DOUBT = /\b(?:not|never|no|without|cannot|why|who|if|unless|whether|did|(?:do|does|did|is|are|was|were|should|must|need|can|could|would|wo|have|has|ca)n'?t)\b/

const NAMED: [LeftOut, RegExp][] = [['address', /\b(?:address|location)\b/i], ['hours', /\b(?:hours|timings?|(?:opening|working) times?)\b/i]]
const ASKS = /\b(?:make|change|add|put|show|use|move|write|replace|update|set|turn|give|remove|hide|delete)\b/i
/** The rest gives another one, or says where it goes instead. */
const REPLACED = /\d|\b(?:instead|replace)\b|\b(?:add|put|show|use|write|give|keep|move|place|display)\b.*\b(?:it|them|one)\b/i

const clauses = (text: string) =>
  text
    .replace(/[’‘]/g, "'")
    .split(/[.,;!?&]|\b(?:and|but|then|also|because|since|until|or)\b/i)
    .map(s => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
const bare = (clause: string) =>
  clause
    .toLowerCase()
    .replace(/\b(?:for now|at all|any more|as well)\b/g, '')
    .split(' ')
    .filter(w => w && !FILLER.has(w.replace(/'s$/, '')))
    .join(' ')
const fits = (words: string, forms: RegExp[]) =>
  forms.some(f => {
    const m = f.exec(words)
    return !!m && !DOUBT.test(m.groups?.lead ?? '')
  })
const named = (said: string[]) => NAMED.filter(([, name]) => said.some(s => name.test(s))).map(([k]) => k)

type Ask = 'off' | 'back'
const WANTS: Record<Ask, (words: string) => boolean> = { off: w => ORDER.test(w) || fits(w, OFF), back: w => fits(w, BACK) }

/** The clauses that ask it, with a detail named alone after one ("the address and the hours"), and the others. */
function read(text: string, ask: Ask): { said: string[]; rest: string[] } {
  const said: string[] = []
  const rest: string[] = []
  let on = false
  for (const clause of clauses(text)) {
    const words = bare(clause)
    if (on && OTHER.test(words)) return { said: [], rest: [] }
    on = WANTS[ask](words) || (on && ALONE.test(words))
    ;(on ? said : rest).push(clause)
  }
  return { said, rest }
}

/** The details a request wants off the site; [] for any other change. */
export function takenOff(text: string): LeftOut[] {
  const { said, rest } = read(text, 'off')
  if (rest.some(s => REPLACED.test(s))) return []
  const kept = named(rest.filter(s => ASKS.test(s) || /\bkeep\b/i.test(s)))
  return named(said).filter(k => !kept.includes(k))
}

/** The details a request wants shown (again). */
export const askedBack = (text: string): LeftOut[] => named(read(text, 'back').said)

/** What such a request asks for besides: its other clauses that name a change; '' for none. */
export const besides = (text: string, ask: Ask): string => read(text, ask).rest.filter(s => s.split(' ').length >= 3 && ASKS.test(s)).join(', ')

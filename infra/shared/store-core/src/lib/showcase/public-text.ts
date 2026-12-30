// What a visitor reads says what the business is, never how its site came about. Two rules: a broad one for text a
// call or the AI wrote (the brief, the call's details, a call's wish), and a narrow one for every page as drawn, for
// a sentence that can only be a note about our job. Neither runs on what an owner typed when it is saved.

const SUBJECT = String.raw`(photos?|pictures?|pics|images?|logo|sections?|details|text|content)`
const SITE = String.raw`(preview|design|website|web ?site|web ?page|draft|demo site|sample site|site)`

// Only about the job: an approval of the preview, pictures still to come.
const NOTE = [
  new RegExp(String.raw`\bthe owner\b[^.!?।]{0,40}\b(approved|liked|okayed|accepted|confirmed|is happy with|was happy with)\b[^.!?।]{0,20}\bthe ${SITE}\b`, 'i'),
  /\b(approved|liked|okayed) the preview\b/i,
  /\b(photos?|pictures?|pics|images?)\b[^.!?।]{0,20}\bto be (added|uploaded)( soon| later| shortly)?\W*$/i,
  /\bmore (photos?|pictures?|pics|images?) will be (added|uploaded)( soon| later| shortly)?\W*$/i,
]

// Also what a call or the AI says of the job: what the owner asked for, the call itself.
const JOB = [
  ...NOTE,
  new RegExp(String.raw`\bthe (owner|caller|client)\b[^.!?।]{0,40}\b(approved|asked (for|us|to)|requested|agreed|chose|said)\b`, 'i'),
  /\byour (preview|draft|demo|new website|website|site|page) (is|are) (ready|live|done)\b/i,
  /\b(photos?|pictures?|images?|changes?) you (asked|wanted|requested)\b/i,
  new RegExp(String.raw`^\W*(the )?(owner|customer|client|caller) wants? (more |some |new )?${SUBJECT}\b`, 'i'),
  new RegExp(String.raw`\b(asked|requested)\b[^.!?।]{0,30}\b${SUBJECT}\b[^.!?।]{0,20}\b(on|for|in) the ${SITE}\b`, 'i'),
  new RegExp(String.raw`\b(asked|requested)\b[^.!?।]{0,20}\b(a|the) (website|web ?site|preview)\b`, 'i'),
  new RegExp(String.raw`\b(in|on) the (preview|draft)\b|\b(the|this) (preview|draft) (site|page|link|version)\b`, 'i'),
  /\b(on|during|after|before) (the|this|our) call\b|\b(sales|calling) call\b|\bcalling agent\b/i,
]

/** Whether one sentence speaks of the job rather than the business (broad: for call- and AI-written text). */
export const jobTalk = (sentence: string) => JOB.some(re => re.test(sentence))

/** Whether one sentence can only be a note about our job (narrow: on every page as drawn). */
export const jobNote = (sentence: string) => NOTE.some(re => re.test(sentence))

function without(text: string | null | undefined, drop: (s: string) => boolean): string {
  if (!text) return ''
  const sentences = (p: string) => p.split(/(?<=[.!?।])\s+/)
  // Untouched when nothing goes: a page drawn from it says exactly what it said.
  if (!text.split(/\n{2,}/).some(p => sentences(p).some(s => s.trim() && drop(s)))) return text
  return text
    .split(/\n{2,}/)
    .map(p => sentences(p).filter(s => s.trim() && !drop(s)).join(' ').trim())
    .filter(Boolean)
    .join('\n\n')
}

/** A call- or AI-written text without its sentences about the job; paragraphs kept, '' when nothing else is left. */
export const publicText = (text: string | null | undefined): string => without(text, jobTalk)

/** Any text as a page shows it: without a sentence that can only be a note about our job, else exactly as it is. */
export const publicNote = (text: string | null | undefined): string => without(text, jobNote)

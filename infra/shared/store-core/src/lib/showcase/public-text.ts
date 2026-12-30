// What a visitor reads says what the business is, never how its site came about: a call, a preview, an owner's wish
// or the state of the job. One rule for every path (the brief, the words, a change, the details, the page as drawn).

const JOB = [
  /\bthe (owner|customer|client|caller)\b[^.!?।]*\b(approved|asked|wants?|wanted|said|requested|would like|agreed|confirmed|chose)\b/i,
  /\b(approved|liked|confirmed|accepted) the (preview|design|site|website|page|draft|sample|demo)\b/i,
  /\b(the|a|this|our) (preview|draft|demo)\b/i,
  /\b(to be|should be|will be|needs? to be) (added|removed|changed|updated|replaced|uploaded)\b/i,
  /\b(asked|requested|wants?)\b[^.!?।]*\b(photos?|pictures?|images?|website|web ?site|web ?page|preview)\b/i,
  /\b(on|during|in|after|before) (the|this|our) call\b/i,
  /\b(sales|calling) (agent|team|call)\b/i,
]

/** Whether one sentence speaks of the job rather than the business. */
export const jobTalk = (sentence: string) => JOB.some(re => re.test(sentence))

/** The text without its sentences about the job; paragraphs kept, '' when nothing else is left. */
export function publicText(text: string | null | undefined): string {
  if (!text) return ''
  return text
    .split(/\n{2,}/)
    .map(p => p.split(/(?<=[.!?।])\s+/).filter(s => s.trim() && !jobTalk(s)).join(' ').trim())
    .filter(Boolean)
    .join('\n\n')
}

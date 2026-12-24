// Whether a greeting someone wrote says that the call is recorded. Nothing is recorded before the greeting, so prompt.ts
// adds our own notice when it does not. Said twice is better than not at all, so this is strict: "a quick call about your
// record" is no notice, nor is a shop called City Records.

const CALL = /\bcalls?\b|\bconversations?\b|\bline\b|कॉल|बातचीत|संभाषण|கால்|அழைப்பு|உரையாடல்|కాల్|సంభాషణ|ಕಾಲ್|ಕರೆ|ಸಂಭಾಷಣೆ|കോൾ|കോള്‍|സംഭാഷണ|কল|কথোপকথন|કૉલ|કોલ|વાતચીત/.source
const RECORD = /\brecord(?:ing)?|र[िे]क[ॉाो]र्ड\S*|ரெக்?கார்ட\S*|రికార్డ\S*|ರೆಕಾರ್ಡ\S*|റെക്കോ(?:ർ|ര്\u200d?)?ഡ\S*|রেকর্ড\S*|રેક[ોૉ]ર્ડ\S*/.source
// The verb right behind it that makes it "is being recorded".
const MADE =
  /हो|कर|किय|किए|की\s+जा|केल|ஆக|ஆயி|பண்|செய்|కావ|అవ|అయ|చేయ|చేస|ಆಗ|ಮಾಡ|ചെയ|ആക|ആവ|হ[তবচযয়]|কর|થ[ઈઇાવશ]|કર|(?:ho|hog[ai]|hou|kar|kar(?:te|enge|ne)|kiya|ki\s+ja|kela|hote|hobe|kora|thai)\b|aag|aak|pann|seyy|avv|avut|chest|cheyy|cheyt|maad/.source
const NOTICES = [
  /\b(?:calls?|conversations?|line)(?:\s+(?:may|might|will|would|can|could|is|are|be|being|gets?|getting|also|always|now|monitored|and|or))+\s+recorded\b/i,
  /\brecord(?:ing)?\s+(?:this|the|our|your|all|every)\s+(?:\w+\s+)?(?:calls?|conversations?|line)\b|\brecord\s+calls\b|\brecorded\s+(?:line|call|conversation)\b/i,
  // பதிவு is also a registration: only what is done to the call counts.
  new RegExp(`(?:${CALL})\\S*\\s+(?:\\S+\\s+){0,4}?(?:(?:${RECORD})[\\s-]+(?:${MADE})|பதிவு\\s+செய்யப்ப(?:டலாம்|டும்|டுகிற)|பதிவாக(?:லாம்|ும்))`, 'i'),
]

/** One sentence says that the call is, or may be, recorded. */
export const saysRecorded = (text: string): boolean => text.split(/[.!?।\n]+/).some(s => NOTICES.some(n => n.test(s)))

/** The same for a greeting with {{names}} in it: in its own words, so a shop called "Call Record World" is no notice. One that is a variable altogether is judged filled in. */
export function announcesRecording(template: string, filled: string): boolean {
  const own = template.replace(/\{\{[\s\S]*?\}\}/g, ' ').trim()
  return saysRecorded(filled) && (!own || saysRecorded(own))
}

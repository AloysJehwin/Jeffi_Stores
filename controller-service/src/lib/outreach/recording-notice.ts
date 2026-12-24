// Whether a greeting someone wrote says that the call is recorded. Nothing is recorded before the greeting, so prompt.ts
// adds our own notice when it does not; said twice is better than not at all, so this is strict.

const CALL = /\bcalls?\b|\bconversation|\bline\b|कॉल|बातचीत|संभाषण|கால்|அழைப்பு|உரையாடல்|కాల్|సంభాషణ|ಕಾಲ್|ಕರೆ|ಸಂಭಾಷಣೆ|കോൾ|കോള്‍|സംഭാഷണ|কল|কথোপকথন|કૉલ|કોલ|વાતચીત/i
// பதிவு alone is also a registration.
const RECORDED = /\brecord(?:ed|ing)?\b|रिकॉर्ड|रेकॉर्ड|ரெக்கார்ட்|ரெகார்ட்|பதிவு செய்யப்படலாம்|பதிவு செய்யப்படும்|பதிவு செய்யப்படுகிற|பதிவாகலாம்|பதிவாகும்|రికార్డ్|ರೆಕಾರ್ಡ್|റെക്കോർഡ്|റെക്കോഡ്|রেকর্ড|રેકોર્ડ|રેકૉર્ડ/i

/** One sentence names the call and says it is recorded. */
export const saysRecorded = (text: string): boolean => text.split(/[.!?।\n]+/).some(s => CALL.test(s) && RECORDED.test(s))

/** The same for a greeting with {{names}} in it: in its own words, so a shop called "Call Record World" is no notice. One that is a variable altogether is judged filled in. */
export function announcesRecording(template: string, filled: string): boolean {
  const own = template.replace(/\{\{[\s\S]*?\}\}/g, ' ').trim()
  return saysRecorded(filled) && (!own || saysRecorded(own))
}

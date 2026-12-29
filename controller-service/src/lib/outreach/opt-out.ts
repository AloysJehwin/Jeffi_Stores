const clean = (s: string) =>
  s.normalize('NFC').replace(/[​-‍﻿]/g, '').replace(/[’‘`]/g, "'").toLowerCase().replace(/\s+/g, ' ').trim()

// The whole message is one of these (Twilio's keywords and their equivalents).
const STOP_WORDS = [
  'stop', 'stopall', 'stop all', 'unsubscribe', 'cancel', 'end', 'quit', 'optout', 'opt out', 'opt-out',
  'बंद', 'बंद करो', 'बंद करें', 'band', 'band karo', 'stop karo', 'रुको',
  'நிறுத்து', 'நிறுத்தவும்', 'ఆపు', 'ఆపండి', 'ನಿಲ್ಲಿಸಿ', 'ನಿಲ್ಲಿಸು', 'നിർത്തുക', 'നിർത്തൂ',
  'थांबवा', 'थांबा', 'बंद करा', 'বন্ধ', 'বন্ধ করুন', 'বন্ধ করো', 'બંધ', 'બંધ કરો',
].map(clean)

// Anywhere in the message: asking us to stop messaging them.
const STOP_PHRASES = [
  'unsubscribe', "don't message", 'dont message', 'do not message', "don't text", 'do not text', 'stop messaging', 'stop sending',
  'stop texting', 'no more messages', "don't contact", 'dont contact', 'do not contact', 'remove my number', 'remove me from',
  'opt me out', "don't whatsapp", 'do not whatsapp', 'stop whatsapp',
  'मैसेज मत', 'मेसेज मत', 'संदेश मत', 'मैसेज न भेज', 'मैसेज बंद', 'मेसेज बंद', 'संदेश न भेज', 'संदेश बंद', 'परेशान मत',
  'message mat', 'msg mat', 'messages mat', 'message band karo', 'msg band karo', 'message na bhej', 'pareshan mat',
  'செய்தி அனுப்ப வேண்டாம்', 'மெசேஜ் அனுப்ப வேண்டாம்', 'மெசேஜ் வேண்டாம்', 'தொந்தரவு செய்ய வேண்டாம்',
  'మెసేజ్ చేయొద్దు', 'మెసేజ్ పంపవద్దు', 'సందేశాలు పంపవద్దు', 'మెసేజ్‌లు పంపవద్దు', 'ఇబ్బంది పెట్టవద్దు',
  'ಮೆಸೇಜ್ ಮಾಡಬೇಡಿ', 'ಮೆಸೇಜ್ ಕಳುಹಿಸಬೇಡಿ', 'ಸಂದೇಶ ಕಳುಹಿಸಬೇಡಿ', 'ತೊಂದರೆ ಕೊಡಬೇಡಿ',
  'മെസ്സേജ് അയക്കരുത്', 'മെസേജ് അയക്കരുത്', 'സന്ദേശം അയക്കരുത്', 'ശല്യപ്പെടുത്തരുത്',
  'मेसेज करू नका', 'मेसेज पाठवू नका', 'संदेश पाठवू नका', 'त्रास देऊ नका',
  'মেসেজ করবেন না', 'মেসেজ পাঠাবেন না', 'বার্তা পাঠাবেন না', 'বিরক্ত করবেন না',
  'મેસેજ ન કરો', 'મેસેજ ના કરો', 'સંદેશ ન મોકલો', 'મેસેજ ન મોકલો', 'હેરાન ન કરો',
].map(clean)

/** STOP / "don't message" / "unsubscribe" in any supported language. */
export function isOptOut(text: string): boolean {
  const t = clean(text)
  if (!t) return false
  const bare = t.replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, '')
  return STOP_WORDS.includes(bare) || STOP_PHRASES.some(p => t.includes(p))
}

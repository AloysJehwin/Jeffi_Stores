// What counts as the caller pushing back on talking to an AI (the reference's _AI_WORDS), as one regex source that
// JavaScript (new RegExp(src, 'i')) and Postgres (~*) read alike: no \b, short words bounded by [^a-z].
// Left out on purpose: bare "machine" and "computer", which shops that sell or repair them say about their business.

const LATIN = ['robot', 'recording', 'recorded', 'automatic', 'automated', 'real person', 'human', 'machine voice', 'computer voice', 'manushan illaya', 'aal illaya', 'aala pesa']
const BOUNDED = ['ai', 'a\\.i\\.', 'bot']
// robot, recording, AI in Devanagari (Hindi, Marathi), Bengali, Gujarati, Tamil, Telugu, Kannada and Malayalam.
const NATIVE = [
  'रोबोट', 'रिकॉर्डिंग', 'एआई', 'एआय',
  'রোবট', 'রেকর্ডিং', 'এআই',
  'રોબોટ', 'રેકોર્ડિંગ', 'એઆઈ',
  'ரோபோ', 'ரெக்கார்டிங்', 'ஏஐ',
  'రోబో', 'రికార్డింగ్', 'ఏఐ',
  'ರೋಬೋ', 'ರೆಕಾರ್ಡಿಂಗ್', 'ಎಐ',
  'റോബോ', 'റെക്കോർഡിംഗ്', 'എഐ',
]

export const AI_WORDS_SOURCE = [...LATIN, `(^|[^a-z])(${BOUNDED.join('|')})([^a-z]|$)`, ...NATIVE].join('|')

const AI_WORDS = new RegExp(AI_WORDS_SOURCE, 'i')

export const mentionsAi = (text: string | null | undefined): boolean => !!text && AI_WORDS.test(text)

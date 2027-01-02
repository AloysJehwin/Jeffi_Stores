// "Hi" needs no tools and no store data: the small model answers it from a few lines.

const HELLO =
  'hi+|hey+|hello+|hai|hiya|yo|good (?:morning|afternoon|evening|day)|namaste|namaskar(?:am)?|vanakkam|hola|buen(?:os días|as tardes|as noches)|ol[áa]|oi|bom dia|boa (?:tarde|noite)|bonjour|salut|bonsoir|hallo|moin|guten (?:morgen|tag|abend)|halo|selamat (?:pagi|siang|sore|malam)|' +
  'नमस्ते|नमस्कार|வணக்கம்|ஹாய்|నమస్కారం|నమస్తే|ನಮಸ್ಕಾರ|ನಮಸ್ತೆ|നമസ്കാരം|নমস্কার|নমস্তে|હેલો|નમસ્તે|નમસ્કાર|مرحبا|أهلا|السلام عليكم'
const GREETING = new RegExp(`^(?:${HELLO})(?:[\\s,]+(?:there|team|assistant|all))?[\\s!.,?\\p{Extended_Pictographic}]*$`, 'iu')

/** The whole message is a greeting. */
export const isGreeting = (text: string): boolean => text.length <= 40 && GREETING.test(text.trim())

export const GREETING_RULES =
  'The admin only said hello. Greet them back in their language in one short sentence, name in a few words the areas you can help with (only those they have access to) and ask what they would like to look at. Two sentences at most, no emojis, no facts about the store.'

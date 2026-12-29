// A reply that says no to the website, in the call languages, written or typed in Latin letters. Narrow on purpose: a
// whole reply that is only a no, or a phrase that can mean nothing else. "Remove my website's old photo", "don't show the
// phone", "நம்பர் போட வேண்டாம்" or "no interest on EMI" give details or wishes and are not a no; the AI reading of the
// answer catches the no's said in other ways.

const clean = (s: string) =>
  s.normalize('NFC').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/[’‘`]/g, "'").toLowerCase().replace(/\s+/g, ' ').trim()

// Said around a no, so "No thanks sir" is still only a no.
const POLITE = new Set(
  [
    'sir', 'madam', 'mam', "ma'am", 'bro', 'brother', 'please', 'pls', 'plz', 'kindly', 'thanks', 'thank', 'you', 'thanku', 'thankyou', 'ok', 'okay',
    'ji', 'bhai', 'bhaiya', 'didi', 'dada', 'tai', 'ben', 'anna', 'akka', 'chetta', 'chechi', 'andi', 'garu', 'saar', 'nandri', 'dhanyavad',
    'dhanyawad', 'shukriya', 'धन्यवाद', 'शुक्रिया', 'जी', 'सर', 'நன்றி', 'சார்', 'அண்ணா', 'அக்கா', 'ధన్యవాదాలు', 'సార్', 'ಧನ್ಯವಾದ', 'ಸರ್',
    'നന്ദി', 'സാർ', 'ধন্যবাদ', 'স্যার', 'આભાર', 'સર',
  ].map(clean)
)

// The whole reply, once the polite words and punctuation are off.
const NO_WORDS = new Set(
  [
    'no', 'nope', 'nah', 'no no', 'not interested', 'not needed', 'not required', 'no need', "don't want", 'dont want', 'do not want', "i don't want",
    'i dont want', 'we dont want', "we don't want", "don't need", 'dont need', 'do not need', 'remove', 'delete', 'remove it', 'delete it',
    'remove my website', 'remove the website', 'remove this website', 'remove my site', 'remove the site', 'remove my page', 'delete my website',
    'delete the website', 'delete this website', 'delete my site', 'take down my website', 'take my website down', 'take the website down',
    'take it down', "don't want the website", 'dont want the website', 'do not want the website', "don't want this website", "don't need the website",
    'नहीं', 'नही', 'ना', 'नहीं चाहिए', 'नही चाहिए', 'जरूरत नहीं', 'ज़रूरत नहीं', 'जरूरत नहीं है', 'ज़रूरत नहीं है', 'nahi', 'nahin', 'nhi', 'na',
    'nahi chahiye', 'nahin chahiye', 'nhi chahiye', 'nai chahiye', 'jarurat nahi', 'zarurat nahi', 'zaroorat nahi', 'jarurat nahi hai',
    'வேண்டாம்', 'வேணாம்', 'தேவையில்லை', 'தேவை இல்லை', 'இல்லை', 'vendam', 'vendaam', 'venam', 'venaam', 'vaendam', 'thevai illai',
    'thevaiyillai', 'thevaillai', 'illai',
    'వద్దు', 'అవసరం లేదు', 'లేదు', 'vaddu', 'oddu', 'avasaram ledu', 'ledu',
    'ಬೇಡ', 'ಬೇಡಾ', 'ಬೇಕಾಗಿಲ್ಲ', 'ಇಲ್ಲ', 'beda', 'bekagilla', 'illa',
    'വേണ്ട', 'ആവശ്യമില്ല', 'ഇല്ല', 'venda', 'vendaa', 'avashyamilla', 'aavashyamilla',
    'नको', 'नाही', 'गरज नाही', 'nako', 'garaj nahi', 'garaz nahi',
    'না', 'লাগবে না', 'দরকার নেই', 'চাই না', 'lagbe na', 'dorkar nei', 'dorkar nai', 'chai na',
    'ના', 'નથી જોઈતું', 'નથી જોઈતુ', 'જરૂર નથી', 'nathi joitu', 'jarur nathi', 'nai joitu',
  ].map(clean)
)

// Anywhere in the reply: they can only be a no to the website.
const NO_PHRASES = [
  'not interested', 'not intrested', "don't want a website", 'dont want a website', 'do not want a website', "don't want any website",
  "don't need a website", 'dont need a website', 'do not need a website', 'no website needed',
  'रुचि नहीं', 'दिलचस्पी नहीं', 'interested nahi', 'वेबसाइट नहीं चाहिए', 'वेबसाइट नही चाहिए', 'website nahi chahiye', 'website nahin chahiye',
  'விருப்பம் இல்லை', 'ஆர்வம் இல்லை', 'interested illa', 'interested illai', 'வெப்சைட் வேண்டாம்', 'வெப்சைட் வேணாம்', 'இணையதளம் வேண்டாம்',
  'website vendam', 'website venam', 'website venaam', 'website vendaam',
  'ఆసక్తి లేదు', 'interested ledu', 'వెబ్‌సైట్ వద్దు', 'వెబ్సైట్ వద్దు', 'website vaddu',
  'ಆಸಕ್ತಿ ಇಲ್ಲ', 'ವೆಬ್‌ಸೈಟ್ ಬೇಡ', 'ವೆಬ್ಸೈಟ್ ಬೇಡ', 'website beda',
  'താൽപ്പര്യമില്ല', 'താല്പര്യമില്ല', 'താൽപര്യമില്ല', 'വെബ്സൈറ്റ് വേണ്ട', 'website venda',
  'मला रस नाही', 'आम्हाला रस नाही', 'वेबसाइट नको', 'website nako',
  'আগ্রহ নেই', 'ওয়েবসাইট লাগবে না', 'ওয়েবসাইট চাই না', 'website lagbe na', 'website chai na',
  'મને રસ નથી', 'અમને રસ નથી', 'વેબસાઇટ નથી જોઈતી', 'વેબસાઇટ ન જોઈએ', 'website nathi joiti', 'website nathi joitu',
].map(clean)

/** True when the reply says no to the website ("not interested", "vendam", "please remove it"), in any call language. */
export function saidNo(text: string): boolean {
  const t = clean(text)
  if (!t) return false
  if (NO_PHRASES.some(p => t.includes(p))) return true
  const words = t.replace(/[^\p{L}\p{M}\p{N}' ]+/gu, ' ').split(' ').filter(Boolean)
  while (words.length && POLITE.has(words[0])) words.shift()
  while (words.length && POLITE.has(words[words.length - 1])) words.pop()
  return words.length > 0 && NO_WORDS.has(words.join(' '))
}

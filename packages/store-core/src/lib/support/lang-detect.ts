// Which language a chat message is in, from its script and, for Latin script, from common romanised words. Cheap and
// pure: the translation engines only run when this says the reader cannot read the text. No server imports: the
// inbox runs it in the browser too.

export type TextKind = 'empty' | 'english' | 'native' | 'romanised' | 'mixed'
export interface TextClass {
  kind: TextKind
  /** Support language code; 'en' for English. Null for text with no letters. */
  lang: string | null
}

const SCRIPTS: Array<[RegExp, string]> = [
  [/[஀-௿]/g, 'ta'],
  [/[ఀ-౿]/g, 'te'],
  [/[ಀ-೿]/g, 'kn'],
  [/[ഀ-ൿ]/g, 'ml'],
  [/[ঀ-৿]/g, 'bn'],
  [/[઀-૿]/g, 'gu'],
  [/[਀-੿]/g, 'pa'],
  [/[଀-୿]/g, 'or'],
  [/[؀-ۿ]/g, 'ur'],
  [/[ऀ-ॿ]/g, 'hi'],
]

// Romanised words that are rarely English. Names and forms of address (anna, akka, bhai, amma) are left out on purpose.
const WORDS: Record<string, string> = {
  hi: 'hai hain nahi nahin kya kab kaise kaisa kaisi mera meri mere mujhe mujhko aap aapka aapki aapko kaun kyun kyu haan chahiye bhejo bhej bhejna karo karna karenge kitna kitne kitni abhi wala wali theek thik accha achha acha paisa paise mein kahan kal aaj aayega aayegi milega milegi hoga hogi tha thi dena dijiye batao bataiye shukriya dhanyavad',
  ta: 'vanakkam nandri enna epdi eppadi ennaku enakku venum vendam illa illai irukku irukkum sollunga solla panna pannunga pannuren anuppunga eppo epo enga inga anga romba nalla seri ungal unga ennoda ungaluku vaanga vanga poiduchu vandhuruchu kidaikuma evlo evvalavu theriyum theriyala kudunga venumnu aagum',
  te: 'namaskaram ela ekkada enti cheppandi kavali ledu undi unnaru pampandi ippudu chala bagundi meeru naku nenu ravali enduku entha dhanyavadalu avunu',
  kn: 'namaskara hegiddira yaavaga beku illa idhe nimma nanage nanna kalisi estu yelli aagide chennagide dhanyavadagalu maadi',
  ml: 'entha evide venam venda undu ayakku ethra njan ente ningal nanni sheriyanu kittiyilla cheyyam parayu',
  bn: 'kemon achen ache amar apnar ami tumi kothay koto lagbe pathan dhonnobad bhalo kobe hobe koren',
  mr: 'kay kasa kasaa majha majhi mala tumhi tumcha pahije aahe ahe kuthe kiti dhanyavad pathva kadhi zala kela',
  gu: 'kem cho chho mane tamaru tamne joiye nathi kyare ketla aavjo aapo mokli kyan',
}
const MARKERS = new Map<string, string[]>()
for (const [lang, words] of Object.entries(WORDS)) for (const w of new Set(words.split(' '))) MARKERS.set(w, [...(MARKERS.get(w) ?? []), lang])

// Words of the shop languages written in Latin letters that English rarely uses. Read only for a store whose own language
// is one of them (`source`): their script can't tell them from English.
const LATIN_WORDS: Record<string, string> = {
  de: 'und ist nicht ich sie wir bitte danke hallo guten tag meine meiner mein ihre ihr wann wo wie warum noch schon bestellung lieferung paket rechnung zahlung rücksendung gibt habe haben kann können möchte würde leider sehr gerne heute morgen keine kein auch aber oder',
  fr: 'bonjour merci je vous nous est sont pas mon ma mes votre vos quand comment pourquoi où commande livraison colis facture paiement remboursement retour avec pour dans sur aujourd demain encore déjà bien très oui non mais être avoir',
  es: 'hola gracias yo usted nosotros es está están no mi mis su sus cuándo cómo dónde por qué pedido entrega envío paquete factura pago reembolso devolución con para pero también hoy mañana todavía ya muy sí quiero puedo tengo',
  pt: 'olá obrigado obrigada eu você vocês nós é está estão não meu minha meus sua seu quando como onde porque pedido entrega envio pacote fatura pagamento reembolso devolução com para mas também hoje amanhã ainda já muito sim quero posso tenho',
  id: 'halo terima kasih saya anda kami tidak belum sudah apa kapan bagaimana mana kenapa pesanan pengiriman paket faktur pembayaran pengembalian dengan untuk tetapi juga hari ini besok masih sangat ya bisa mau ada',
}
const LATIN_MARKERS = Object.fromEntries(Object.entries(LATIN_WORDS).map(([lang, words]) => [lang, new Set(words.split(' '))]))

const ENGLISH = new Set(
  'the is are was were to of and a an in on for i you my me we our your please thanks thank order orders when will can could how what where why do does did have has not with it this that hello hi ok okay yes no delivery price deliver payment paid pay refund return product item size colour color cod cash details address number need want send sent get got there here today tomorrow again also but or if so just very much good great'.split(' ')
)

const tokens = (text: string) => text.toLowerCase().match(/[a-z]+/g) ?? []

/**
 * Pure: native script wins; Latin text tips into romanised Indic on marker words, and into mixed when English-heavy.
 * `source`, the store's own language: in a store that writes in Latin letters (German, French...) Latin text reads as
 * that language unless English words outweigh its own; in an Arabic store Arabic letters read as Arabic, not Urdu.
 * Without it, as always.
 */
export function classifyText(raw: string, source?: string | null): TextClass {
  const text = raw.replace(/https?:\/\/\S+/g, ' ').replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, ' ')
  const native = SCRIPTS.map(([re, lang]) => [lang, text.match(re)?.length ?? 0] as const).sort((a, b) => b[1] - a[1])[0]
  const words = tokens(text)
  if (native[1] > 0) {
    const latin = words.join('').length
    const lang = native[0] === 'ur' && source === 'ar' ? 'ar' : native[0]
    // Native text with English words in it: a customer who mixes the two.
    return { kind: words.length >= 2 && latin >= native[1] * 0.3 ? 'mixed' : 'native', lang }
  }
  if (!words.length) return { kind: 'empty', lang: null }
  const own = source ? LATIN_MARKERS[source] : undefined
  if (own) {
    const all = text.toLowerCase().match(/\p{L}+/gu) ?? []
    const mine = all.filter(w => own.has(w)).length
    const english = all.filter(w => ENGLISH.has(w) && !own.has(w)).length
    return english > mine ? { kind: 'english', lang: 'en' } : { kind: 'native', lang: source! }
  }
  const score = new Map<string, number>()
  let english = 0
  for (const w of words) {
    const langs = MARKERS.get(w)
    if (langs) for (const l of langs) score.set(l, (score.get(l) ?? 0) + 1)
    else if (ENGLISH.has(w)) english++
  }
  const [lang, hits] = [...score.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['en', 0]
  // One marker word settles it only in a very short message ("vanakkam", "nahi chahiye").
  if (hits === 0 || (hits < 2 && !(words.length <= 4 && hits / words.length >= 0.34))) return { kind: 'english', lang: 'en' }
  return { kind: english / words.length >= 0.34 ? 'mixed' : 'romanised', lang }
}

/** Whether a reader of `viewer` needs this text translated: never plain English for an English reader. */
export function needsTranslation(text: string, viewer: string, cls: TextClass = classifyText(text)): boolean {
  if (cls.kind === 'empty') return false
  if (cls.kind === 'english') return viewer !== 'en'
  if (cls.kind === 'native') return !(cls.lang === viewer || (cls.lang === 'hi' && viewer === 'mr'))
  return true
}

/**
 * The language to write back in: the one the customer's recent messages mostly use, newest counting most. English only
 * when nothing else shows; `fallback` (the chat's saved language) when there are no messages.
 */
export function customerLanguage(texts: readonly string[], fallback: string | null | undefined, source?: string | null): string {
  const score = new Map<string, number>()
  let english = false
  texts.forEach((t, i) => {
    const c = classifyText(t, source)
    if (c.kind === 'english') english = true
    if (c.kind === 'empty' || c.kind === 'english' || !c.lang) return
    score.set(c.lang, (score.get(c.lang) ?? 0) + 1 + i / Math.max(1, texts.length))
  })
  const best = [...score.entries()].sort((a, b) => b[1] - a[1])[0]
  return best?.[0] ?? (english ? 'en' : fallback || 'en')
}

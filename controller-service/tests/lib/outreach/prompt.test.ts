import { describe, it, expect } from 'vitest'
import {
  LINES,
  PERSONA_NAMES,
  PERSONA_RULE,
  SCRIPT_VERSION,
  asLanguage,
  greeting,
  helloAt,
  istStamp,
  knownLines,
  shopperGreeting,
  spokenTime,
  withRecordingNotice,
} from '@controller/lib/outreach/prompt'
import { announcesRecording, saysRecorded } from '@controller/lib/outreach/recording-notice'
import { LANGUAGES } from '@controller/lib/outreach/types'

describe('the showcase-offer script', () => {
  it('has a versioned script and every line in all nine languages', () => {
    expect(SCRIPT_VERSION).toMatch(/^showcase-offer\/\d{4}-\d{2}-\d{2}\.\d+$/)
    const keys = Object.keys(LINES.en).sort()
    for (const l of LANGUAGES) {
      expect(Object.keys(LINES[l]).sort(), l).toEqual(keys)
      expect(PERSONA_NAMES[l], l).toBeTruthy()
      for (const [k, v] of Object.entries(LINES[l])) {
        const s = k === 'greeting' || k === 'opening' ? LINES[l][k]('Priya', { business: 'Ravi Stores', owner: 'Ravi' }) : typeof v === 'function' ? (v as (x: string) => string)('Priya') : v
        expect(String(s).trim().length, `${l}.${k}`).toBeGreaterThan(5)
      }
    }
  })

  it('the greeting carries the persona name, the business and the recording notice', () => {
    const g = greeting({ language: 'en', personaName: 'Priya', business: 'Ravi Stores', owner: 'Ravi', continuing: false })
    expect(g).toContain('Priya')
    expect(g).toContain('Ravi Stores')
    expect(g).toContain('this call is being recorded')
    for (const l of LANGUAGES) {
      expect(greeting({ language: l, personaName: 'X', business: 'Biz', continuing: false }), l).toContain('Biz')
      expect(greeting({ language: l, personaName: 'X', business: 'Biz', continuing: true }), l).toContain('Jeffi Stores')
    }
  })

  it('greets a lead without a name, or with the owner\'s only', () => {
    for (const l of LANGUAGES) {
      const g = greeting({ language: l, personaName: 'Priya', business: '', continuing: false })
      const o = greeting({ language: l, personaName: 'Priya', business: '', owner: 'Ravi', continuing: false })
      for (const s of [g, o]) {
        expect(s, l).toContain('Jeffi Stores')
        expect(s, l).toMatch(/record/i)
        expect(s, l).not.toMatch(/[{}]|\s-/)
      }
      expect(o, l).toContain('Ravi')
      expect(g, l).toMatch(/^Hello! /)
    }
  })

  // The opening hopes they are well in passing and never waits on "how are you?": it ends on the recording notice.
  const HOPE: Record<string, string> = { en: "hope you're doing well", hi: 'उम्मीद है सब बढ़िया चल रहा है', ta: 'நல்லா இருப்பீங்கன்னு நினைக்கிறேன்', te: 'బాగున్నారని అనుకుంటున్నా', kn: 'ಚೆನ್ನಾಗಿದೀರಾ ಅಂದ್ಕೋತೀನಿ', ml: 'സുഖമാണെന്ന് വിചാരിക്കുന്നു', mr: 'सगळं मजेत असेल अशी आशा आहे', bn: 'আশা করি ভালো আছেন', gu: 'આશા છે તમે મજામાં હશો' }
  it('says "hope you are well" in the same breath and asks no question after the recording notice, in every language', () => {
    for (const l of LANGUAGES) {
      const all = [{}, { owner: 'Ravi' }, { business: 'Biz' }, { business: 'Biz', owner: 'Ravi' }].map(w => greeting({ language: l, personaName: 'Priya', business: '', continuing: false, ...w }))
      for (const g of all) {
        expect(g, l).toContain(HOPE[l])
        expect(g.trim(), l).not.toMatch(/[?？]$/)
        expect(g, l).not.toMatch(/how are you|எப்படி இருக்கீங்க|कैसे हैं/i)
      }
    }
  })

  it('says good morning, afternoon or evening by the time in India, in every language', () => {
    const at = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 24, h, m) - 330 * 60_000)
    for (const l of LANGUAGES) {
      expect(helloAt(l, at(9, 30)), l).toBe('Good morning')
      expect(helloAt(l, at(11, 59)), l).toBe('Good morning')
      expect(helloAt(l, at(12)), l).toBe('Good afternoon')
      expect(helloAt(l, at(16, 59)), l).toBe('Good afternoon')
      expect(helloAt(l, at(17)), l).toBe('Good evening')
      expect(helloAt(l, at(20, 30)), l).toBe('Good evening')
      expect(shopperGreeting({ language: l, personaName: 'Kavya', store: 'Biz', name: null, continuing: false, now: at(18) }), l).toContain('Good evening')
    }
  })

  it('keeps the everyday English words: no formal hello or thank you in any line', () => {
    const FORMAL = /வணக்கம்|நன்றி|नमस्कार|नमस्ते|धन्यवाद|నమస్కారం|ధన్యవాద|ನಮಸ್ಕಾರ|ಧನ್ಯವಾದ|നമസ്കാരം|നന്ദി|নমস্কার|ধন্যবাদ|નમસ્તે|નમસ્કાર|આભાર/
    for (const l of LANGUAGES) {
      for (const [k, v] of Object.entries(LINES[l])) {
        const s = k === 'greeting' || k === 'opening' ? LINES[l][k]('X', { business: 'B', owner: 'O' }) : typeof v === 'function' ? (v as (x: string) => string)('X') : v
        expect(String(s), `${l}.${k}`).not.toMatch(FORMAL)
      }
    }
    expect(LINES.ta.handedOff).toContain('Thank you')
  })

  it('the offer opens in one breath: name, persona, recording notice, the reason and one question at the end', () => {
    for (const l of LANGUAGES) {
      const variants = {
        owner: greeting({ language: l, personaName: 'Priya', business: 'Biz', owner: 'Ravi', continuing: false, opening: true }),
        business: greeting({ language: l, personaName: 'Priya', business: 'Biz', continuing: false, opening: true }),
        name: greeting({ language: l, personaName: 'Priya', business: '', owner: 'Ravi', continuing: false, opening: true }),
        nobody: greeting({ language: l, personaName: 'Priya', business: '', continuing: false, opening: true }),
        sent: greeting({ language: l, personaName: 'Priya', business: 'Biz', continuing: false, opening: true, sent: true }),
      }
      for (const [k, g] of Object.entries(variants)) {
        expect(g, `${l}.${k}`).toContain('Priya')
        expect(g, `${l}.${k}`).toContain('Jeffi Stores')
        expect(saysRecorded(g), `${l}.${k}`).toBe(true)
        expect(g, `${l}.${k}`).not.toMatch(/[{}]|\s-/)
        // One question, and it is the last thing said: nothing waits on "how are you".
        expect(g.match(/\?/g)?.length, `${l}.${k}`).toBe(1)
        expect(g.trim().endsWith('?'), `${l}.${k}`).toBe(true)
      }
      for (const k of ['owner', 'business', 'sent'] as const) expect(variants[k], `${l}.${k}`).toContain('Biz')
      for (const k of ['owner', 'name'] as const) expect(variants[k], `${l}.${k}`).toContain('Ravi')
      // The offer's question is the WhatsApp link; with the link out already it asks about the site instead.
      expect(variants.business, l).toContain('WhatsApp')
      expect(variants.business, l).not.toBe(variants.sent)
      expect(greeting({ language: l, personaName: 'Priya', business: 'Biz', continuing: false }), l).not.toBe(variants.business)
    }
  })

  it('a call back, a caller and a dropped call keep their own first line, offer or not', () => {
    for (const l of LANGUAGES) {
      expect(greeting({ language: l, personaName: 'Priya', business: 'Biz', continuing: true, opening: true }), l).toBe(LINES[l].greetingAgain('Priya'))
      expect(greeting({ language: l, personaName: 'Priya', business: 'Biz', continuing: false, called: true, opening: true }), l).toBe(LINES[l].greetingCalled('Priya'))
      const cut = greeting({ language: l, personaName: 'Priya', business: 'Biz', continuing: true, opening: true, cutOff: true })
      expect(cut, l).toBe(LINES[l].openingCutOff('Priya'))
      expect(saysRecorded(cut), l).toBe(true)
      expect(cut.trim().endsWith('?'), l).toBe(true)
    }
  })

  it('a caller who rang us is thanked for calling, with the recording notice', () => {
    for (const l of LANGUAGES) {
      const g = greeting({ language: l, personaName: 'Priya', business: 'Biz', continuing: true, called: true })
      expect(g, l).toBe(LINES[l].greetingCalled('Priya'))
      expect(g, l).toMatch(/record/i)
      expect(g, l).toContain('Jeffi Stores')
    }
  })

  it("adds the recording notice to an agent's own greeting, before its question, and only when it has none", () => {
    const notice = 'Just so you know, this call is being recorded.'
    expect(withRecordingNotice('Hi, Priya here. Is this Ravi Stores?', 'en')).toBe(`Hi, Priya here. ${notice} Is this Ravi Stores?`)
    expect(withRecordingNotice('Hi, Priya here.', 'en')).toBe(`Hi, Priya here. ${notice}`)
    expect(withRecordingNotice(`Hi. ${notice} Is this Ravi?`, 'en')).toBe(`Hi. ${notice} Is this Ravi?`)
    expect(withRecordingNotice('Hi, इस कॉल को रिकॉर्ड किया जा सकता है।', 'hi')).toBe('Hi, इस कॉल को रिकॉर्ड किया जा सकता है।')
    for (const l of LANGUAGES) {
      expect(withRecordingNotice('Hello.', l), l).toMatch(/record/i)
      // our own greetings already carry it
      const own = greeting({ language: l, personaName: 'X', business: 'B', continuing: false })
      expect(withRecordingNotice(own, l), l).toBe(own)
    }
    expect(withRecordingNotice('  ', 'en')).toBe('')
  })

  it('takes only a sentence that says the call is recorded for the notice, in every language', () => {
    const notice = 'Just so you know, this call is being recorded.'
    expect(withRecordingNotice('Hi, Priya here. Is this City Records?', 'en')).toBe(`Hi, Priya here. ${notice} Is this City Records?`)
    for (const t of [
      'உங்கள் பதிவு பற்றி பேசலாமா?',
      'உங்கள் பதிவு பற்றி call பண்றேன்.',
      'This is Priya, calling City Record Shop.',
      'Hi, this is a quick call about your record with us.',
      'A quick call, as your shop is recorded as closed.',
      'आपका business record करने के लिए call कर रही हूँ।',
      'તમારા record થી call કરું છું.',
      // It says "no", asks, or something of theirs is noted on the call.
      'Hi Ravi, this is not a recorded call.',
      "Don't worry, we are not recording this call.",
      'Do you record your calls with customers?',
      'We help shops record calls from customers.',
      'I am calling about your recorded call with our team yesterday.',
      'यह कॉल रिकॉर्ड नहीं हो रही है।',
      'இந்த call record ஆகாது.',
      'ఈ కాల్ రికార్డ్ అవ్వదు.',
      'हा कॉल रेकॉर्ड होत नाही.',
      'இந்த call-ல உங்க details record பண்ணலாமா?',
    ])
      expect(withRecordingNotice(t, 'ta'), t).toMatch(/call record ஆகுது/)
    for (const t of [
      'I am on a recorded line.',
      "We're recording this call.",
      'We may record the call.',
      'This is a recorded call.',
      'Your call may be monitored or recorded.',
      'यह call quality के लिए record की जा रही है।',
      'இந்த அழைப்பு பதிவு செய்யப்படலாம்.',
      'ఈ కాల్ రికార్డ్ అవ్వవచ్చు.',
      'ಈ ಕರೆ ರೆಕಾರ್ಡ್ ಆಗುತ್ತದೆ.',
      'ഈ കോൾ റെക്കോർഡ് ചെയ്യപ്പെടാം.',
      'हा कॉल रेकॉर्ड केला जाईल.',
      'এই কলটি রেকর্ড করা হচ্ছে।',
      'આ કૉલ રેકોર્ડ કરવામાં આવશે.',
    ])
      expect(withRecordingNotice(t, 'ta'), t).toBe(t)
  })

  it('looks for the notice in the greeting as it was written, before names are filled in', () => {
    expect(announcesRecording('Hi, a quick call: is this {{lead.name}}?', 'Hi, a quick call: is this Record World?')).toBe(false)
    expect(announcesRecording('Hi {{lead.name}}, this call may be recorded.', 'Hi Ravi, this call may be recorded.')).toBe(true)
    // Cut off by the length limit, or the whole greeting a variable: what is really said decides.
    expect(announcesRecording('{{lead.about}} This call may be recorded.', 'We make boxes, tins and')).toBe(false)
    expect(announcesRecording('{{vars.greeting}}', 'Hi, this call may be recorded.')).toBe(true)
  })

  it('keeps the persona rule word for word (the skill renderer puts it in every voice prompt)', () => {
    expect(PERSONA_RULE).toContain("if sincerely asked it says truthfully that it is Jeffi Stores' AI assistant, and it never claims to be human")
    expect(PERSONA_RULE).toContain('announces recording')
    for (const l of LANGUAGES) expect(LINES[l].aiAnswer, l).toContain('Jeffi Stores')
  })

  it('istStamp is a full IST date and time; knownLines lists what is known', () => {
    expect(istStamp(new Date('2026-11-25T06:00:00Z'))).toMatch(/Wednesday.*2026.*11:30/i)
    expect(knownLines({})).toEqual([])
    expect(knownLines({ whatTheyDo: 'Sweets', highlights: ['a', 'b'], contact: { phone: '1', email: 'e' } })).toEqual(['- What they do: Sweets', '- Highlights: a; b', '- Contact for the site: 1, e'])
  })

  it('asLanguage and spokenTime', () => {
    expect(asLanguage('hi-IN')).toBe('hi')
    expect(asLanguage('fr')).toBe('en')
    expect(asLanguage(undefined)).toBe('en')
    const t = spokenTime(new Date('2026-11-25T11:30:00Z'))
    expect(t).toMatch(/Wednesday/)
    expect(t).toMatch(/\b5\spm/i)
    expect(spokenTime(new Date('2026-11-25T11:45:00Z'))).toMatch(/5:15\spm/i)
  })
})

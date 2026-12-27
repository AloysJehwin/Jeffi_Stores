"""The short words of reactions.py, and what calls for each: nobody says "okay" to a price question, or "oh" to a request."""

from __future__ import annotations

import re
from functools import lru_cache
from typing import NamedTuple


class Words(NamedTuple):
    """By what they said. None of them asks something back ("really?"): the caller would answer into the reply."""

    agreed: tuple[str, ...]  # a yes, a wish, "I'll look at it"
    told: tuple[str, ...]  # anything else they told
    cost: tuple[str, ...]  # asked what it costs, or how that works
    asked: tuple[str, ...]  # any other question: a sound of thinking, no yes and no no
    lead: tuple[str, ...]  # "tell me, what is it about?", once: the way into an offer
    well: tuple[str, ...]  # "how are you?", once: the answer itself


# Long enough to run into the answer, which is there about a second after they have finished. A single "ம்ம்," or "जी," with a
# silence behind it is what gave the machine away: a listening model took these over such words in about nine of ten pairs,
# and in Hindi took no word at all over a bare "जी," (2026-12-27). Only a yes-or-no question gets a hum.
WORDS: dict[str, Words] = {
    "en": Words(("Okay, sure,", "Yeah, okay,"), ("Oh, okay,", "Ah okay okay,"),
                ("So basically,", "See basically,"), ("Hmm,",), ("So,",), ("I'm good,",)),
    "hi": Words(("ठीक है जी,", "जी, ठीक है,"), ("अच्छा जी,", "अच्छा अच्छा,", "ओ अच्छा,"),
                ("जी देखिए,", "देखिए, ऐसा है,"), ("हम्म,",), ("जी, बात ये है,",), ("बढ़िया जी,",)),
    "ta": Words(("ஓகேங்க,", "ஆங், சரிங்க,"), ("ஓ சரிங்க,", "ஆங், சரி சரி,", "ம்ம் சரிங்க,"),
                ("அது வந்துங்க,", "அது என்னன்னா,"), ("ம்ம்,",), ("ஒண்ணுமில்லங்க,",), ("நல்லா இருக்கேங்க,",)),
    "te": Words(("సరేనండి,", "ఓకే అండి,"), ("ఓ, సరేనండి,", "సరే సరే అండి,", "ఆహా,"),
                ("అంటే అండి,", "అదేంటంటే అండి,"), ("మ్మ్,",), ("ఏం లేదండి,",), ("బాగున్నానండి,",)),
    "kn": Words(("ಸರಿ ಸರಿ,", "ಆಯ್ತು ಆಯ್ತು,"), ("ಓ, ಸರಿ ಸರಿ,", "ಹಾ, ಸರಿ ಸರಿ,"),
                ("ಅದೇನಂದ್ರೆ,", "ಅದು ಏನಂದ್ರೆ,"), ("ಮ್ಮ್,",), ("ಏನಿಲ್ಲ,",), ("ಚೆನ್ನಾಗಿದ್ದೀನಿ,",)),
    "ml": Words(("ശരി ശരി,", "ആ, ശരി,"), ("ഓ, അത് ശരി,", "ആ, ശരി ശരി,", "ഓ, ശരി ശരി,"),
                ("അതിപ്പോ,", "അത് പിന്നെ,"), ("അത് പിന്നെ,", "മ്മ്,"), ("ഒന്നുമില്ല,",), ("സുഖം തന്നെ,",)),
    "mr": Words(("हो, चालेल,", "हो, ठीक आहे,"), ("अच्छा अच्छा,", "अच्छा, बरं,", "बरं बरं,"),
                ("म्हणजे बघा,", "त्याचं काय आहे,"), ("हम्म,",), ("काही नाही,",), ("मी मस्त,",)),
    "bn": Words(("আচ্ছা আচ্ছা,", "হ্যাঁ, ঠিক আছে,"), ("ও আচ্ছা,", "আচ্ছা আচ্ছা,"),
                ("আসলে ব্যাপারটা হলো,", "মানে আসলে,"), ("হুম,",), ("তেমন কিছু না,",), ("ভালো আছি,",)),
    "gu": Words(("હા, બરાબર,", "હા, સારું,"), ("અચ્છા અચ્છા,", "અચ્છા, બરાબર,"),
                ("એમાં એવું છે ને,", "જુઓ, એવું છે,"), ("હમ્મ,",), ("કંઈ નહીં,",), ("મજામાં,",)),
}

# What each is told by: the English ones in every language, as whole words; the others anywhere, since endings follow them.
# A wish in the form for a wish only: "send it", not "we send parcels".
AGREED: dict[str, tuple[str, ...]] = {
    "en": ("okay", "ok", "sure", "send it", "send me", "send that", "please send", "can send", "make it", "make one",
           "do it", "go ahead and", "no need", "alright", "fine", "will look", "'ll look", "let me see"),
    "hi": ("ठीक", "ओके", "भेज दो", "भेज दीजिए", "भेज देना", "भेजिए", "भेजो", "बना दो", "बना दीजिए", "बनाइए", "कर दो",
           "कर दीजिए", "रहने दो", "देखता", "देखती", "नहीं चाहिए"),
    "ta": ("சரி", "ஓகே", "அனுப்புங்க", "அனுப்பி", "பண்ணுங்க", "பண்ணிடுங்க", "பண்ணி கொடுங்க", "பண்ணி குடுங்க", "பண்ணி தாங்க",
           "பண்ணி காட்டுங்க", "போடுங்க", "போட்டுடுங்க", "இருக்கட்டும்", "வேண்டாம்", "வேணாம்", "பாக்குறேன்", "பாக்கறேன்",
           "பாக்கலாம்", "பாத்துட்டு"),
    "te": ("సరే", "ఓకే", "పంపండి", "పంపించండి", "చేయండి", "చెయ్యండి", "పెట్టండి", "వద్దు", "చూస్తా", "చూసి"),
    "kn": ("ಸರಿ", "ಓಕೆ", "ಕಳ್ಸಿ", "ಕಳಿಸಿ", "ಮಾಡಿ ಕೊಡಿ", "ಮಾಡ್ಕೊಡಿ", "ಮಾಡಿ.", "ಹಾಕಿ.", "ಬೇಡ", "ನೋಡ್ತೀನಿ", "ನೋಡ್ಬಿಟ್ಟು"),
    "ml": ("ശരി", "ഓക്കേ", "അയച്ചേ", "അയച്ചോ", "അയക്കൂ", "ചെയ്തോ", "ചെയ്യൂ", "ഉണ്ടാക്കിക്കോ", "വേണ്ട", "നോക്കാം",
           "നോക്കീട്ട്"),
    "mr": ("ठीक", "ओके", "पाठवा", "पाठवून", "बनवा", "करा.", "नको", "बघतो", "बघते"),
    "bn": ("ঠিক আছে", "ওকে", "পাঠিয়ে", "পাঠান", "বানান", "করুন", "করে দিন", "দরকার নেই", "দেখছি", "দেখে"),
    "gu": ("સારું", "ઓકે", "મોકલો", "મોકલી", "મોકલજો", "બનાવી દો", "કરી દો", "નથી જોઈતું", "જોઈને", "જોઈશ"),
}
COST: dict[str, tuple[str, ...]] = {
    "en": ("free", "cost", "costs", "charge", "charges", "price", "rate", "money", "how much", "how does", "how do",
           "catch"),
    "hi": ("फ्री", "पैसे", "पैसा", "कितना", "कितने", "कितनी", "कैसे"),
    "ta": ("ஃப்ரீ", "ஃபிரீ", "காசு", "பணம்", "எவ்ளோ", "எவ்வளோ", "எவ்வளவு", "அது எப்படி", "எதுக்கு"),
    "te": ("ఫ్రీ", "డబ్బు", "ఎంత", "ఎలా", "ఎందుకు"),
    "kn": ("ಫ್ರೀ", "ದುಡ್ಡು", "ಎಷ್ಟು", "ಹೇಗೆ", "ಯಾಕೆ"),
    "ml": ("ഫ്രീ", "കാശ്", "പൈസ", "എത്ര", "എങ്ങനെ", "എന്തിന"),
    "mr": ("फ्री", "पैसे", "किती", "कसं", "कशासाठी"),
    "bn": ("ফ্রি", "টাকা", "কত", "কীভাবে", "কেন"),
    "gu": ("ફ્રી", "પૈસા", "કેટલા", "કેટલું", "કેવી રીતે"),
}
LEAD: dict[str, tuple[str, ...]] = {
    "en": ("tell me", "go ahead", "go on", "what's this about", "what is this about", "what is it about"),
    "hi": ("बोलिए", "बोलो", "बताइए", "बताओ", "कहिए", "क्या बात है", "क्या काम"),
    "ta": ("சொல்லுங்க", "என்ன விஷயம்", "என்ன வேணும்"),
    "te": ("చెప్పండి", "ఏంటి విషయం", "ఏమిటి విషయం"),
    "kn": ("ಹೇಳಿ", "ಹೇಳಮ್ಮ", "ಏನ್ ವಿಷ್ಯ", "ಏನು ವಿಷಯ"),
    "ml": ("പറയൂ", "പറഞ്ഞോ", "എന്താ കാര്യം"),
    "mr": ("बोला", "सांगा", "काय काम"),
    "bn": ("বলুন", "কী ব্যাপার", "কি ব্যাপার"),
    "gu": ("બોલો", "કહો", "શું કામ"),
}
# "Priya" may follow, not much more: "how are you able to do it" asks for something else.
WELL: dict[str, tuple[str, ...]] = {
    "en": ("how are you", "how are you doing", "how about you", "and you", "what about you"),
    "hi": ("कैसे हैं", "कैसी हैं", "कैसे हो", "कैसी हो"),
    "ta": ("எப்படி இருக்கீங்க", "எப்டி இருக்கீங்க", "எப்படி இருக்க", "எப்படி இருக்கே"),
    "te": ("ఎలా ఉన్నారు",),
    "kn": ("ಹೇಗಿದ್ದೀರ", "ಹೇಗಿದ್ದೀರಾ", "ಹೇಗಿದ್ದೀರಿ", "ಹೇಗಿದೀರಾ", "ಹೇಗಿದೀರ"),
    "ml": ("സുഖമാണോ", "സുഖമല്ലേ"),
    "mr": ("कसे आहात", "कशा आहात", "कसं चाललंय"),
    "bn": ("কেমন আছেন",),
    "gu": ("કેમ છો",),
}
# "I'll put the phone down." The same words say "we keep them" of goods, so they count at the very end, with nothing but
# AROUND in front of them since the last pause; the English ones at the very end only.
GOING: dict[str, tuple[str, ...]] = {
    "en": ("hang up", "hanging up", "have to go", "got to go", "gotta go", "bye", "bye bye"),
    "hi": ("रखता हूँ", "रखती हूँ", "रखते हैं", "रख रहा हूँ", "रख रही हूँ", "बाय"),
    "ta": ("வெச்சிடுறேன்", "வெச்சிடறேன்", "வெச்சுடுறேன்", "வெச்சுடறேன்", "வச்சிடுறேன்", "வச்சிடறேன்", "வெக்கிறேன்", "வெக்கறேன்",
           "வைக்கிறேன்", "வைக்கறேன்", "பை"),
    "te": ("పెట్టేస్తా", "పెట్టేస్తాను", "పెట్టేస్తున్నా", "పెట్టేస్తున్నాను", "ఉంటా", "ఉంటాను", "ఉంటా మరి", "బై", "బాయ్"),
    "kn": ("ಇಡ್ತೀನಿ", "ಇಡ್ತಾ ಇದ್ದೀನಿ", "ಬೈ", "ಬಾಯ್"),
    "ml": ("വെക്കട്ടെ", "വെക്കുവാ", "വെക്കുന്നു", "വയ്ക്കട്ടെ", "ബൈ", "ബായ്"),
    "mr": ("ठेवतो", "ठेवते", "बाय"),
    "bn": ("রাখছি", "রাখি", "রাখলাম", "বাই"),
    "gu": ("મૂકું છું", "મુકું છું", "મૂકુ છું", "બાય"),
}
# "Shall I hang up?", in the same places.
MAY_I_GO: dict[str, tuple[str, ...]] = {
    "en": ("shall i hang up", "can i go", "can i go now", "can we stop here"),
    "hi": ("रखूँ", "रख दूँ", "रखूँ क्या", "रख दूँ क्या", "रखें", "फिर रखूँ"),
    "ta": ("வெக்கட்டுமா", "வைக்கட்டுமா", "வெச்சிடவா", "வெச்சிடட்டுமா", "வெச்சுடவா", "வெச்சுடட்டுமா", "வச்சிடவா", "வச்சிடட்டுமா"),
    "te": ("పెట్టేయనా", "పెట్టేయమంటారా", "పెట్టేసేయనా"),
    "kn": ("ಇಡ್ಲಾ", "ಇಡಲಾ", "ಇಡ್ಬಹುದಾ"),
    "ml": ("വെക്കട്ടെ", "വെക്കട്ടേ", "വെച്ചോട്ടെ", "വെച്ചോട്ടേ"),
    "mr": ("ठेवू", "ठेवू का"),
    "bn": ("রাখব", "রাখি", "রাখব তাহলে"),
    "gu": ("મૂકું", "મૂકી દઉં", "મુકું"),
}
AROUND = frozenset(
    "phone call the i i'll will now so okay ok चलो चलिए अब अभी मैं हम फ़ोन फोन ठीक है अच्छा जी तो फिर சரி சரிங்க நான் இப்போ அப்போ அப்புறம் போன் "
    "సరే నేను ఇక మరి ఫోన్ ಸರಿ ನಾನು ಈಗ ಫೋನ್ ശരി ഞാൻ എന്നാ എന്നാൽ ഫോൺ बरं चला मी आता আচ্ছা এখন আমি তাহলে ফোন ঠিক আছে સારું હું હવે ફોન ચાલો".split()
)
POLITE = ("ங்க", "ம்மா", "மா", "అండి", "నండి", "ജി")
# "I'm fine. You?", between two pauses only: "who are you?" ends in it as well.
YOU: dict[str, tuple[str, ...]] = {
    "en": ("you",), "hi": ("आप", "और आप", "आप कैसे"), "ta": ("நீங்க", "நீங்க எப்படி", "நீங்க எப்படிம்மா", "நீங்க எப்படிங்க"), "te": ("మీరు", "మీరు ఎలా"),
    "kn": ("ನೀವು", "ನೀವು ಹೇಗೆ"), "ml": ("നിങ്ങളോ", "നിങ്ങൾക്കോ"), "mr": ("तुम्ही", "आणि तुम्ही"), "bn": ("আপনি", "আর আপনি"),
    "gu": ("તમે", "અને તમે"),
}
# "It's free, right?" wants a yes or a no, not a way into an explanation.
RIGHT: dict[str, tuple[str, ...]] = {
    "en": ("right", "isn't it", "correct"), "hi": ("ना", "न", "हाँ", "ठीक"), "ta": ("தானே", "தான", "ல்ல", "இல்லையா"), "te": ("కదా", "కదండి"),
    "kn": ("ಅಲ್ವಾ", "ತಾನೇ"), "ml": ("അല്ലേ", "ല്ലേ"), "mr": ("ना",), "bn": ("তো",), "gu": ("ને",),
}


@lru_cache(maxsize=None)
def _said(kind: str, language: str) -> re.Pattern[str]:
    def of(words: dict[str, tuple[str, ...]]) -> tuple[str, str]:
        own = () if language == "en" else words.get(language, ())
        return "|".join(map(re.escape, words["en"])), "".join(f"|{re.escape(w)}" for w in own)

    if kind == "well":
        (english, own), (you, own_you) = of(WELL), of(YOU)
        asked = rf"(?:^|[\s,.!?।])(?:(?:{english})(?:\s+\w+)?" + (rf"|(?:{own[1:]})(?:\s+[^\s?.,!।]+){{0,2}}" if own else "") + ")"
        return re.compile(rf"(?:{asked}|[,.!।]\s*(?:{you}{own_you}))\s*(?=[?؟.,!।]|$)")
    if kind == "right":
        english, own = of(RIGHT)
        return re.compile(rf"(?:{english}{own})\s*[?؟]$")
    english, own = of({"agreed": AGREED, "cost": COST, "lead": LEAD}[kind])
    return re.compile(rf"(?<![a-z])(?:{english})(?![a-z]){own}")


def going(said: str, language: str) -> bool:
    """They end the call: no question behind it any more."""
    text = said.strip().lower()
    words = MAY_I_GO if text.endswith(("?", "؟")) else GOING
    clause = re.split(r"[,.!?؟।…]+", text.rstrip(" ,.!?؟।…"))[-1].strip()
    for ending in ("", *POLITE):
        own = clause.removesuffix(ending).rstrip("- ") if ending else clause
        if any(own == w or own.endswith(f" {w}") for w in words["en"]):
            return True
        for w in words.get(language, ()):
            if own == w or own.endswith(f" {w}") and all(x in AROUND for x in own.removesuffix(w).split()):
                return True
    return False


def called_for(said: str, language: str) -> tuple[str, ...]:
    """The kinds of word that fit what they said (fields of Words), the best one first."""
    text = said.strip().lower()

    def has(kind: str, where: str = text) -> bool:
        return _said(kind, language).search(where) is not None

    if has("well"):
        return ("well",)  # said once already: better nothing than a hum
    # The last thing they say counts, and before a "tell me that first" what they asked.
    *before, last = [s for s in re.findall(r"[^?؟.!।…]+[?؟.!।…]*", text) if s.strip(" ?.!।…")] or [text]
    # "Tell me one thing, are you a person?" asks the second.
    lead = has("lead", last.split(",")[-1] if last.rstrip().endswith(("?", "؟")) else text)
    if has("lead", last):
        last = next((s for s in reversed(before) if s.rstrip().endswith(("?", "؟"))), last)
    last = last.strip()
    if last.endswith(("?", "؟")):
        fits = "cost" if has("cost", last) and not has("right", last) else "asked"
    else:
        fits = "agreed" if has("agreed", last) or going(text, language) else "told"
    return ("lead", fits) if lead else (fits,)

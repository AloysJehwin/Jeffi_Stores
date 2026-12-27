"""What a reply opens with. The caller has just heard a short word (reactions.py), and "சரிங்க, ஓ, சூப்பர்ங்க! கடை எங்க
இருக்கு?" is how machines talk: people react once. Claude is told so and still writes such words at times, so they are
taken off here, before they are spoken and before Claude can read them back as its own way of talking."""

from __future__ import annotations

import re
from functools import lru_cache

from .echoes import says_back
from .reaction_words import WORDS

# By language, with the English ones for all of them, and besides the line's own words, whole. A sound goes in front of
# anything, a verdict only in front of a pause: "super!" is one, "super location" isn't.
SOUNDS: dict[str, tuple[str, ...]] = {
    "en": ("oh", "ah", "okay", "ok", "wow", "hmm", "mm", "yeah"),
    "hi": ("ओह", "अरे", "ओके", "जी", "ji", "हम्म", "बात ये है कि", "ओ"),
    "ta": ("ஓ", "ஆ", "அட", "ஓகே", "ஓகேங்க", "சரி", "சரிங்க", "ம்ம்", "ம்", "ஆங்"),
    "te": ("ఓ", "ఓహ్", "ఓకే", "ఆహా", "మ్మ్", "ఊఁ", "ఆఁ"),
    "kn": ("ಓ", "ಓಹ್", "ಓಕೆ", "ಆಹಾ", "ಮ್ಮ್"),
    "ml": ("ഓ", "ഓഹ്", "ഓക്കേ", "ആഹാ", "മ്മ്"),
    "mr": ("ओह", "अरे", "अहो", "ओके", "हम्म"),
    "bn": ("ও", "ওহ", "আরে", "ওকে", "হুম"),
    "gu": ("ઓ", "ઓહ", "અરે", "ઓકે", "હમ્મ", "વાત એમ છે કે"),
}
VERDICTS: dict[str, tuple[str, ...]] = {
    "en": ("super", "great", "nice", "good", "very good", "awesome", "perfect", "lovely", "wonderful", "right", "sure",
           "got it", "so", "well", "good question", "i see", "basically", "actually", "see"),
    "hi": ("अच्छा", "ठीक है", "वाह", "अरे वाह", "बढ़िया", "बहुत बढ़िया", "बहुत अच्छा", "शानदार", "सुपर", "ओके जी",
           "बात ये है", "अच्छा सवाल है", "देखिए", "अच्छा अच्छा", "अच्छा जी", "ठीक है जी", "बढ़िया है", "ये तो बढ़िया है",
           "ये तो बहुत बढ़िया है", "ये तो अच्छा है", "कमाल है", "क्या बात है", "ऐसा है"),
    "ta": ("சூப்பர்", "சூப்பர்ங்க", "அருமை", "அருமைங்க", "நல்லது", "நல்லதுங்க", "அது நல்லது", "அது நல்லதுங்க", "வாவ்",
           "ஒண்ணுமில்லங்க", "ஒண்ணுமில்லைங்க", "ஒண்ணும் இல்லங்க", "ஒண்ணும் இல்லைங்க", "அதுவாங்க", "நல்ல கேள்வி", "நல்ல கேள்விங்க", "சந்தோஷம்", "சந்தோஷம்ங்க", "வாழ்த்துகள்",
           "வாழ்த்துகள்ங்க", "அது வந்து"),
    "te": ("సరే", "సరేనండి", "సరే అండి", "ఓకే అండి", "సూపర్", "సూపర్ అండి", "బాగుంది", "చాలా బాగుంది", "ఏం లేదండి",
           "అదా అండి", "మంచి ప్రశ్న", "సరే సరే", "అంటే", "అదేంటంటే"),
    "kn": ("ಸರಿ", "ಆಯ್ತು", "ಸೂಪರ್", "ಚೆನ್ನಾಗಿದೆ", "ತುಂಬಾ ಚೆನ್ನಾಗಿದೆ", "ಒಳ್ಳೇದು", "ಏನಿಲ್ಲ", "ಅದಾ", "ಒಳ್ಳೆ ಪ್ರಶ್ನೆ"),
    "ml": ("ശരി", "സൂപ്പർ", "കൊള്ളാം", "നന്നായി", "അടിപൊളി", "ഒന്നുമില്ല", "അതിപ്പോ", "നല്ല ചോദ്യം", "അത് ശരി"),
    "mr": ("बरं", "ठीक आहे", "अच्छा", "अरे वा", "मस्त", "छान", "खूप छान", "सुपर", "काही नाही", "म्हणजे", "चांगला प्रश्न", "चालेल"),
    "bn": ("আচ্ছা", "ঠিক আছে", "দারুণ", "খুব ভালো", "বাহ", "আরে বাহ", "সুপার", "তেমন কিছু না", "আসলে", "ভালো প্রশ্ন",
           "ও আচ্ছা", "আচ্ছা আচ্ছা", "মানে", "ব্যাপারটা হলো"),
    "gu": ("અચ્છા", "સારું", "બરાબર", "સરસ", "બહુ સરસ", "વાહ", "અરે વાહ", "સુપર", "કંઈ નહીં", "વાત એમ છે કે", "સારો સવાલ", "સારું સારું", "જુઓ", "એવું છે"),
}
# The answer to "how are you?", when the word before the reply was that. A thank you elsewhere is part of the goodbye.
WELL: dict[str, tuple[str, ...]] = {
    "en": ("i'm good", "i'm fine", "i am good", "i am fine", "i'm doing well", "doing good", "thanks", "thank you"),
    "hi": ("मैं ठीक हूँ", "मैं ठीक हूँ जी", "मैं भी ठीक हूँ", "मैं बढ़िया हूँ", "मैं अच्छी हूँ", "बढ़िया हूँ", "बढ़िया जी", "मैं भी बढ़िया",
           "मैं भी बढ़िया हूँ", "मैं भी अच्छी हूँ", "धन्यवाद", "शुक्रिया", "बहुत शुक्रिया"),
    "ta": ("நல்லா இருக்கேன்", "நல்லா இருக்கேன்ங்க", "நல்லா இருக்கேங்க", "நானும் நல்லா இருக்கேன்", "நானும் நல்லா இருக்கேங்க",
           "நான் நல்லா இருக்கேன்", "நான் நல்லா இருக்கேங்க", "நன்றி", "நன்றிங்க"),
    "te": ("బాగున్నాను", "బాగున్నానండి", "నేను బాగున్నాను", "నేను బాగున్నానండి", "నేనూ బాగున్నాను", "ధన్యవాదాలు"),
    "kn": ("ಚೆನ್ನಾಗಿದ್ದೀನಿ", "ನಾನು ಚೆನ್ನಾಗಿದ್ದೀನಿ", "ನಾನೂ ಚೆನ್ನಾಗಿದ್ದೀನಿ", "ಧನ್ಯವಾದ", "ಧನ್ಯವಾದಗಳು"),
    "ml": ("സുഖം", "സുഖം തന്നെ", "സുഖമാണ്", "എനിക്ക് സുഖം", "എനിക്കും സുഖം", "നന്ദി"),
    "mr": ("मी मस्त", "मी ठीक आहे", "मी बरी आहे", "मी मस्त आहे", "मी पण मस्त", "धन्यवाद"),
    "bn": ("ভালো আছি", "আমি ভালো আছি", "আমিও ভালো আছি", "ধন্যবাদ"),
    "gu": ("મજામાં", "હું મજામાં", "હું મજામાં છું", "હું પણ મજામાં", "આભાર"),
}
PAUSE = r",.:!…।"
# Up to a pause: before a blank, or the last sign so far, unless that may be the one in "9.30".
PIECE = re.compile(rf"[^{PAUSE}?]*(?:(?<=\d)[.,:](?=\d)[^{PAUSE}?]*)*[{PAUSE}?]+(?:\s+|(?<!\d[.,:])$)")
LONGEST = 90


@lru_cache(maxsize=None)
def _openers(lang: str, well: bool) -> tuple[re.Pattern[str], tuple[str, ...]]:
    def of(words: dict[str, tuple[str, ...]]) -> list[str]:
        return sorted({*words["en"], *words.get(lang, ())}, key=len, reverse=True)

    own = [w.rstrip(",").lower() for kind, words in WORDS[lang]._asdict().items() if kind != "well" for w in words] if lang in WORDS else []
    sounds, verdicts = of(SOUNDS), of(VERDICTS) + own + (of(WELL) if well else [])
    verdicts.sort(key=len, reverse=True)
    either = [f"(?:{'|'.join(map(re.escape, words))})" for words in (sounds, verdicts)]
    one = rf"\s*(?:{either[1]}(?=\s*[{PAUSE}])|{either[0]}(?=[\s{PAUSE}]))[\s{PAUSE}]*"
    return re.compile(one, re.IGNORECASE), (*sounds, *verdicts)


class Opening:
    """The beginning of one reply, as it streams in. `said`: the short word they have heard for it, so it needs none of its
    own; without it, one stays. `heard`: what they said, for an agent that has no reason to read it back (echoes.py)."""

    def __init__(self, language: str, said: str = "", heard: str = "") -> None:
        self._one, self._words = _openers(language, language in WORDS and said in WORDS[language].well)
        self._said, self._heard, self._held, self._echo, self._over = bool(said), heard, "", "", False
        self.bare = False  # the whole reply is a reaction, and they have heard one: it says nothing new

    def feed(self, text: str) -> str:
        """What can be spoken by now."""
        if self._over:
            return text
        self._held += text
        first, rest, clear = self._cut()
        if not clear:
            return ""
        self._over = True
        return rest if self._said else first + rest

    def end(self) -> str:
        """No more words come. If all of it was to be taken off, their own word said back is the reply, else the reaction."""
        if self._over:
            return ""
        self._over = True
        first, rest, _ = self._cut()
        if not rest.strip(f" {PAUSE}") or rest.strip().lower() in self._words:
            self.bare = self._said and not self._echo
            return self._echo or self._held
        return rest if self._said else first + rest

    def _cut(self) -> tuple[str, str, bool]:
        """The first reaction, what comes behind all that is taken off, and whether that is sure to stay."""
        first, rest = "", self._held
        while True:
            start = rest.strip().lower()
            if any(w.startswith(start) for w in self._words):
                return first, rest, False  # nothing yet, or it may still become one, or a longer one
            if m := self._one.match(rest):
                first, rest = first or m.group(0), rest[m.end() :]
                continue
            if not self._heard:
                return first, rest, True
            m = PIECE.match(rest)
            if m is None:
                return first, rest, len(rest) > LONGEST  # the voice waits for the whole sentence anyway
            if not says_back(m.group(0), self._heard):
                return first, rest, True
            self._echo = self._echo or m.group(0).strip()
            rest = rest[m.end() :].lstrip(f" {PAUSE}")

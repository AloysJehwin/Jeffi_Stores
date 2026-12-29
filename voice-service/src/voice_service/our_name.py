"""Our name as the person says it. Speech-to-text may spell "Jeffi Stores" as "Jeff store", "Chef store", two letters or
in the script of the call's language, and the model would then not know who that is. Such a spelling right before the word
for store, in Latin letters or in the script of any of the nine languages, becomes OUR_NAME before the model reads it; any
other shop ("Apple store", "Reliance store") stays as it was said. OUR_NAME is also the recognition hint saaras:v4 takes
(speech.py).
"""

from __future__ import annotations

import re
import unicodedata

OUR_NAME = "Jeffi Stores"

# By script: how it spells the name, and the word for store. Every script's version of "FC", "GFC" and "EFC" too.
_SPELLINGS = (
    (
        r"jeff(?:ie|ee|i|y|e)?|jef(?:i|y)|jaff(?:ie|i|y)?|jaf(?:i|y)|geff(?:ie|i|y)?|chef(?:fi|fy|i|y)?|(?:[ge]\.?\s?)?f\.?\s?c\.?",
        r"stores|store's|store",
    ),
    (r"[जगशच]़?[ेैॅ]फ़?(?:्फ़?)?[ीि]?|(?:(?:जी|ई)\s?)?एफ़?\s?सी", r"स्टोअर्स|स्टोअर|स्टोर्स|स्टोरस|स्टोर"),
    (r"[জগশচ]়?[েৈ]ফ(?:্ফ)?[ীি]?|(?:(?:জি|ই)\s?)?এফ\s?সি", r"স্টোর্স|স্টোরস|স্টোর"),
    (r"[જગશચ]઼?[ેૈ]ફ(?:્ફ)?[ીિ]?|(?:(?:જી|ઈ)\s?)?એફ\s?સી", r"સ્ટોર્સ|સ્ટોરસ|સ્ટોર"),
    (r"[ஜஷச]ெ(?:ஃப|ப)(?:்ப)?[ிீ்]?|(?:(?:ஜி|இ)\s?)?எஃப்\s?சி", r"ஸ்டோர்ஸ்|ஸ்டோர்ஸ|ஸ்டோர்"),
    (r"[జగశచ][ెే]ఫ(?:్ఫ)?[ిీ్]?|(?:(?:జి|జీ|ఈ)\s?)?ఎఫ్\u200c?\s?సి", r"స్టోర్స్|స్టోర్|స్టోరు"),
    (r"[ಜಗಶಚ][ೆೇ]ಫ(?:್ಫ)?[ಿೀ್]?|(?:(?:ಜಿ|ಜೀ|ಈ)\s?)?ಎಫ್\u200c?\s?ಸಿ", r"ಸ್ಟೋರ್ಸ್|ಸ್ಟೋರ್|ಸ್ಟೋರು"),
    (r"[ജഗശചഷ][െേ]ഫ(?:്ഫ)?[ിീ്]?|(?:(?:ജി|ഇ)\s?)?എഫ്\u200c?\s?സി", r"സ്റ്റോർസ്|സ്റ്റോഴ്സ്|സ്റ്റോർ|സ്റ്റോര്\u200d?"),
)
_PATTERNS = tuple(re.compile(rf"(?:{name})\s*-?\s*(?P<store>{store})", re.IGNORECASE) for name, store in _SPELLINGS)
# "The chef stores the vegetables": a verb, not a shop.
_OBJECT = re.compile(r"\s+(?:the|a|an|it|them|his|her|their|my|our|your|all|some)\b", re.IGNORECASE)


def _in_word(ch: str) -> bool:
    return ch.isalnum() or ch in "\u200c\u200d_" or unicodedata.category(ch).startswith("M")


def _ours(m: re.Match[str]) -> bool:
    text, start, end = m.string, m.start(), m.end()
    if (start and _in_word(text[start - 1])) or (end < len(text) and _in_word(text[end])):
        return False  # a part of another word: "KFC store", "storey"
    if text[end:end + 1] in (".", "@") and text[end + 1:end + 2].isalnum():
        return False  # a web or mail address
    return not (m.group("store").lower() == "stores" and _OBJECT.match(text, end))


def _respell(p: re.Pattern[str], text: str) -> str:
    parts, done, pos = [], 0, 0
    while m := p.search(text, pos):
        if _ours(m):
            parts += [text[done:m.start()], OUR_NAME]
            done = pos = m.end()
        else:
            # "the FC store": the match that starts at "e FC" is refused, the one at "FC" is ours.
            pos = m.start() + 1
    return "".join(parts) + text[done:] if parts else text


def respell(text: str) -> str:
    """Their words with our name as it is spelt, where they said it; else just as they came."""
    if not text:
        return text
    t = unicodedata.normalize("NFC", text)  # "फ़" comes as one letter or two
    out = t
    for p in _PATTERNS:
        out = _respell(p, out)
    return out if out != t else text

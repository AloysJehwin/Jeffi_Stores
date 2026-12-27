"""Whether a piece of a reply only says back what the caller has just said ("RS Puram, main road पर, बढ़िया! कितने बजे…"). A
form does that; a person says what it makes them think. Claude is asked not to and does it still, in every fourth reply
(made-up calls, 2026-12-27), so openings.py leaves such a piece out."""

from __future__ import annotations

import re

# Carry nothing by themselves: with them alone a piece is no echo ("thank you" for a "thank you" stays).
GLUE = frozenset(
    "the a an and of in at on is it to for from since with so then also too yes no hello hi sorry thank thanks you bye okay ok super wow "
    "है हैं हूँ हो था थे से तो में पर पे के की का को और भी ही जी पास तक दोनों वाह हाँ नहीं यही वही मतलब "
    "தான் தாங்க ஆமா ஆமாங்க இல்ல இல்லங்க சரி சரிங்க அப்போ அப்புறம் பக்கத்துல இங்க அங்க நன்றி ரொம்ப வரைக்கும் "
    "అవును లేదు కూడా మరి అయితే నుంచి వరకు దగ్గర ఇక్కడ అక్కడ చాలా ಹೌದು ಇಲ್ಲ ಕೂಡ ಮತ್ತೆ ಇಂದ ತನಕ ಹತ್ರ ಇಲ್ಲಿ ಅಲ್ಲಿ ತುಂಬಾ "
    "അതെ ഇല്ല പിന്നെ വരെ മുതൽ അടുത്ത് ഇവിടെ അവിടെ आहे आहेत ला मध्ये वर च्या पासून पर्यंत जवळ हो नाही आणि पण "
    "হ্যাঁ না আর থেকে পর্যন্ত কাছে এখানে ওখানে খুব তো টা છે થી માં પર ને ના નો ની હા પાસે સુધી અહીં ત્યાં ખૂબ તો".split()
)
WORD = re.compile(r"[^\s,.:;!?।…\"'()\-–]+(?:-[^\s,.:;!?।…]+)?")
KEPT = re.compile(r"(?:\d[\s-]*){5,}|@|gmail|\bdot\b")  # a number or an address read back is checked


def _words(text: str) -> list[str]:
    """English words and numbers without the ending of another language behind them ("rush-ஆ")."""
    return [m.group(0) if (m := re.match(r"[a-z0-9]+", w)) else w for w in WORD.findall(text.lower())]


def _same(a: str, b: str) -> bool:
    if a == b:
        return True
    if a.isascii() or b.isascii():
        return False
    n = next((i for i, (x, y) in enumerate(zip(a, b, strict=False)) if x != y), min(len(a), len(b)))
    return n >= 4 and len(a) - n <= 3 and len(b) - n <= 3  # another ending; "sending" for "send" is an answer


def says_back(piece: str, heard: str) -> bool:
    """`piece` is up to a pause. Three in four of its words are theirs."""
    if not heard or "?" in piece or KEPT.search(piece.lower()):
        return False
    own, theirs = [w for w in _words(piece) if w not in GLUE], _words(heard)
    return bool(own) and sum(any(_same(w, t) for t in theirs) for w in own) >= 0.75 * len(own)

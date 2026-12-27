"""One reaction in front of a reply, never two."""

import pytest

from voice_service.openings import SOUNDS, VERDICTS, Opening
from voice_service.reaction_words import AGREED, COST, GOING, LEAD, MAY_I_GO, RIGHT, WELL, WORDS, YOU, called_for, going


def spoken(language: str, reply: str, said: str = "", size: int = 3, heard: str = "") -> str:
    """The reply as it streams in, a few letters at a time."""
    o = Opening(language, said, heard)
    return "".join([o.feed(reply[i : i + size]) for i in range(0, len(reply), size)] + [o.end()])


@pytest.mark.parametrize(
    ("language", "reply", "rest"),
    [
        ("ta", "ஓ, சூப்பர்ங்க! கடை எங்கங்க இருக்கு?", "கடை எங்கங்க இருக்கு?"),
        ("ta", "சரிங்க, சரிங்க, தமிழ்லயே பண்ணிடலாம்.", "தமிழ்லயே பண்ணிடலாம்."),
        ("ta", "அட, 1998-லேருந்தா! அப்போ பெரிய கடை.", "1998-லேருந்தா! அப்போ பெரிய கடை."),
        ("hi", "अरे वाह, बढ़िया! दुकान है कहाँ पे?", "दुकान है कहाँ पे?"),
        ("en", "Great! Okay, so what do you make there?", "so what do you make there?"),
        ("ta", "அது வந்து, பண்ணி தர்றதுக்கு காசே வேண்டாங்க.", "பண்ணி தர்றதுக்கு காசே வேண்டாங்க."),
        ("ta", "ஒண்ணுமில்லைங்க, உங்க கடைக்கு ஒரு website பண்ணி தர்றோம்.", "உங்க கடைக்கு ஒரு website பண்ணி தர்றோம்."),
        ("hi", "देखिए, ऐसा है, बनाने का कुछ नहीं लगता।", "बनाने का कुछ नहीं लगता।"),
        ("kn", "ಹಾ, ಸರಿ ಸರಿ, ಅಂಗಡಿ ಎಲ್ಲಿದೆ?", "ಅಂಗಡಿ ಎಲ್ಲಿದೆ?"),
        ("te", "సరేనండి, super! Shop ఎక్కడండి?", "Shop ఎక్కడండి?"),
    ],
)
def test_they_have_heard_a_word_so_the_reply_starts_with_what_it_says(language, reply, rest):
    for size in (1, 3, 50):
        assert spoken(language, reply, WORDS[language].told[0], size) == rest


def test_without_a_word_one_reaction_stays():
    assert spoken("ta", "அட, சூப்பர்ங்க! எவ்ளோ வருஷமா?") == "அட, எவ்ளோ வருஷமா?"
    assert spoken("ta", "சரிங்க, அனுப்பிடுறேன்.") == "சரிங்க, அனுப்பிடுறேன்."


@pytest.mark.parametrize(
    ("language", "reply"),
    [
        ("ta", "சரியா கேக்கல, இன்னொரு தடவை சொல்றீங்களா?"),  # only begins like one
        ("ta", "ஆமாங்க, நான் AI தான்."),  # an answer
        ("ta", "Super market பக்கத்துலயா?"),
        ("hi", "अच्छा लगा सुनके."),
        ("en", "So it opens at nine?"),
        ("en", "See you tomorrow at nine."),
        ("kn", "ಹಾ, ಇದೇ number ಗೆ."),  # a yes, though the line's own word begins with it
        ("bn", "হ্যাঁ, এই number-এই।"),
        ("mr", "हो, याच number वर."),
    ],
)
def test_words_that_say_something_stay(language, reply):
    assert spoken(language, reply, WORDS[language].asked[0]) == reply


def test_a_reply_of_nothing_but_such_a_word_is_said():
    assert spoken("ta", "சரிங்க!", "ஓ,") == "சரிங்க!"


def test_how_are_you_is_answered_once():
    reply = "நல்லா இருக்கேன்ங்க, நன்றி! கடைங்களுக்கு free-ஆ website பண்ணி தர்றோம்."
    assert spoken("ta", reply, "நல்லா இருக்கேங்க,") == "கடைங்களுக்கு free-ஆ website பண்ணி தர்றோம்."
    assert spoken("ta", reply, "ஓ,") == reply  # they asked in words we don't know: this is the answer


def test_every_language_has_its_words():
    for language, words in WORDS.items():
        assert all(words) and SOUNDS[language] and VERDICTS[language]
        assert all(kinds[language] for kinds in (AGREED, COST, LEAD, WELL, YOU, RIGHT, GOING, MAY_I_GO))
        for word in {w for kind in words for w in kind}:  # Claude's own copy of one is taken off
            assert spoken(language, f"{word} website", word) == "website"


@pytest.mark.parametrize(
    ("language", "said", "kind"),
    [
        ("ta", "ஆமாங்க, நல்லா இருக்கேன், சொல்லுங்க மேடம்?", "lead"),
        ("ta", "நல்லா இருக்கேன்ங்க, நீங்க எப்படி இருக்கீங்க?", "well"),
        ("ta", "நல்லா இருக்கேன், நீங்க எப்படி? இங்க ஒரே மழை!", "well"),
        ("ta", "Free-ஆ? அது இருக்கட்டும், நீங்க மனுஷங்களா, இல்ல AI-ஆ?", "asked"),
        ("ta", "பாக்குறதுக்கு காசு இல்லல்ல?", "asked"),  # wants a yes
        ("ta", "யாருங்க நீங்க?", "asked"),
        ("ta", "Free-ஆ? நல்ல idea-ங்க! பண்ணி காட்டுங்க, பாக்கலாம்.", "agreed"),
        ("ta", "Website எப்படி இருக்கும்?", "asked"),
        ("ta", "Free-ஆ? அப்புறம் காசு கேப்பீங்களா?", "cost"),
        ("ta", "சரி, பண்ணுங்க. WhatsApp-ல அனுப்பி விடுங்க.", "agreed"),
        ("ta", "காலைல ஒன்பது மணிலேர்ந்து night ஒன்பது வரைக்கும்.", "told"),
        ("hi", "हाँ बोलिए, क्या बात है?", "lead"),
        ("hi", "मैं अच्छा हूँ। और आप?", "well"),
        ("hi", "बढ़िया जी, आप कैसे हो Priya जी?", "well"),
        ("hi", "और आप क्या करते हैं?", "asked"),
        ("hi", "वैसे एक बात बताओ, आप सच में इंसान हो या AI?", "asked"),
        ("hi", "हाँ बोलिए, Anbu Sweets... क्या काम था madam? Customer खड़े हैं।", "lead"),
        ("en", "How are you able to do it for free?", "cost"),
        ("en", "I'm fine, how are you", "well"),
        ("en", "We make books and separate covers.", "told"),  # neither "ok" nor "rate"
        ("ta", "Evening பஜ்ஜி போடுவோம், Sunday-யும் open பண்ணுவோம்.", "told"),  # "we make", not "make it"
        ("hi", "हम parcel भी भेजते हैं।", "told"),
        ("en", "We send parcels too.", "told"),
        ("en", "Who told you about us, and who are you?", "asked"),
        ("bn", "আপনি কোথা থেকে বলছেন?", "asked"),
    ],
)
def test_the_word_fits_what_they_said(language, said, kind):
    assert called_for(said, language)[0] == kind


def test_a_question_before_tell_me_that_first_is_answered():
    assert called_for("Plan कितने का है? बाद में पैसा कितना लगेगा, वो बताओ पहले।", "hi") == ("lead", "cost")


@pytest.mark.parametrize(
    ("language", "said", "over"),
    [
        ("ta", "சரிங்க, அனுப்புங்க. Customer வந்துருக்காங்க, வெக்கிறேன்.", True),
        ("ta", "சரிம்மா, thanks, வெச்சிடுறேன்ங்க.", True),
        ("ta", "Snacks-உம் கடையில வைக்கிறேன்.", False),  # "I keep snacks, too"
        ("hi", "ठीक है, भेज दो। Customer खड़े हैं, रखता हूँ।", True),
        ("hi", "चलिए अब रखता हूँ", True),
        ("hi", "हम mobile accessories भी रखते हैं।", False),  # "we stock them"
        ("kn", "ನಮ್ದು ಬೈಕ್ ಅಂಗಡಿ.", False),  # a bike shop
        ("te", "పొద్దున తొమ్మిదింటి నుంచి ఉంటానండి.", False),  # "I'm here from nine"
        ("te", "సరే, ఉంటానండి.", True),
        ("te", "సరేనండి, బాయ్ అండి!", True),
        ("en", "I have to go to the market on Sunday.", False),
        ("en", "Okay, I have to go", True),
        ("ta", "கடையில customer இருக்காங்க.", False),  # busy, not gone
        ("ta", "இந்த number-லயே WhatsApp இருக்கு. சரிங்க, வெக்கட்டுமா?", True),  # "shall I hang up?"
        ("ta", "Snacks-ஐயும் website-ல வைக்கட்டுமா?", False),
        ("hi", "ठीक है जी, रखूँ?", True),
        ("hi", "नाम हिंदी में रखूँ?", False),
        ("en", "Okay, can I go now?", True),
    ],
)
def test_whether_they_hang_up(language, said, over):
    assert going(said, language) is over


@pytest.mark.parametrize(
    ("language", "heard", "reply", "rest"),
    [
        ("hi", "RS Puram में है जी, main road पे ही।", "RS Puram, main road पर, बढ़िया! फिर तो भीड़ रहती होगी।", "फिर तो भीड़ रहती होगी।"),
        ("hi", "सुबह आठ बजे से रात दस तक, रोज़ खुली रहती है।", "दुकान सुबह आठ से रात दस तक, तो पैर दुख जाते होंगे!", "तो पैर दुख जाते होंगे!"),
        ("ta", "Laddu, mixture... 1998-லேருந்து பண்றோம்ங்க.", "1998-லேருந்தா! அப்போ ஊருக்கே தெரிஞ்சிருக்குமே.", "அப்போ ஊருக்கே தெரிஞ்சிருக்குமே."),
        ("ta", "Night ஒன்பதரை வரைக்கும்ங்க.", "ஒன்பதரை வரைக்கும், 9.30 தானே?", "9.30 தானே?"),
        ("en", "We are near the bus stand.", "Near the bus stand. People must be coming by all day!", "People must be coming by all day!"),
    ],
)
def test_their_own_words_are_not_read_back(language, heard, reply, rest):
    for size in (1, 4, 80):
        assert spoken(language, reply, WORDS[language].told[0], size, heard) == rest


@pytest.mark.parametrize(
    ("language", "heard", "reply"),
    [
        ("ta", "சரி, அனுப்புங்க.", "அனுப்புறேன்ங்க, ஒரு நிமிஷத்துல வந்துடும்."),  # an answer
        ("ta", "எட்டு மணிக்கு மேல பண்ணுங்கம்மா.", "எட்டு மணிக்கு மேல call பண்றேன், நீங்க வேலைய பாருங்க."),
        ("en", "It's 98765 43210.", "98765 43210, is that right?"),  # checked
        ("en", "Thank you!", "Thank you, bye!"),
        ("hi", "Main बाज़ार में है।", "बाज़ार में? फिर तो भीड़ रहती होगी।"),  # asked, not read back
        ("hi", "हिंदी रखो जी।", "हिंदी में ही रखूँगी, link आए तो देख लीजिएगा।"),
    ],
)
def test_what_says_more_than_their_words_stays(language, heard, reply):
    for size in (1, 4, 80):
        assert spoken(language, reply, WORDS[language].told[0], size, heard) == reply


def test_their_words_alone_are_still_a_reply():
    assert spoken("hi", "शाम सात बजे।", "ठीक है,", heard="शाम को, सात बजे।") == "शाम सात बजे।"


def test_of_reactions_and_their_words_alone_their_words_are_left():
    assert spoken("ta", "ஓ, 1998-லேருந்தா! சூப்பர்ங்க...", "ஓகேங்க,", heard="1998-லேருந்து பண்றோம்.") == "1998-லேருந்தா!"

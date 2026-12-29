"""Our name as the speech-to-text writes it (our_name.py). Every sentence here is made up."""

import pytest

from voice_service.our_name import OUR_NAME, respell


@pytest.mark.parametrize(("heard", "meant"), [
    ("Is this the FC store number?", "Is this the Jeffi Stores number?"),
    ("Calling from Chef store?", "Calling from Jeffi Stores?"),
    ("jeffy stores", "Jeffi Stores"),
    ("Is it G F C store or E.F.C. Store?", "Is it Jeffi Stores or Jeffi Stores?"),
    ("Geffi store-la?", "Jeffi Stores-la?"),
    ("जेफी स्टोर से बोल रहे हैं?", "Jeffi Stores से बोल रहे हैं?"),
    ("एफसी स्टोर क्या है?", "Jeffi Stores क्या है?"),
    ("ஜெஃபி ஸ்டோர்ஸ் தானே", "Jeffi Stores தானே"),
    ("జెఫీ స్టోర్ నుంచి", "Jeffi Stores నుంచి"),
    ("ಜೆಫಿ ಸ್ಟೋರ್ ಅಂದ್ರೆ ಏನು", "Jeffi Stores ಅಂದ್ರೆ ಏನು"),
    ("ജെഫി സ്റ്റോർ ആണോ", "Jeffi Stores ആണോ"),
    ("জেফি স্টোর থেকে", "Jeffi Stores থেকে"),
    ("જેફી સ્ટોર છે?", "Jeffi Stores છે?"),
])
def test_a_misheard_name_before_the_word_for_store_is_ours(heard: str, meant: str) -> None:
    assert respell(heard) == meant


@pytest.mark.parametrize("heard", [
    "Is this the Apple store?",
    "We buy from the Reliance store.",
    "KFC store is next door.",
    "The chef stores the vegetables.",
    "Jeff storey building",
    "Visit jeffistores.in today",
    "Jeffi Stores",
    "रिलायंस स्टोर",
    "ஆப்பிள் ஸ்டோர்",
    "",
])
def test_any_other_shop_or_word_is_left_as_it_was_said(heard: str) -> None:
    assert respell(heard) == heard


def test_the_name_is_in_one_place() -> None:
    assert OUR_NAME == "Jeffi Stores"

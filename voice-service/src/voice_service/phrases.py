"""Fixed lines spoken without the LLM: a filler while a tool runs, and the apology when a service fails mid-call.

The persona and script come from the controller; these are only the fallbacks for when the LLM can't speak.
A session may override them with `fillers: [..]` and `apology: ".."`; a filler counts only on a call in its own
language (`fits`), since one canvas serves calls in nine. The default apology promises a WhatsApp
message only when the session says the person consented (`consentWhatsApp: true`); otherwise it promises a call back.

The words are the `voice` catalog (infra/shared/i18n/messages/<locale>/voice.json), shared with the controller, with
English under any key a language lacks. They are read once, at import: a missing English catalog fails at start.
"""

from __future__ import annotations

import json
import logging
from functools import cache
from pathlib import Path

log = logging.getLogger(__name__)

# The codes of infra/shared/i18n (outreach_contacts.language).
LANGUAGES = ("en", "hi", "ta", "te", "kn", "ml", "mr", "bn", "gu")


def base_language(code: str | None) -> str:
    """'hi-IN' / 'hi_IN' / 'HI' -> 'hi'; unset or unknown -> 'en', as resolveRecipientLocale does."""
    c = (code or "").strip().replace("_", "-").split("-")[0].lower()
    return c if c in LANGUAGES else "en"


def _messages_dir() -> Path:
    # Two levels above the package in the image (/app), three in a checkout (the repository root).
    here = Path(__file__).resolve()
    for root in here.parents[2:4]:
        found = root / "infra" / "shared" / "i18n" / "messages"
        if found.is_dir():
            return found
    raise FileNotFoundError("infra/shared/i18n/messages not found above " + str(here))


def _flatten(tree: dict, prefix: str = "") -> dict[str, str]:
    out: dict[str, str] = {}
    for key, value in tree.items():
        if isinstance(value, dict):
            out.update(_flatten(value, f"{prefix}{key}."))
        elif isinstance(value, str) and value:
            out[prefix + key] = value
    return out


def _read(language: str) -> dict[str, str]:
    return _flatten(json.loads((_messages_dir() / language / "voice.json").read_text(encoding="utf-8")))


@cache
def catalog(language: str) -> dict[str, str]:
    """One language's lines by dotted key ('apology.whatsapp'), English wherever it has none."""
    english = _read("en")
    if language == "en":
        return english
    try:
        return {**english, **_read(language)}
    except (OSError, ValueError) as e:
        log.warning("no %s voice catalog, using English: %s", language, e)
        return english


FILLERS: dict[str, list[str]] = {
    lang: [catalog(lang)[f"filler.{n}"] for n in ("first", "second", "third")] for lang in LANGUAGES
}
APOLOGIES_WHATSAPP: dict[str, str] = {lang: catalog(lang)["apology.whatsapp"] for lang in LANGUAGES}
APOLOGIES: dict[str, str] = {lang: catalog(lang)["apology.callBack"] for lang in LANGUAGES}


# The letters each language is written in (Unicode blocks). English words among them stay in Latin letters.
SCRIPTS = {"hi": (0x0900, 0x097F), "mr": (0x0900, 0x097F), "bn": (0x0980, 0x09FF), "gu": (0x0A80, 0x0AFF), "ta": (0x0B80, 0x0BFF),
           "te": (0x0C00, 0x0C7F), "kn": (0x0C80, 0x0CFF), "ml": (0x0D00, 0x0D7F)}


def fits(text: str, language: str | None) -> bool:
    """Whether a line is in the call's language: it has that language's letters, or on an English call no Indian ones."""

    def written_in(script: tuple[int, int]) -> bool:
        return any(script[0] <= ord(c) <= script[1] for c in text if c not in "।॥")  # Hindi's full stops, used by others too

    own = SCRIPTS.get(base_language(language))
    return written_in(own) if own else not any(written_in(s) for s in SCRIPTS.values())


def filler(language: str | None, n: int = 0, override: list[str] | None = None) -> str:
    options = [s for s in (override or []) if isinstance(s, str) and s.strip() and fits(s, language)]
    options = options or FILLERS[base_language(language)]
    return options[n % len(options)]


def apology(language: str | None, override: str | None = None, whatsapp: bool = False) -> str:
    if isinstance(override, str) and override.strip():
        return override
    return (APOLOGIES_WHATSAPP if whatsapp else APOLOGIES)[base_language(language)]

"""Fixed lines spoken without the LLM: a filler while a tool runs, and the apology when a service fails mid-call.

The persona and script come from the controller; these are only the fallbacks for when the LLM can't speak.
A session may override them with `fillers: [..]` and `apology: ".."`. The default apology promises a WhatsApp
message only when the session says the person consented (`consentWhatsApp: true`); otherwise it promises a call back.

The words are the `voice` catalog (packages/i18n/messages/<locale>/voice.json), shared with the controller, with
English under any key a language lacks. They are read once, at import: a missing English catalog fails at start.
"""

from __future__ import annotations

import json
import logging
from functools import cache
from pathlib import Path

log = logging.getLogger(__name__)

# The codes of packages/i18n (outreach_contacts.language).
LANGUAGES = ("en", "hi", "ta", "te", "kn", "ml", "mr", "bn", "gu")


def base_language(code: str | None) -> str:
    """'hi-IN' / 'hi_IN' / 'HI' -> 'hi'; unset or unknown -> 'en', as resolveRecipientLocale does."""
    c = (code or "").strip().replace("_", "-").split("-")[0].lower()
    return c if c in LANGUAGES else "en"


def _messages_dir() -> Path:
    # Two levels above the package in the image (/app), three in a checkout (the repository root).
    here = Path(__file__).resolve()
    for root in here.parents[2:4]:
        found = root / "packages" / "i18n" / "messages"
        if found.is_dir():
            return found
    raise FileNotFoundError("packages/i18n/messages not found above " + str(here))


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


def filler(language: str | None, n: int = 0, override: list[str] | None = None) -> str:
    options = [s for s in (override or []) if isinstance(s, str) and s.strip()] or FILLERS[base_language(language)]
    return options[n % len(options)]


def apology(language: str | None, override: str | None = None, whatsapp: bool = False) -> str:
    if isinstance(override, str) and override.strip():
        return override
    return (APOLOGIES_WHATSAPP if whatsapp else APOLOGIES)[base_language(language)]

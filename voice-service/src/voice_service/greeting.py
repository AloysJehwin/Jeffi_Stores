"""The greeting, made while the phone rings: its audio, in the call's own voice, and the turn-taking models, so that on
pick-up the first words wait for no provider and no model.

CallService starts it beside the session fetch (`prepare`); for an incoming call, where no phone rings, only the models are
loaded. What failed or isn't ready is done when the call runs, as if nothing had been tried: the greeting is then spoken
live. One of the two says it, never both and never neither. It lives on the call's runtime only; a call nobody answers
drops it.

It also says when to start speaking (conversation.GreetingCue), which words it has answered itself (`answers`), whether it
was heard to its end (`whole`, `broken`), and logs where the time went, one line per call.
"""

from __future__ import annotations

import asyncio
import base64
import io
import re
import time
import unicodedata
import wave
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

from .calls import Call
from .conversation import GreetingCue
from .log import get_logger

if TYPE_CHECKING:
    import httpx

    from .config import Settings
    from .controller import Session
    from .provider_config import VoiceConfig

log = get_logger("voice.greeting")

LINE_RATE = 8000  # what the telephony transports play
MAKE_TIMEOUT_S = 10.0
LOAD_WAIT_S = 2.0
SARVAM_TTS_URL = "https://api.sarvam.ai/text-to-speech"
AZURE_TTS_URL = "https://{region}.tts.speech.microsoft.com/cognitiveservices/v1"

OVERLAP_S = 0.5  # said this early in the greeting, it was said without hearing any of it
WRITTEN_S = 4.0  # this far into the greeting, everything said before it has been transcribed
START_S = 3.5  # Pipecat gives a line up when no audio has come for 3 s; the rest is for audio that came just in time
GIVE_UP_S = 30.0  # from the line opening, whatever holds it up
LIVE_SILENT_S = 3.0  # a Live model asked for it while the phone rings that has said nothing by then won't

_BETWEEN_WORDS = re.compile(r"[\s,.!?;:।॥…'\"“”‘’()–—-]+")


def _words(text: str) -> list[str]:
    return [w for w in _BETWEEN_WORDS.split(unicodedata.normalize("NFC", text.lower())) if w]


# How people pick up the phone, as the speech-to-text writes it, in the languages we call in. A "no", a "don't", a "later" or
# a "busy" belongs in none of these lists: the model must hear it.
HELLOS = frozenset(_words(
    "hello helo hallo halo hullo alo allo hi hey namaste namaskar namaskaram vanakkam "
    "हेलो हैलो हलो हॅलो हेल्लो हैल्लो अलो नमस्ते नमस्कार ஹலோ ஹெலோ ஹல்லோ அலோ வணக்கம் "
    "హలో హెలో హల్లో అలో నమస్తే నమస్కారం ಹಲೋ ಹೆಲೋ ಹಲ್ಲೋ ಅಲೋ ನಮಸ್ತೆ ನಮಸ್ಕಾರ ഹലോ ഹെലോ ഹല്ലോ ആലോ നമസ്കാരം "
    "হ্যালো হেলো নমস্কার নমস্তে હેલો હલો હેલ્લો નમસ્તે નમસ્કાર"
))
YES = frozenset(_words(
    "yes yeah yep ya ok okay haan han haanji ji हाँ हां हा हाँजी हांजी जी ओके यस हो होय ஆமா ஆமாம் ஆமாங்க ம் ஓகே எஸ் "
    "అవును అవునండి ఆ హా ఓకే ఎస్ ಹೌದು ಹಾ ಹಾಂ ಓಕೆ ಎಸ್ അതെ അതേ ആ ഓക്കെ യെസ് হ্যাঁ হাঁ জি ওকে ইয়েস હા હાં જી ઓકે યસ"
))


def _besides(text: str) -> str:
    """What is left of it without the hellos and the yes-words."""
    return " ".join(w for w in _words(text) if w not in HELLOS and w not in YES)


# "Tell me", "who is this". Reduced like what is compared with them: Marathi's yes is a word of the Hindi "कौन बोल रहे हो".
PICK_UPS = frozenset(_besides(p) for p in (
    "tell me, speaking, go ahead, who is this, who's this, who is it, who is speaking, who's speaking, who is calling, "
    "who's calling, who are you, boliye, bolo, bataiye, kaun, kaun hai, sollunga, cheppandi, "
    "बोलिए, बोलिये, बोलो, बताइए, बताइये, बताओ, कहिए, कहिये, कौन, कौन है, कौन बोल रहा है, कौन बोल रहे हैं, कौन बोल रहे हो, "
    "कौन बात कर रहा है, कौन बात कर रहे हैं, आप कौन, आप कौन हैं, आप कौन बोल रहे हैं, "
    "சொல்லுங்க, சொல்லுங்கள், சொல்லு, யாரு, யார், யாருங்க, யாரு பேசுறது, யார் பேசுறது, யாரு பேசறது, யார் பேசறீங்க, "
    "யாரு பேசறீங்க, யாரு பேசுறீங்க, யார் பேசுறீங்க, நீங்க யாரு, நீங்க யார், "
    "చెప్పండి, చెప్పు, ఎవరు, ఎవరండి, ఎవరు మాట్లాడుతున్నారు, ఎవరు మాట్లాడేది, మీరు ఎవరు, మీరెవరు, "
    "ಹೇಳಿ, ಹೇಳು, ಯಾರು, ಯಾರು ಮಾತಾಡ್ತಿರೋದು, ಯಾರು ಮಾತಾಡ್ತಾ ಇರೋದು, ಯಾರು ಮಾತಾಡೋದು, ನೀವು ಯಾರು, "
    "പറയൂ, പറയു, പറഞ്ഞോളൂ, ആരാ, ആരാണ്, ആരാ സംസാരിക്കുന്നത്, ആരാണ് സംസാരിക്കുന്നത്, ആരാ വിളിക്കുന്നത്, "
    "ആരാണ് വിളിക്കുന്നത്, നിങ്ങൾ ആരാ, നിങ്ങൾ ആരാണ്, "
    "बोला, सांगा, कोण, कोण आहे, कोण बोलतंय, कोण बोलतोय, कोण बोलत आहे, आपण कोण, तुम्ही कोण, "
    "বলুন, বলো, বলেন, কে, কে বলছেন, কে কথা বলছেন, আপনি কে, "
    "બોલો, કહો, કોણ, કોણ છે, કોણ બોલે છે, કોણ બોલો છો, તમે કોણ"
).split(","))


# What people answer a goodbye with. Not a "no", a "wait" or a "hello?": the call goes on for them.
BYES = YES | frozenset(_words(
    "thank thanks thankyou you bye goodbye good nice fine sure right alright all great super perfect done noted got welcome "
    "hmm hm mm theek thik accha acha achha dhanyavad shukriya sari seri nandri "
    "ठीक अच्छा बढ़िया सही धन्यवाद शुक्रिया थैंक थैंक्स थैंक्यू थेंक यू बाय चलिए चलो नमस्ते नमस्कार प्रणाम राम जय "
    "रखता रखती रख बरं बरे छान मस्त नक्की चालेल आभार आभारी थँक थँक्स थँक्यू ठेवतो ठेवते "
    "சரி சரிங்க சரிப்பா சரிம்மா சரிங்கம்மா ஓகேங்க ஓக்கே ம்ம் நன்றி நன்றிங்க தேங்க் தேங்க்ஸ் தேங்க்யூ தாங்க் தாங்க்ஸ் தாங்க்யூ யூ "
    "பை பாய் ரைட் ரைட்டு குட் சூப்பர் நல்லது வணக்கம் வைக்கிறேன் வைக்கறேன் வச்சிடுறேன் வச்சிடறேன் "
    "సరే సరేనండి సరేండి అలాగే అలాగేనండి మంచిది సూపర్ థాంక్ థాంక్స్ థాంక్యూ థ్యాంక్ థ్యాంక్స్ థ్యాంక్యూ యూ ధన్యవాదాలు "
    "బై బాయ్ నమస్తే నమస్కారం ఉంటా ఉంటాను పెట్టేస్తున్నా పెట్టేస్తున్నాను "
    "ಸರಿ ಆಯ್ತು ಆಯಿತು ಹೂಂ ಒಳ್ಳೇದು ಸೂಪರ್ ಥ್ಯಾಂಕ್ ಥ್ಯಾಂಕ್ಸ್ ಥ್ಯಾಂಕ್ಯೂ ಥ್ಯಾಂಕ್ಯು ಯೂ ಯು ಧನ್ಯವಾದ ಧನ್ಯವಾದಗಳು ಬೈ ಬಾಯ್ ನಮಸ್ತೆ ನಮಸ್ಕಾರ ಇಡ್ತೀನಿ "
    "ശരി ശരിയെന്നാ ശരിയെന്നാൽ ഓക്കേ ഓകെ ആയിക്കോട്ടെ സൂപ്പർ നന്ദി താങ്ക് താങ്ക്സ് താങ്ക്യൂ താങ്ക്യു യൂ യു ബൈ ബായ് നമസ്കാരം "
    "വെക്കുവാ വയ്ക്കുവാ വെക്കുന്നു വയ്ക്കുന്നു "
    "ঠিক আচ্ছা ভালো ধন্যবাদ থ্যাংক থ্যাংকস থ্যাঙ্ক থ্যাঙ্কস ইউ বাই বায় নমস্কার রাখছি রাখি "
    "ઠીક સારું સારુ સરસ બરાબર ભલે ચાલો આભાર ધન્યવાદ થેંક થેંક્સ થેન્ક થેન્ક્સ થેંક્યુ થેન્ક્યુ યુ બાય નમસ્તે આવજો મૂકું જય"
))
# What goes with it and is none by itself ("Sir?", "Too much.", "Evening.").
WITH_BYE = frozenset(_words(
    "sir madam mam maam ma am bhai anna akka that s re it was talking to too same so very much a lot have day night evening see hai "
    "सर मैडम मैम मॅडम भाई भैया दीदी दादा भाऊ ताई सो मच बहुत खूप है हूँ हूं रहा रही आहे श्री कृष्णा "
    "சார் மேடம் மா பா அம்மா அண்ணா அக்கா தம்பி ஐயா சோ மச் ரொம்ப நைட் ஆங் ஹா "
    "సార్ సర్ మేడం మేడమ్ అండి గారు అన్నా అమ్మా సో మచ్ చాలా ಸರ್ ಸಾರ್ ಮೇಡಂ ಮಾ ಅಣ್ಣ ಸೋ ಮಚ್ ತುಂಬಾ ಬಿಡಿ "
    "സാർ സർ മാഡം ചേട്ടാ ചേച്ചി സോ മച്ച് വളരെ എന്നാ എന്നാൽ স্যার ম্যাডাম দাদা দিদি ভাই সো মাচ অনেক আছে থাকবেন "
    "સર મેડમ ભાઈ બેન સો મચ ખૂબ છે છું શ્રી કૃષ્ણ કૃષ્ણા સ્વામિનારાયણ"
))


def says_bye(text: str) -> bool:
    """An "ok, thank you, bye", which needs no answer: no question ("Yes?"), and nothing we don't know."""
    words = [w for w in _words(text) if w not in WITH_BYE]
    return bool(words) and "?" not in text and all(w in BYES for w in words)


def only_hello(text: str) -> bool:
    words = _words(text)
    return bool(words) and all(w in HELLOS for w in words)


def picks_up(text: str) -> bool:
    """A hello, a yes, "tell me", "who is this": at most one of PICK_UPS, and nothing we don't know."""
    rest = _besides(text)
    return rest in PICK_UPS if rest else bool(_words(text))


@dataclass(frozen=True)
class ReadyAudio:
    text: str
    engine: str
    pcm: bytes  # 16-bit mono at LINE_RATE


async def make_audio(
    http: httpx.AsyncClient, cfg: VoiceConfig, settings: Settings, session: Session, call: Call, text: str | None = None
) -> ReadyAudio:
    """The greeting (or `text`) as the call itself would speak it: engine, model, voice, language, speed. Its characters are spent once
    the provider is asked, whether or not anyone waits for the answer; a request that failed gives them back."""
    from .pipeline import call_tts

    tts, engine, row = call_tts(cfg, settings, session)  # built for its settings: this one never connects
    speech = azure_speech if engine == "azure" else sarvam_speech
    text = session.greeting if text is None else text
    spend(call, row, len(text))
    try:
        pcm = await speech(http, cfg, tts, text)
        if not pcm:
            raise ValueError("no audio")
    except Exception:
        spend(call, row, -len(text))
        raise
    return ReadyAudio(text, engine, pcm)


def spend(call: Call, row: dict[str, Any], chars: int) -> None:
    """Into the call's speech usage: `row`, until the pipeline has put its own there."""
    used = call.usage.setdefault("tts", row)
    used["chars"] += chars
    if used is row and not row["chars"]:
        del call.usage["tts"]


async def sarvam_speech(http: httpx.AsyncClient, cfg: VoiceConfig, tts: Any, text: str) -> bytes:
    st = tts._settings
    body = {
        "text": text,
        "target_language_code": st.language,
        "speaker": st.voice,
        "model": st.model,
        "pace": st.pace,
        "enable_preprocessing": st.enable_preprocessing,
        "speech_sample_rate": LINE_RATE,
    }
    for k in ("pitch", "loudness", "temperature"):
        if getattr(tts._config, f"supports_{k}") and getattr(st, k) is not None:
            body[k] = getattr(st, k)
    r = await http.post(SARVAM_TTS_URL, headers={"api-subscription-key": cfg.sarvam_api_key}, json=body, timeout=MAKE_TIMEOUT_S)
    r.raise_for_status()
    return wav_pcm(r.json()["audios"])


async def azure_speech(http: httpx.AsyncClient, cfg: VoiceConfig, tts: Any, text: str) -> bytes:
    r = await http.post(
        AZURE_TTS_URL.format(region=cfg.azure_region),
        headers={
            "Ocp-Apim-Subscription-Key": cfg.azure_api_key,
            "Content-Type": "application/ssml+xml",
            "X-Microsoft-OutputFormat": "raw-8khz-16bit-mono-pcm",
        },
        content=tts._construct_ssml(text).encode(),
        timeout=MAKE_TIMEOUT_S,
    )
    r.raise_for_status()
    return r.content


def wav_pcm(parts: list[str]) -> bytes:
    """The samples of base64 WAV files that follow each other."""
    pcm = b""
    for part in parts:
        with wave.open(io.BytesIO(base64.b64decode(part))) as w:
            # Another rate would tie the call's one output resampler to it and break the lines after this one.
            if (w.getnchannels(), w.getsampwidth(), w.getframerate()) != (1, 2, LINE_RATE):
                raise ValueError("not 16-bit mono audio at the line rate")
            pcm += w.readframes(w.getnframes())
    return pcm


@dataclass
class Greeting:
    """One call's greeting, from the first ring to its first word. A new one has nothing ready and waits for nothing."""

    call: Call | None = None
    cue: GreetingCue = field(default_factory=GreetingCue)
    over: bool = False  # the call is ending: don't start it any more
    broken: bool = False  # its voice broke off: the recording notice may not have been heard
    models: dict[str, Any] = field(default_factory=dict)  # "pipeline": (VAD, Smart Turn) | "live": VAD, "llm": Claude's client
    reactions: Any = None  # reactions.Reactions, made along with it
    live: Any = None  # gateway_live.LiveAhead, asked for the greeting and holding what the model says
    live_refused: str | None = None  # why there is none
    source: str | None = None  # "ready" (made ahead) | "live"
    line: str | None = None  # its audio context, when the pipeline's text-to-speech says it
    connect_s: float = 0.0  # on top of START_S, for a voice that connects only once it has the line
    whole: bool = False  # its end is sure: made ahead, played to it, or the Live model has said it all
    made_ms: int | None = None
    # Monotonic times.
    picked_up_at: float | None = None
    opened_at: float | None = None
    pipeline_at: float | None = None
    due_at: float | None = None
    queued_at: float | None = None
    started_at: float | None = None
    finished_at: float | None = None
    _answered: str | None = None
    _changed: asyncio.Event = field(default_factory=asyncio.Event)
    _live_tried: asyncio.Event = field(default_factory=asyncio.Event)
    _voice: asyncio.Task[ReadyAudio | None] | None = None
    _loading: asyncio.Task[None] | None = None
    _reading: asyncio.Task[None] | None = None
    _dropping: asyncio.Task[None] | None = None  # the closing of a Live session that said nothing
    _closing: asyncio.Task[None] | None = None
    _logged: bool = False

    # ── while it rings ──

    async def _make(self, cfg: VoiceConfig, s: Settings, session_task: asyncio.Task[Session], http: httpx.AsyncClient) -> ReadyAudio | None:
        """One attempt; None (and a warning) leaves the greeting to be spoken live."""
        from .live_engine import live_wanted

        try:
            session = await asyncio.shield(session_task)
            if not session.greeting.strip():
                return None
            if live_wanted(session):
                await self._hold_live(s, session)  # comes back only when there is no such session: the pipeline takes the call
                self._live_tried.set()
            t0 = time.monotonic()
            audio = await make_audio(http, cfg, s, session, self.call)
        except Exception as e:  # noqa: BLE001
            status = getattr(getattr(e, "response", None), "status_code", None)
            log.warning("greeting not prepared, it will be spoken live", callId=self.call.call_id, error=type(e).__name__, status=status)
            return None
        finally:
            self._live_tried.set()
        self.made_ms = round((time.monotonic() - t0) * 1000)
        return audio

    async def _hold_live(self, s: Settings, session: Session) -> None:
        """Opens the call's Gemini Live session, asks it for the greeting and holds both until the call takes them: once it
        has begun to say it (take_live cancels the wait). Returns when it was refused, said nothing for LIVE_SILENT_S, or was
        lost before the call took it."""
        from websockets.exceptions import ConnectionClosed

        from . import live_engine as le
        from .gateway_live import LiveAhead, close_reason

        client, self.live_refused = await le.connect(self.call, s, session, LiveAhead)
        if client is None:
            return
        self.live = client
        try:
            await client.text(le.GREETING_PROMPT.format(text=session.greeting))
        except ConnectionClosed:
            pass  # closed() reports it
        if await client.silent(LIVE_SILENT_S):
            self.live, self.live_refused = None, "no_greeting"
            log.warning("live session said nothing when asked for the greeting", callId=self.call.call_id)
            self._dropping = asyncio.ensure_future(self._end_live(client, dropped=True))  # the audio doesn't wait for it
            return
        if client.audio_ms is not None:
            self._live_tried.set()
        await client.closed()
        self.live, self.live_refused = None, close_reason(client.close_code)
        le.count_live(self.call, client.final_usage, dropped=True)

    async def _end_live(self, client: Any, dropped: bool = False) -> None:
        from .live_engine import count_live

        await client.close()
        count_live(self.call, client.final_usage, dropped)

    async def _load(self, s: Settings, session_task: asyncio.Task[Session]) -> None:
        """This call's own turn-taking models (ONNX sessions), loaded off the event loop."""
        from . import live_engine as le
        from . import pipeline as pl

        try:
            session = await asyncio.shield(session_task)
            kind, load = ("live", le.live_vad) if le.live_wanted(session) else ("pipeline", pl.turn_models)
            self.models[kind] = await asyncio.to_thread(load, s)
        except Exception as e:  # noqa: BLE001
            log.warning("turn models not loaded ahead", callId=self.call.call_id, error=type(e).__name__)

    async def _read(self, cfg: VoiceConfig, s: Settings, session_task: asyncio.Task[Session]) -> None:
        """Claude reads the prompt and the tools, over the connection the call then talks on."""
        from . import model
        from . import pipeline as pl
        from .live_engine import live_wanted

        try:
            session = await asyncio.shield(session_task)
            if live_wanted(session):
                return
            self.models["llm"] = client = pl.build_llm_client(cfg)
            model.book(self.call.usage, await model.read_ahead(cfg, s, session, client))
        except Exception as e:  # noqa: BLE001
            log.warning("prompt not read ahead", callId=self.call.call_id, error=type(e).__name__)

    # ── when it is picked up ──

    def open(self, now: float, s: Settings, picked_up_at: float) -> None:
        """The media stream is open: the wait for the right moment starts."""
        self.opened_at, self.picked_up_at = now, picked_up_at
        self.cue = GreetingCue(s.greeting_delay_s, s.greeting_pause_s, s.greeting_max_wait_s, s.turn_silence_s, opened_at=now)

    async def loaded(self) -> None:
        """Lets models still loading finish rather than load them twice."""
        if self._loading is not None:
            await asyncio.wait({self._loading}, timeout=LOAD_WAIT_S)

    def heard(self, voice: bool, now: float) -> None:
        """The next window of the caller's audio, with a voice in it or not (speech_services.CallVAD)."""
        if self.cue.on_window(voice, now):
            self._changed.set()

    async def my_turn(self) -> bool:
        """Waits for the moment to start speaking; False when the call ends first."""
        self.cue.listening_at = time.monotonic()
        while not self.over:
            left = self.cue.wait_s(time.monotonic())
            if left <= 0:
                self.due_at = time.monotonic()
                return True
            self._changed.clear()
            try:
                await asyncio.wait_for(self._changed.wait(), left)
            except TimeoutError:
                pass
        return False

    async def take_audio(self, engine: str, grace_s: float) -> ReadyAudio | None:
        """The audio, if it is there within `grace_s`. None: speak it live; audio still being made is dropped."""
        if self._voice is None:
            return None
        await asyncio.wait({self._voice}, timeout=grace_s)
        if not self._voice.done() or self._voice.cancelled():
            self._voice.cancel()
            return None
        audio = self._voice.result()
        return audio if audio is not None and audio.engine == engine else None

    async def take_live(self) -> tuple[Any, str | None]:
        """The Live session that has begun its greeting, or None and why; (None, None): none was tried."""
        if self._voice is None:
            return None, None
        if not self._voice.done():
            await self._live_tried.wait()
        if self.live is not None:
            self._voice.cancel()  # it only watched over the session
        return self.live, self.live_refused

    def started(self, now: float) -> None:
        """Its first audio went out."""
        if self.started_at is None:
            self.started_at = now
            self._changed.set()
            self.log_timing()

    def voice_started(self, line: str | None) -> None:
        """The pipeline's voice began a line. The first is the greeting: nothing is said before it."""
        if self.queued_at is not None and self.line is None:
            self.line = line

    def voice_ended(self, line: str | None) -> None:
        """`line` has played to the end its voice gave it. Before its first sound Pipecat has only stopped waiting for one."""
        if line is not None and line == self.line and self.started_at is not None and not self.broken:
            self.whole = True

    def voice_broke(self, line: str) -> None:
        """It failed or went quiet in `line`. When that is the greeting (told before voice_started, or after), it is broken
        off; one made ahead is whole whatever happens to its voice."""
        if self.source == "live" and self.queued_at is not None and not self.whole and self.line in (None, line):
            self.broken = True

    @property
    def to_come(self) -> bool:
        """The line is open and it hasn't been heard yet: nothing else may be said."""
        return self.opened_at is not None and self.started_at is None

    async def under_way(self) -> bool:
        """Waits until it is heard; False when the call ends first, as it does over a greeting that is `lost`."""
        while self.started_at is None and not self.over:
            self._changed.clear()
            await self._changed.wait()
        return self.started_at is not None

    def lost(self, now: float) -> bool:
        """It had its turn and no audio came for it, or its turn never came."""
        if self.started_at is not None:
            return False
        limit = START_S if self.broken else START_S + self.connect_s
        no_sound = self.queued_at is not None and now - self.queued_at >= limit
        return no_sound or (self.opened_at is not None and now - self.opened_at >= GIVE_UP_S)

    def answers(self, said: str, now: float) -> bool:
        """It is the reply to `said`, all they have said so far: a hello, before it or over it, or another way to pick up
        the phone, said before it began (over it, a yes may be the answer to its question). The model's own would play right
        behind it, two turns in a row. Any other words are the model's, they may be "don't call me again". For the same
        words the answer stays yes, whoever asks (ReplyHold, and the observer that would miss the reply), and in either
        order."""
        if said == self._answered:
            return True
        if self.finished_at is not None or self.lost(now):
            return False
        if not (only_hello(said) or (self._came_first(now) and picks_up(said))):
            return False
        self._answered = said
        return True

    def _came_first(self, now: float) -> bool:
        """They spoke before it began and not since. Words written down late may be newer than the voice detection knows."""
        if self.started_at is None:
            return True
        until = self.cue.spoke_until
        return until is not None and until <= self.started_at + OVERLAP_S and now <= self.started_at + WRITTEN_S

    # ── the end ──

    def stop(self) -> None:
        """The call is ending: a greeting that hasn't started won't."""
        self.over = True
        self._changed.set()

    async def close(self) -> None:
        """The call is over, or nobody answered: what is still being made is dropped, and its Live session (closed already
        when the call used it) ends, with what it spent. Every caller waits for the one closing."""
        if self._closing is None:
            self._closing = asyncio.ensure_future(self._close())
        await asyncio.shield(self._closing)

    async def _close(self) -> None:
        self.stop()
        client, self.live = self.live, None
        for t in (self._voice, self._loading, self._reading, self.reactions and self.reactions._making):
            if t is not None:
                t.cancel()
        if client is not None:
            await self._end_live(client)
        if self._dropping is not None:
            await asyncio.wait({self._dropping})

    def log_timing(self) -> None:
        """Where the time before the first word went, in ms from the line opening. Once per call."""
        if self._logged or self.opened_at is None:
            return
        self._logged = True
        opened = self.opened_at

        def ms(t: float | None) -> int | None:
            return None if t is None else round((t - opened) * 1000)

        log.info(
            "greeting timing", callId=self.call.call_id if self.call else None, pickedUpMs=ms(self.picked_up_at),
            pipelineStartedMs=ms(self.pipeline_at), helloEndedMs=ms(self.cue.hello_ended_at), dueMs=ms(self.due_at),
            greetingStartedMs=ms(self.started_at), audio=self.source, madeMs=self.made_ms,
        )


def prepare(call: Call, cfg: VoiceConfig, settings: Settings, session_task: asyncio.Task[Session], http: httpx.AsyncClient) -> Greeting:
    """Starts making this call's greeting; the audio waits for the session, which says what to say and in which voice. An
    incoming call is on the line already: its audio, or its Live session, would come too late and be paid for twice."""
    from . import reactions

    g = Greeting(call=call)
    if not call.inbound:
        g._voice = asyncio.ensure_future(g._make(cfg, settings, session_task, http))
    g.reactions = reactions.prepare(call, cfg, settings, session_task, http, g._voice)
    g._loading = asyncio.ensure_future(g._load(settings, session_task))
    g._reading = asyncio.ensure_future(g._read(cfg, settings, session_task))
    return g

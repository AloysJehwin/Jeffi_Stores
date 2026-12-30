"""Env-driven settings. No secrets in code: keys come from the environment (a k8s Secret in the cluster)."""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass, field

PROVIDERS = ("exotel", "twilio")
SPEECH_ENGINES = ("sarvam", "azure")
# What a workflow's AI Agent may pick for its call (controller node-manifest/attach.ts AGENT_MODELS); anything else keeps
# the configured model.
LLM_MODELS = frozenset({"claude-haiku-5-5", "claude-sonnet-5-5"})
LLM_EFFORTS = frozenset({"low", "medium", "high"})
DEFAULT_AZURE_REGION = "centralindia"


def _num(env: Mapping[str, str], key: str, default: float) -> float:
    raw = env.get(key, "").strip()
    return float(raw) if raw else default


def _int(env: Mapping[str, str], key: str, default: int) -> int:
    return int(_num(env, key, default))


def speech_engine(raw: object, default: str = "sarvam") -> str:
    v = raw.strip().lower() if isinstance(raw, str) else ""
    return v if v in SPEECH_ENGINES else default


def _sensitivity(raw: object) -> str:
    v = raw.strip().lower() if isinstance(raw, str) else ""
    return v if v in ("high", "low") else ""


def parse_numbers(raw: str) -> frozenset[str]:
    """Comma/space separated E.164 numbers, normalised (spaces and dashes dropped)."""
    out = set()
    for part in raw.replace(";", ",").replace(" ", ",").split(","):
        n = normalize_number(part)
        if n:
            out.add(n)
    return frozenset(out)


def normalize_number(raw: str | None) -> str:
    if not raw:
        return ""
    s = "".join(ch for ch in raw.strip() if ch.isdigit() or ch == "+")
    return s


@dataclass(frozen=True)
class Settings:
    telephony_provider: str = "exotel"
    public_base_url: str = ""
    controller_url: str = ""
    service_secret: str = ""
    max_concurrent_calls: int = 2
    test_numbers: frozenset[str] = field(default_factory=frozenset)
    # Telephony timing.
    ring_timeout_s: int = 35
    # How long to wait for the controller's call session; a dev server compiling the route needs longer.
    session_timeout_s: float = 5.0
    max_call_ceiling_s: int = 900
    # Speech + LLM.
    sarvam_api_key: str = ""
    # Azure AI Speech: the alternative STT/TTS engine, and Sarvam's fallback.
    azure_speech_key: str = ""
    azure_speech_region: str = DEFAULT_AZURE_REGION
    stt_provider: str = "sarvam"
    tts_provider: str = "sarvam"
    anthropic_api_key: str = ""
    # Claude via workload identity federation (preferred over the key); the token file is renewed by a sidecar.
    anthropic_organization_id: str = ""
    anthropic_workspace_id: str = ""
    anthropic_service_account_id: str = ""
    anthropic_federation_rule_id: str = ""
    anthropic_identity_token_file: str = ""
    llm_model: str = "claude-haiku-5-5"
    llm_effort: str = "low"
    llm_max_tokens: int = 400
    stt_model: str = "saaras:v4"
    stt_mode: str = "codemix"  # as they said it: everyday words, the English ones in English, numbers in digits
    # Our name as a recognition hint (saaras:v4 keyterms). Off until a test call shows Sarvam takes it: if it refused the
    # parameter, the speech-to-text would not connect at all.
    stt_name_hint: bool = False
    tts_model: str = "bulbul:v4-flash"  # only for a call that names no voice: a voice names its model (speech.sarvam_pick)
    # Sarvam delivery: pace 0.5-2.0; temperature 0.01-1.0 (bulbul:v3), higher is livelier.
    tts_pace: float = 1.05
    tts_temperature: float = 0.75
    # Turn-taking knobs (README: latency tuning).
    vad_start_s: float = 0.2
    turn_silence_s: float = 0.2  # then the turn model says whether they have finished (turn_taking.py)
    turn_max_wait_s: float = 0.6  # and this much more at most: too early costs a short word only (reactions.py)
    # When the greeting starts (conversation.GreetingCue): this long after the line opens when they are silent, `pause`
    # after their hello (over once they are quiet for turn_silence_s), never later than `max_wait`. `grace` = how much
    # longer to wait for its audio.
    greeting_delay_s: float = 0.4
    greeting_pause_s: float = 0.3
    greeting_max_wait_s: float = 2.0
    greeting_grace_s: float = 0.3
    reactions: bool = True  # a short word the moment they have finished (reactions.py)
    filler_after_s: float = 1.8
    dead_air_s: float = 3.0
    voicemail_window_s: float = 8.0
    tool_timeout_s: float = 20.0
    # Provider watch (conversation.ProviderWatch).
    llm_first_token_s: float = 8.0
    stt_miss_speech_s: float = 1.5
    # Gemini Live through the AI gateway (live_engine.py), for sessions whose voiceEngine asks for it.
    ai_gateway_url: str = ""
    ai_gateway_token: str = ""
    live_model: str = "gemini-4-live"
    live_voice: str = "Sulafat"  # a woman's, as the persona's names are
    live_silence_ms: int = 200
    live_prefix_ms: int = 100
    live_start_sensitivity: str = ""  # high | low; empty = the provider's default
    live_end_sensitivity: str = "high"
    live_greeting_timeout_s: float = 8.0
    # Exotel.
    exotel_sid: str = ""
    exotel_api_key: str = ""
    exotel_api_token: str = ""
    exotel_subdomain: str = "api.in.exotel.com"
    exotel_app_id: str = ""
    exotel_caller_id: str = ""
    # Twilio (test calls only).
    twilio_account_sid: str = ""
    twilio_auth_token: str = ""
    twilio_voice_from: str = ""
    # Recording.
    s3_bucket: str = ""
    s3_key_prefix: str = ""
    aws_region: str = "ap-south-1"
    # Process.
    state_dir: str = "/tmp/voice-service"
    ws_key: str = ""
    # SIGTERM: how long live calls may run on before the rest are ended (0 = stop at once, as plain uvicorn).
    drain_s: float = 20.0
    # More than one replica (routing.py): both set = calls are routed between pods through Redis.
    redis_url: str = ""
    pod_ip: str = ""
    log_level: str = "INFO"

    @property
    def ws_base_url(self) -> str:
        base = self.public_base_url.rstrip("/")
        if base.startswith("https://"):
            return "wss://" + base[len("https://") :]
        if base.startswith("http://"):
            return "ws://" + base[len("http://") :]
        return base

    @property
    def routed(self) -> bool:
        return bool(self.redis_url and self.pod_ip)

    def missing_base(self) -> list[str]:
        """Env the service itself needs (provider keys come from provider_config); /calls refuses while missing."""
        need = {
            "PUBLIC_BASE_URL": self.public_base_url,
            "CONTROLLER_URL": self.controller_url,
            "SERVICE_AUTH_SECRET": self.service_secret,
        }
        return sorted(k for k, v in need.items() if not v)


def load_settings(env: Mapping[str, str] | None = None) -> Settings:
    e = dict(os.environ if env is None else env)
    provider = e.get("TELEPHONY_PROVIDER", "exotel").strip().lower() or "exotel"
    if provider not in PROVIDERS:
        raise ValueError(f"TELEPHONY_PROVIDER must be one of {', '.join(PROVIDERS)}")
    return Settings(
        telephony_provider=provider,
        public_base_url=e.get("PUBLIC_BASE_URL", "").rstrip("/"),
        controller_url=e.get("CONTROLLER_URL", "").rstrip("/"),
        # The repo's shared service-to-service secret (infra/shared/service-auth); SERVICE_TOKEN_SECRET is an alias.
        service_secret=e.get("SERVICE_AUTH_SECRET") or e.get("SERVICE_TOKEN_SECRET", ""),
        max_concurrent_calls=max(1, _int(e, "MAX_CONCURRENT_CALLS", 2)),
        test_numbers=parse_numbers(e.get("TEST_NUMBERS", "")),
        ring_timeout_s=_int(e, "VOICE_RING_TIMEOUT_S", 35),
        session_timeout_s=float(max(1, _int(e, "VOICE_SESSION_TIMEOUT_S", 5))),
        max_call_ceiling_s=_int(e, "VOICE_MAX_CALL_S", 900),
        sarvam_api_key=e.get("SARVAM_API_KEY", ""),
        azure_speech_key=e.get("AZURE_SPEECH_KEY", "").strip(),
        azure_speech_region=e.get("AZURE_SPEECH_REGION", "").strip().lower() or DEFAULT_AZURE_REGION,
        stt_provider=speech_engine(e.get("VOICE_STT_PROVIDER")),
        tts_provider=speech_engine(e.get("VOICE_TTS_PROVIDER")),
        anthropic_api_key=e.get("ANTHROPIC_API_KEY", ""),
        anthropic_organization_id=e.get("ANTHROPIC_ORGANIZATION_ID", "").strip(),
        anthropic_workspace_id=e.get("ANTHROPIC_WORKSPACE_ID", "").strip(),
        anthropic_service_account_id=e.get("ANTHROPIC_SERVICE_ACCOUNT_ID", "").strip(),
        anthropic_federation_rule_id=e.get("ANTHROPIC_FEDERATION_RULE_ID", "").strip(),
        anthropic_identity_token_file=e.get("ANTHROPIC_IDENTITY_TOKEN_FILE", "").strip(),
        llm_model=e.get("VOICE_LLM_MODEL", "") or "claude-haiku-5-5",
        llm_effort=e.get("VOICE_LLM_EFFORT", "") or "low",
        llm_max_tokens=_int(e, "VOICE_LLM_MAX_TOKENS", 400),
        stt_model=e.get("VOICE_STT_MODEL", "") or "saaras:v4",
        stt_mode=e.get("VOICE_STT_MODE", "") or "codemix",
        stt_name_hint=e.get("VOICE_STT_NAME_HINT", "").strip().lower() == "true",
        tts_model=e.get("VOICE_TTS_MODEL", "") or "bulbul:v4-flash",
        tts_pace=min(2.0, max(0.5, _num(e, "VOICE_TTS_PACE", 1.05))),
        tts_temperature=min(1.0, max(0.01, _num(e, "VOICE_TTS_TEMPERATURE", 0.75))),
        vad_start_s=_num(e, "VOICE_VAD_START_S", 0.2),
        turn_silence_s=_num(e, "VOICE_TURN_SILENCE_S", 0.2),
        turn_max_wait_s=_num(e, "VOICE_TURN_MAX_WAIT_S", 0.6),
        greeting_delay_s=max(0.0, _num(e, "VOICE_GREETING_DELAY_S", 0.4)),
        greeting_pause_s=max(0.0, _num(e, "VOICE_GREETING_PAUSE_S", 0.3)),
        greeting_max_wait_s=max(0.0, _num(e, "VOICE_GREETING_MAX_WAIT_S", 2.0)),
        greeting_grace_s=max(0.0, _num(e, "VOICE_GREETING_GRACE_S", 0.3)),
        reactions=e.get("VOICE_REACTIONS", "true").strip().lower() != "false",
        filler_after_s=_num(e, "VOICE_FILLER_AFTER_S", 1.8),
        dead_air_s=_num(e, "VOICE_DEAD_AIR_S", 3.0),
        voicemail_window_s=_num(e, "VOICE_VOICEMAIL_WINDOW_S", 8.0),
        tool_timeout_s=_num(e, "VOICE_TOOL_TIMEOUT_S", 20.0),
        llm_first_token_s=_num(e, "VOICE_LLM_FIRST_TOKEN_S", 8.0),
        stt_miss_speech_s=_num(e, "VOICE_STT_MISS_SPEECH_S", 1.5),
        ai_gateway_url=e.get("AI_GATEWAY_URL", "").strip().rstrip("/"),
        ai_gateway_token=e.get("AI_GATEWAY_TOKEN", "").strip(),
        live_model=e.get("VOICE_LIVE_MODEL", "").strip() or "gemini-4-live",
        live_voice=e.get("VOICE_LIVE_VOICE", "Sulafat").strip(),
        live_silence_ms=max(0, _int(e, "VOICE_LIVE_SILENCE_MS", 200)),
        live_prefix_ms=max(0, _int(e, "VOICE_LIVE_PREFIX_MS", 100)),
        live_start_sensitivity=_sensitivity(e.get("VOICE_LIVE_START_SENSITIVITY")),
        live_end_sensitivity=_sensitivity(e.get("VOICE_LIVE_END_SENSITIVITY", "high")),
        live_greeting_timeout_s=max(2.0, _num(e, "VOICE_LIVE_GREETING_TIMEOUT_S", 8.0)),
        exotel_sid=e.get("EXOTEL_SID", ""),
        exotel_api_key=e.get("EXOTEL_API_KEY", ""),
        exotel_api_token=e.get("EXOTEL_API_TOKEN", ""),
        exotel_subdomain=e.get("EXOTEL_SUBDOMAIN", "") or "api.in.exotel.com",
        exotel_app_id=e.get("EXOTEL_APP_ID", ""),
        exotel_caller_id=normalize_number(e.get("EXOTEL_CALLER_ID", "")),
        twilio_account_sid=e.get("TWILIO_ACCOUNT_SID", ""),
        twilio_auth_token=e.get("TWILIO_AUTH_TOKEN", ""),
        twilio_voice_from=normalize_number(e.get("TWILIO_VOICE_FROM", "")),
        s3_bucket=e.get("S3_BUCKET") or e.get("S3_BUCKET_NAME", ""),
        s3_key_prefix=e.get("S3_KEY_PREFIX", "").strip("/"),
        aws_region=e.get("AWS_REGION") or e.get("AWS_DEFAULT_REGION", "") or "ap-south-1",
        state_dir=e.get("VOICE_STATE_DIR", "") or "/tmp/voice-service",
        ws_key=e.get("VOICE_WS_KEY", ""),
        drain_s=max(0.0, _num(e, "VOICE_DRAIN_S", _num(e, "SHUTDOWN_GRACE_MS", 20_000) / 1000)),
        redis_url=e.get("REDIS_URL", "").strip(),
        pod_ip=e.get("POD_IP", "").strip(),
        log_level=(e.get("LOG_LEVEL", "") or "INFO").upper(),
    )


def load_secret_env(secret_id: str, region: str | None = None, fallback_id: str | None = None) -> dict[str, str]:
    """Optional: read a JSON secret (SM_SECRET_ID) from Secrets Manager or Key Vault (SECRETS_BACKEND), as the Node
    services do."""
    from .secret_store import load_secret_env as load

    return load(secret_id, region, env=os.environ, fallback_id=fallback_id)


def bootstrap_env() -> None:
    """Fill missing env keys from SM_SECRET_ID when it is set; explicit env always wins. SECRETS_BACKEND=env: the
    environment already holds them."""
    secret_id = os.environ.get("SM_SECRET_ID")
    if not secret_id or os.environ.get("SECRETS_BACKEND") == "env":
        return
    values = load_secret_env(secret_id, os.environ.get("AWS_REGION") or None, os.environ.get("SM_SECRET_FALLBACK_ID") or None)
    for k, v in values.items():
        os.environ.setdefault(k, v)

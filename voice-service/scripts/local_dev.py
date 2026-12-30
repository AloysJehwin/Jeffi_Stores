"""Run voice-service locally for real test calls (README: Local development).

Loads the keys it needs from the repo's .env.local and .env.local.overrides (overrides win, explicit env wins over
both; values are never printed), opens a tunnel (cloudflared quick tunnel, else ngrok) as PUBLIC_BASE_URL unless one is set, keeps the
local WIF token for Claude renewed, then runs the service on PORT (default 8091; 8080 is often taken).

    voice-service/.venv/bin/python voice-service/scripts/local_dev.py

Point the controller at it with VOICE_SERVICE_URL=http://localhost:8091.
"""

from __future__ import annotations

import os
import re
import secrets
import shutil
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

SERVICE = Path(__file__).resolve().parents[1]
REPO = SERVICE.parent
KEYS = (
    "SERVICE_AUTH_SECRET",
    "SARVAM_API_KEY",
    "AZURE_SPEECH_KEY",
    "AZURE_SPEECH_REGION",
    "TWILIO_ACCOUNT_SID",
    "TWILIO_AUTH_TOKEN",
    "EXOTEL_SID",
    "EXOTEL_API_KEY",
    "EXOTEL_API_TOKEN",
    "EXOTEL_SUBDOMAIN",
    "ANTHROPIC_ORGANIZATION_ID",
    "ANTHROPIC_WORKSPACE_ID",
    "ANTHROPIC_SERVICE_ACCOUNT_ID",
    "ANTHROPIC_FEDERATION_RULE_ID",
)
TOKEN_FILE = Path.home() / ".jeffi" / "wif" / "token"
TUNNEL_URL = re.compile(r"https://[a-z0-9]+(?:-[a-z0-9]+)+\.trycloudflare\.com")


def read_env_file(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if not path.is_file():
        return out
    for line in path.read_text().splitlines():
        m = re.match(r"^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$", line)
        if m:
            v = m.group(2).strip()
            if len(v) >= 2 and v[0] == v[-1] and v[0] in "'\"":
                v = v[1:-1]
            out[m.group(1)] = v
    return out


def service_env() -> dict[str, str]:
    files: dict[str, str] = {}
    for name in (".env.local", ".env.local.overrides"):
        files.update(read_env_file(REPO / name))
    env = dict(os.environ)
    for k in KEYS:
        if not env.get(k) and files.get(k):
            env[k] = files[k]
    env.setdefault("PORT", "8091")
    env.setdefault("CONTROLLER_URL", "http://localhost:3013")
    env.setdefault("VOICE_SESSION_TIMEOUT_S", "20")  # next dev compiles the session route on its first call
    env.setdefault("TELEPHONY_PROVIDER", "twilio")
    env.setdefault("ANTHROPIC_IDENTITY_TOKEN_FILE", str(TOKEN_FILE))
    env.setdefault("VOICE_WS_KEY", secrets.token_urlsafe(24))
    env.setdefault("VOICE_STATE_DIR", "/tmp/voice-service-local")
    env.setdefault("SECRETS_BACKEND", "env")
    env["PYTHONPATH"] = str(SERVICE / "src")
    missing = [k for k in ("SERVICE_AUTH_SECRET", "SARVAM_API_KEY", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN") if not env.get(k)]
    if missing:
        print(f"[local-dev] missing in .env.local: {', '.join(missing)}", flush=True)
    return env


TUNNELS = {
    # name: (command, stream holding the URL, URL pattern)
    "cloudflared": (["tunnel", "--no-autoupdate", "--url", "http://localhost:{port}"], "stderr", TUNNEL_URL),
    "ngrok": (["http", "{port}", "--log", "stdout", "--log-format", "json"], "stdout", re.compile(r'"url":"(https://[^"]+)"')),
}


def try_tunnel(name: str, port: str, children: list[subprocess.Popen]) -> str | None:
    exe = shutil.which(name)
    if not exe:
        return None
    args, stream, pattern = TUNNELS[name]
    pipe = {"stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL, stream: subprocess.PIPE}
    proc = subprocess.Popen([exe, *(a.format(port=port) for a in args)], text=True, **pipe)
    found: list[str] = []

    def pump() -> None:
        for line in getattr(proc, stream):
            if not found and (m := pattern.search(line)):
                found.append(m.group(m.lastindex or 0))

    threading.Thread(target=pump, daemon=True).start()
    deadline = time.monotonic() + 30
    while not found and time.monotonic() < deadline and proc.poll() is None:
        time.sleep(0.25)
    if not found:
        proc.terminate()
        print(f"[local-dev] {name}: no tunnel URL", flush=True)
        return None
    children.append(proc)
    return found[0]


def start_tunnel(port: str, children: list[subprocess.Popen]) -> str:
    """VOICE_TUNNEL=cloudflared|ngrok picks one; by default cloudflared, then ngrok."""
    order = [os.environ["VOICE_TUNNEL"]] if os.environ.get("VOICE_TUNNEL") in TUNNELS else list(TUNNELS)
    for name in order:
        if url := try_tunnel(name, port, children):
            return url
    sys.exit("[local-dev] no tunnel (cloudflared/ngrok); set PUBLIC_BASE_URL to a public https URL for this port")


def renew_token(children: list[subprocess.Popen]) -> None:
    """Keeps ~/.jeffi/wif/token fresh for as long as this runs (1 h tokens, renewed every 30 min)."""
    script = REPO / "ai-gateway-service" / "scripts" / "local-wif-token.mjs"
    node = shutil.which("node")
    if script.is_file() and node:
        children.append(subprocess.Popen([node, str(script), "mint", "--watch"], cwd=REPO))


def main() -> None:
    env = service_env()
    children: list[subprocess.Popen] = []

    def stop_children() -> None:
        for c in reversed(children):
            if c.poll() is None:
                c.terminate()

    def on_signal(*_: object) -> None:
        stop_children()
        sys.exit(0)

    signal.signal(signal.SIGTERM, on_signal)
    signal.signal(signal.SIGINT, on_signal)
    renew_token(children)
    if not env.get("PUBLIC_BASE_URL"):
        env["PUBLIC_BASE_URL"] = start_tunnel(env["PORT"], children)
    print(f"[local-dev] PUBLIC_BASE_URL={env['PUBLIC_BASE_URL']}  port={env['PORT']}  controller={env['CONTROLLER_URL']}", flush=True)
    app = subprocess.Popen([sys.executable, "-m", "voice_service.app"], env=env, cwd=SERVICE)
    children.append(app)
    code = app.wait()
    stop_children()
    sys.exit(code)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""
Machine translation sidecar behind the AI gateway's /v1/translate: IndicTrans2 distilled (AI4Bharat, MIT) on
CTranslate2, for English and the 22 scheduled Indian languages. Other languages need MADLAD-400 (Apache-2.0):
point MADLAD_DIR at a CTranslate2 conversion of it. The Dockerfile here serves this on :8870.

Install:  pip install -r ai-platform/translate/requirements.txt
          pip install --no-deps -r ai-platform/translate/requirements-nodeps.txt
Fetch:    HF_TOKEN=... python ai-platform/translate/translate_service.py --fetch    (models into MT_MODELS_DIR)
Run:      python ai-platform/translate/translate_service.py                         (PORT, default 8870)

The checkpoints are gated on Hugging Face: the token's account must have accepted the terms of ai4bharat/BPCC.

Endpoints:
  GET  /health    -> {"ok": true, "model": "...", "ready": <models loaded>}; 503 once loading failed.
                     /health?ready=1 also answers 503 until the models are loaded (k8s readiness).
  POST /transliterate -> {"lang": "ta", "segments": ["vanakkam"]}            romanised text into the language's own script
                  <- {"transliterations": ["வணக்கம்"], "model": "indicxlit"}  one per segment, in order
                  <- 400 / 501 {"detail": "..."}                             a language it does not have / XLIT_ENABLED is off
  POST /translate -> {"source": "en", "target": "ta", "segments": ["..."], "keep": ["Brand"]}
                  <- {"translations": ["..."], "model": "..."}      one per segment, in order
                  <- 400 {"detail": "..."}                          a language it does not have, or too much text
"""

import importlib
import importlib.util
import os
import re
import shutil
import sys
import tarfile
import tempfile
import threading
import time
import types
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel

MODEL = "indictrans2-dist-200M"
MADLAD_MODEL = "madlad400"
MODELS_DIR = Path(os.environ.get("MT_MODELS_DIR") or Path.home() / ".cache" / "jeffi-mt")
MADLAD_DIR = os.environ.get("MADLAD_DIR", "")
DEVICE = os.environ.get("MT_DEVICE", "cpu")
THREADS = int(os.environ.get("MT_CPU_THREADS") or 2)
BEAMS = int(os.environ.get("MT_BEAMS") or 4)

# AI4Bharat's CTranslate2 ports, pinned.
REPO = "ai4bharat/BPCC"
REVISION = "5bde309374f21c39e7c3d505f28ae11f58f2a220"
ARCHIVES = {"en-indic": "additional/en-indic-dist.tar.gz", "indic-en": "additional/indic-en-dist.tar.gz"}

ENGLISH = "eng_Latn"
INDIC = {
    "as": "asm_Beng", "bn": "ben_Beng", "brx": "brx_Deva", "doi": "doi_Deva", "gu": "guj_Gujr", "hi": "hin_Deva",
    "kn": "kan_Knda", "kok": "gom_Deva", "ks": "kas_Arab", "mai": "mai_Deva", "ml": "mal_Mlym", "mni": "mni_Mtei",
    "mr": "mar_Deva", "ne": "npi_Deva", "or": "ory_Orya", "pa": "pan_Guru", "sa": "san_Deva", "sat": "sat_Olck",
    "sd": "snd_Deva", "ta": "tam_Taml", "te": "tel_Telu", "ur": "urd_Arab",
}

# AI4Bharat IndicXlit (MIT), optional: XLIT_ENABLED=1 and the image built with WITH_XLIT=1 (requirements-xlit.txt).
XLIT_MODEL = "indicxlit"
XLIT_ENABLED = os.environ.get("XLIT_ENABLED", "") == "1"
XLIT_LANGS = {"as", "bn", "gu", "hi", "kn", "ml", "mr", "ne", "or", "pa", "sa", "ta", "te", "ur"}

MAX_SEGMENTS = 64
MAX_CHARS = 40_000
# The distilled models take 256 tokens: longer sentences are cut.
MAX_WORDS = 80

# Never translated, besides the caller's own terms.
FIXED = r"\{\{[^{}]*\}\}|\{[^{}]*\}|https?://\S+|www\.\S+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+"
# Our ID tokens as the model hands them back: "<ID901>", "< ID901 >", "[ID 901]", or with "ID" in another script.
TOKEN = re.compile(r"[<\[]\s*[^<>\[\]\d]{0,12}?\s*(\d{3})\s*[>\]]")
FIRST_ID = 901
SENTENCE_END = re.compile(r"(?<=[.!?।॥])\s+")

_models: dict = {}
_xlit = None
_load_error: Optional[str] = None
# One inference at a time: it keeps the pod inside its CPU limit.
_lock = threading.Lock()


# ── Text handling (pure) ─────────────────────────────────────────────────────
def has_letter(text: str) -> bool:
    return any(c.isalpha() for c in text)


def kept_pattern(keep: list) -> str:
    """One pattern for everything that stays as written; longer terms win."""
    terms = sorted({t.strip() for t in keep if t.strip()}, key=len, reverse=True)
    return "|".join([FIXED] + [rf"(?<!\w){re.escape(t)}(?!\w)" for t in terms])


def protect(text: str, pattern: str):
    """Swap kept text for ID tokens the model was trained to copy. Returns (text, originals)."""
    originals: list = []

    def swap(m):
        originals.append(m.group(0))
        return f"<ID{FIRST_ID + len(originals) - 1}>"

    return re.sub(pattern, swap, text), originals


def restore(text: str, originals: list) -> Optional[str]:
    """The originals put back, or None when the model lost one."""
    found = set()

    def put(m):
        i = int(m.group(1)) - FIRST_ID
        if not 0 <= i < len(originals):
            return m.group(0)
        found.add(i)
        return originals[i]

    out = TOKEN.sub(put, text)
    return out if len(found) == len(originals) else None


def sentences(text: str) -> list:
    out: list = []
    for part in SENTENCE_END.split(text.strip()):
        words = part.split()
        while words:
            out.append(" ".join(words[:MAX_WORDS]))
            words = words[MAX_WORDS:]
    return out


def supported(source: str, target: str) -> bool:
    known = set(INDIC) | {"en"}
    return (source in known and target in known) or bool(MADLAD_DIR)


# ── Models ───────────────────────────────────────────────────────────────────
def _translator(path: str):
    import ctranslate2

    return ctranslate2.Translator(path, device=DEVICE, compute_type="int8", intra_threads=THREADS)


def _model(name: str):
    """(translator, source tokenizer, target tokenizer), loaded once. Call with _lock held."""
    if name not in _models:
        import sentencepiece as spm

        if name == "madlad":
            sp = spm.SentencePieceProcessor(model_file=os.path.join(MADLAD_DIR, "spiece.model"))
            _models[name] = (_translator(MADLAD_DIR), sp, sp)
        else:
            root = MODELS_DIR / name
            sp = spm.SentencePieceProcessor(model_file=str(root / "vocab" / "model.SRC"))
            _models[name] = (_translator(str(root)), sp, None)
    return _models[name]


def _processor_class():
    """IndicTransToolkit's processor module alone: the package's own __init__ imports transformers."""
    if "IndicTransToolkit" not in sys.modules:
        package = types.ModuleType("IndicTransToolkit")
        package.__path__ = list(importlib.util.find_spec("IndicTransToolkit").submodule_search_locations)
        sys.modules["IndicTransToolkit"] = package
    return importlib.import_module("IndicTransToolkit.processor").IndicProcessor


def _indic(direction: str, lines: list, source: str, target: str) -> list:
    translator, sp, _ = _model(direction)
    # Per call: the processor queues what it took out of each line until postprocess.
    processor = _processor_class()(inference=True)
    tokens = []
    for line in processor.preprocess_batch(lines, src_lang=source, tgt_lang=target):
        # "<source tag> <target tag> <text>": the tags go in whole, the text as SentencePiece pieces.
        parts = line.split(" ", 2)
        tokens.append(parts[:2] + sp.encode(parts[2] if len(parts) > 2 else "", out_type=str))
    results = translator.translate_batch(
        tokens, beam_size=BEAMS, max_batch_size=2048, batch_type="tokens", max_input_length=256, max_decoding_length=256
    )
    decoded = ["".join(r.hypotheses[0]).replace("▁", " ").strip() for r in results]
    return processor.postprocess_batch(decoded, lang=target)


def _madlad(lines: list, target: str) -> list:
    translator, sp, _ = _model("madlad")
    tokens = [sp.encode(f"<2{target}> {line}", out_type=str) for line in lines]
    results = translator.translate_batch(tokens, beam_size=BEAMS, max_decoding_length=256)
    return [sp.decode(r.hypotheses[0]) for r in results]


def _run(lines: list, source: str, target: str) -> list:
    """Raw model output, one per line. Between two Indian languages it goes through English."""
    if not lines:
        return []
    known = set(INDIC) | {"en"}
    if source not in known or target not in known:
        return _madlad(lines, target)
    if source != "en":
        lines = _indic("indic-en", lines, INDIC[source], ENGLISH)
        if target == "en":
            return lines
    return _indic("en-indic", lines, ENGLISH, INDIC[target])


def _around(sentence: str, pattern: str, source: str, target: str) -> str:
    """Fallback when an ID token was lost: translate only the words between the kept ones."""
    parts = re.split(f"({pattern})", sentence)
    at = [i for i in range(0, len(parts), 2) if has_letter(parts[i])]
    for i, text in zip(at, _run([parts[i].strip() for i in at], source, target)):
        lead = parts[i][: len(parts[i]) - len(parts[i].lstrip())]
        tail = parts[i][len(parts[i].rstrip()) :]
        parts[i] = f"{lead}{text.strip()}{tail}"
    return "".join(parts)


def translate(segments: list, source: str, target: str, keep: list) -> list:
    if source == target:
        return list(segments)
    pattern = kept_pattern(keep)
    with _lock:
        # Per segment, per sentence: (sentence, what the model reads or None when there is nothing to translate).
        plan = []
        for segment in segments:
            units = []
            for sentence in sentences(segment):
                words = has_letter(re.sub(pattern, "", sentence))
                units.append((sentence, protect(sentence, pattern) if words else None))
            plan.append(units)
        replies = iter(_run([u[1][0] for units in plan for u in units if u[1]], source, target))
        out = []
        for units in plan:
            done = []
            for sentence, marked in units:
                if not marked:
                    done.append(sentence)
                    continue
                reply = next(replies)
                if marked[1]:
                    reply = restore(reply, marked[1]) or _around(sentence, pattern, source, target)
                done.append(reply.strip())
            out.append(" ".join(d for d in done if d))
    return out


# ── Transliteration ──────────────────────────────────────────────────────────
def _xlit_engine():
    """The IndicXlit engine for every language it serves, built once. Call with _lock held."""
    global _xlit
    if _xlit is None:
        from ai4bharat.transliteration import XlitEngine

        _xlit = XlitEngine(sorted(XLIT_LANGS), beam_width=4, src_script_type="en")
    return _xlit


def transliterate(segments: list, lang: str) -> list:
    """Romanised segments in `lang`'s script. Segments with no letters are returned as they are."""
    out = []
    with _lock:
        engine = _xlit_engine()
        for segment in segments:
            if not has_letter(segment):
                out.append(segment)
                continue
            # A dict keyed by language when no code is given; a string when one is.
            done = engine.translit_sentence(segment, lang_code=lang)
            out.append((done.get(lang) if isinstance(done, dict) else done) or segment)
    return out


# ── HTTP ─────────────────────────────────────────────────────────────────────
def _preload():
    global _load_error
    try:
        with _lock:
            for direction in ARCHIVES:
                _model(direction)
        print(f"[mt] {MODEL} loaded", flush=True)
        if XLIT_ENABLED:
            # Optional: a failure here leaves translation up and transliteration answering 501.
            try:
                with _lock:
                    _xlit_engine()
                print(f"[mt] {XLIT_MODEL} loaded", flush=True)
            except Exception as e:
                print(f"[mt] loading {XLIT_MODEL} failed: {e}", flush=True)
    except Exception as e:
        _load_error = str(e)
        print(f"[mt] loading {MODEL} failed: {e}", flush=True)


@asynccontextmanager
async def lifespan(_app):
    # In the background: /health answers at once and readiness flips when the models are in memory.
    threading.Thread(target=_preload, daemon=True).start()
    yield


app = FastAPI(title="Machine Translation Service", version="1.0.0", lifespan=lifespan)


class TranslateRequest(BaseModel):
    source: str
    target: str
    segments: list[str]
    keep: list[str] = []


class TransliterateRequest(BaseModel):
    lang: str
    segments: list[str]


@app.get("/health")
async def health(ready: bool = False):
    # async: answered on the event loop, never queued behind translations waiting for the lock.
    loaded = all(direction in _models for direction in ARCHIVES)
    if not loaded and _load_error:
        return JSONResponse({"ok": False, "model": MODEL, "ready": False, "error": _load_error}, status_code=503)
    if not loaded and ready:
        return JSONResponse({"ok": False, "model": MODEL, "ready": False}, status_code=503)
    return {"ok": True, "model": MODEL, "ready": loaded, "xlit": _xlit is not None}


@app.post("/translate")
def translate_route(req: TranslateRequest):
    if not supported(req.source, req.target):
        raise HTTPException(status_code=400, detail=f"no model for {req.source} -> {req.target}")
    chars = sum(len(s) for s in req.segments)
    if len(req.segments) > MAX_SEGMENTS or chars > MAX_CHARS:
        raise HTTPException(status_code=400, detail=f"at most {MAX_SEGMENTS} segments and {MAX_CHARS} characters")
    started = time.monotonic()
    try:
        out = translate(req.segments, req.source, req.target, req.keep)
    except Exception as e:
        print(f"[mt] {req.source}->{req.target} {len(req.segments)} segment(s) failed: {e}", flush=True)
        raise HTTPException(status_code=500, detail="translation failed")
    print(f"[mt] {req.source}->{req.target}: {len(req.segments)} segment(s), {chars} chars in {time.monotonic() - started:.1f}s", flush=True)
    known = set(INDIC) | {"en"}
    return {"translations": out, "model": MODEL if req.source in known and req.target in known else MADLAD_MODEL}


@app.post("/transliterate")
def transliterate_route(req: TransliterateRequest):
    if not XLIT_ENABLED or _xlit is None:
        raise HTTPException(status_code=501, detail="transliteration is not installed")
    if req.lang not in XLIT_LANGS:
        raise HTTPException(status_code=400, detail=f"no transliteration for {req.lang}")
    chars = sum(len(s) for s in req.segments)
    if len(req.segments) > MAX_SEGMENTS or chars > MAX_CHARS:
        raise HTTPException(status_code=400, detail=f"at most {MAX_SEGMENTS} segments and {MAX_CHARS} characters")
    try:
        return {"transliterations": transliterate(req.segments, req.lang), "model": XLIT_MODEL}
    except Exception as e:
        print(f"[mt] transliterate {req.lang} {len(req.segments)} segment(s) failed: {e}", flush=True)
        raise HTTPException(status_code=500, detail="transliteration failed")


# ── Image build ──────────────────────────────────────────────────────────────
def _hf_token() -> Optional[str]:
    if os.environ.get("HF_TOKEN"):
        return os.environ["HF_TOKEN"]
    secret = Path("/run/secrets/hf_token")
    return secret.read_text().strip() if secret.exists() else None


def unpack(archive: str, target: Path) -> None:
    """Keep the CTranslate2 model and the SentencePiece files from a checkpoint archive; skip the fairseq weights."""
    with tempfile.TemporaryDirectory() as tmp:
        with tarfile.open(archive) as tar:
            tar.extractall(tmp, members=(m for m in tar if not m.name.endswith(".pt")), filter="data")
        root = Path(tmp)
        models = sorted((p.parent for p in root.rglob("model.bin")), key=lambda p: ("int8" not in p.name, str(p)))
        vocab = {name: sorted(root.rglob(name), key=lambda p: models[:1] != [p.parent.parent]) for name in ("model.SRC", "model.TGT")}
        if not models or not all(vocab.values()):
            found = sorted(str(p.relative_to(root)) for p in root.rglob("*") if p.is_file())
            sys.exit(f"no CTranslate2 model with its SentencePiece files in the archive: {found[:60]}")
        shutil.rmtree(target, ignore_errors=True)
        shutil.copytree(models[0], target)
        (target / "vocab").mkdir(exist_ok=True)
        for name, paths in vocab.items():
            shutil.copyfile(paths[0], target / "vocab" / name)


def fetch() -> None:
    from huggingface_hub import hf_hub_download

    token = _hf_token()
    if not token:
        sys.exit("HF_TOKEN (or the hf_token build secret) is needed: the checkpoints are gated")
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    for direction, filename in ARCHIVES.items():
        if (MODELS_DIR / direction / "model.bin").exists():
            continue
        with tempfile.TemporaryDirectory(dir=MODELS_DIR) as download:
            archive = hf_hub_download(REPO, filename, repo_type="dataset", revision=REVISION, token=token, local_dir=download)
            unpack(archive, MODELS_DIR / direction)
        print(f"[mt] fetched {direction}", flush=True)


def fetch_xlit() -> None:
    """Build time: build the engine so its checkpoints download into the image, and transliterate once."""
    [out] = transliterate(["vanakkam nanbare"], "ta")
    print(f"[mt] xlit warmup ta: {out}", flush=True)
    if not re.search(r"[஀-௿]", out):
        sys.exit("transliteration did not produce Tamil script")


def warmup() -> None:
    """Translate both ways, so a broken install fails here (the image build), never in the pod."""
    sample = "Free delivery on orders above 500 rupees."
    for code, letters in (("ta", r"[஀-௿]"), ("hi", r"[ऀ-ॿ]")):
        [out] = translate([sample], "en", code, [])
        [back] = translate([out], code, "en", [])
        print(f"[mt] warmup {code}: {out} | {back}", flush=True)
        if not re.search(letters, out) or not has_letter(back):
            sys.exit(f"warmup did not translate into {code}")
    [kept] = translate(["Buy the Jeffi Drill with code {code} today."], "en", "ta", ["Jeffi Drill"])
    print(f"[mt] warmup keep: {kept}", flush=True)
    if "Jeffi Drill" not in kept or "{code}" not in kept:
        sys.exit("warmup lost a protected term")


if __name__ == "__main__":
    if "--fetch" in sys.argv:
        fetch()
    if "--warmup" in sys.argv:
        warmup()
    if "--fetch-xlit" in sys.argv:
        fetch_xlit()
    if not {"--fetch", "--warmup", "--fetch-xlit"} & set(sys.argv):
        import uvicorn

        uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT") or 8870), access_log=False)

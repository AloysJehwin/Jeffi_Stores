import asyncio
from typing import Any

import httpx
import pytest

from voice_service import phrases, tools
from voice_service.controller import ControllerError, ToolResult
from voice_service.tools import ENDS_NOTE, NOTED_RESULT, ToolDispatcher, max_tool_calls, tool_meta, tool_schemas


class Backend:
    def __init__(self, result: ToolResult | Exception, delay_s: float = 0.0) -> None:
        self.result = result
        self.delay_s = delay_s
        self.calls: list[tuple[str, str, dict[str, Any]]] = []

    async def call_tool(self, call_id: str, tool: str, args: dict[str, Any], timeout_s: float = 20) -> ToolResult:
        self.calls.append((call_id, tool, args))
        await asyncio.sleep(self.delay_s)
        if isinstance(self.result, Exception):
            raise self.result
        return self.result


class Recorder:
    def __init__(self) -> None:
        self.spoken: list[tuple[str, bool]] = []
        self.ended: list[tuple[str | None, bool]] = []
        self.hooks: list[str] = []

    async def speak(self, text: str, ctx: bool) -> None:
        self.spoken.append((text, ctx))

    async def end(self, redial: str | None, spoke: bool) -> None:
        self.ended.append((redial, spoke))


def dispatcher(backend: Backend, rec: Recorder, filler_after_s: float = 1.8, language: str = "en") -> ToolDispatcher:
    return ToolDispatcher(
        call_id="c1",
        backend=backend,
        speak=rec.speak,
        end_call=rec.end,
        language=language,
        filler_after_s=filler_after_s,
        on_started=lambda: rec.hooks.append("start"),
        on_finished=lambda: rec.hooks.append("finish"),
    )


async def test_say_is_spoken_verbatim_and_llm_not_rerun() -> None:
    rec = Recorder()
    b = Backend(ToolResult(ok=True, say="Your preview is on WhatsApp now."))
    out = await dispatcher(b, rec).dispatch("startPreview", {"business_name": "Sri Ganesh Stores"})
    assert b.calls == [("c1", "startPreview", {"business_name": "Sri Ganesh Stores"})]
    assert rec.spoken == [("Your preview is on WhatsApp now.", True)]
    assert out.run_llm is False and out.result == {"ok": True, "said": "Your preview is on WhatsApp now."}
    assert rec.ended == [] and rec.hooks == ["start", "finish"]


async def test_no_say_lets_the_llm_answer_from_ok() -> None:
    rec = Recorder()
    out = await dispatcher(Backend(ToolResult(ok=True)), rec).dispatch("addDetails", {"hours": "9-9"})
    assert rec.spoken == [] and out.run_llm is True and out.result == {"ok": True}


async def test_filler_plays_when_the_tool_is_slow() -> None:
    rec = Recorder()
    b = Backend(ToolResult(ok=True, say="Done, it's live."), delay_s=0.2)
    out = await dispatcher(b, rec, filler_after_s=0.05, language="hi").dispatch("publishSite", {})
    # The filler is not added to the LLM context; the controller's say is.
    assert rec.spoken[0] == (phrases.FILLERS["hi"][0], False)
    assert rec.spoken[1] == ("Done, it's live.", True)
    assert out.result["ok"] is True


async def test_a_filler_hook_speaks_the_filler() -> None:
    rec, fillers = Recorder(), []

    async def filler(text: str) -> None:
        fillers.append(text)

    d = dispatcher(Backend(ToolResult(ok=True, say="Done."), delay_s=0.2), rec, filler_after_s=0.05)
    d.filler = filler
    await d.dispatch("publishSite", {})
    assert fillers == phrases.FILLERS["en"][:1] and rec.spoken == [("Done.", True)]


EN_LINE, TA_LINE = "One moment, I am setting up your preview.", "ஒரு நிமிஷம், preview ready பண்றேன்."


@pytest.mark.parametrize(
    ("language", "own", "said"),
    [("en", EN_LINE, EN_LINE), ("ta", TA_LINE, TA_LINE), ("ta-IN", TA_LINE, TA_LINE),
     ("ta", EN_LINE, phrases.FILLERS["ta"][0]), ("hi", TA_LINE, phrases.FILLERS["hi"][0]), ("en", TA_LINE, phrases.FILLERS["en"][0])],
)
async def test_a_tools_own_filler_is_said_only_on_a_call_in_its_language(language: str, own: str, said: str) -> None:
    rec = Recorder()
    d = dispatcher(Backend(ToolResult(ok=True), delay_s=0.1), rec, filler_after_s=0.02, language=language)
    d.meta = tool_meta([{"name": "startPreview", "filler": own}])
    await d.dispatch("startPreview", {})
    assert rec.spoken == [(said, False)]


def test_a_sessions_own_fillers_count_the_same_way() -> None:
    assert phrases.filler("ta", 1, [EN_LINE, TA_LINE]) == TA_LINE
    assert phrases.filler("ta", 1, [EN_LINE]) == phrases.FILLERS["ta"][1]
    for lang, lines in phrases.FILLERS.items():
        others = set(phrases.LANGUAGES) - ({"hi", "mr"} if lang in ("hi", "mr") else {lang})  # those two share a script
        assert all(phrases.fits(line, lang) for line in lines)
        assert not any(phrases.fits(line, other) for line in lines for other in others)


async def test_no_filler_when_the_tool_is_fast() -> None:
    rec = Recorder()
    await dispatcher(Backend(ToolResult(ok=True), delay_s=0.0), rec, filler_after_s=0.2).dispatch("optOut", {})
    assert rec.spoken == []


async def test_one_goodbye_is_enough() -> None:
    rec = Recorder()
    thanks = Backend(ToolResult(ok=True, say="No problem at all. Thank you for talking to me, bye!", end=True))
    await dispatcher(thanks, rec).dispatch("markOutcome", {"outcome": "other"}, said_bye=True)
    assert rec.spoken == [] and rec.ended == [(None, True)]  # the model's own is still to be heard
    await dispatcher(Backend(ToolResult(ok=True, say="We won't call you again. Bye.", end=True)), rec).dispatch("optOut", {}, said_bye=True)
    assert rec.spoken == [("We won't call you again. Bye.", True)]  # this one says more than that


async def test_end_hangs_up_after_the_say() -> None:
    rec = Recorder()
    out = await dispatcher(Backend(ToolResult(ok=True, say="Okay, I won't call again.", end=True)), rec).dispatch("optOut", {})
    assert rec.spoken == [("Okay, I won't call again.", True)]
    assert rec.ended == [(None, True)] and out.end and out.run_llm is False
    assert out.result["note"] == ENDS_NOTE  # read when they go on talking


async def test_end_without_say_hangs_up_promptly() -> None:
    rec = Recorder()
    await dispatcher(Backend(ToolResult(ok=True, end=True)), rec).dispatch("markOutcome", {"outcome": "wrong_number"})
    assert rec.ended == [(None, False)]


async def test_redial_language_ends_and_reports_it() -> None:
    rec = Recorder()
    out = await dispatcher(
        Backend(ToolResult(ok=True, say="I'll call you right back in Tamil.", redialLanguage="ta")), rec
    ).dispatch("switchLanguage", {"language": "ta"})
    assert rec.ended == [("ta", True)]
    assert out.redial_language == "ta" and out.run_llm is False
    assert "note" not in out.result  # this end stands


async def test_failure_is_never_success() -> None:
    for result in (ControllerError("tool 502"), ToolResult(ok=False)):
        rec = Recorder()
        out = await dispatcher(Backend(result), rec).dispatch("publishSite", {})
        assert out.result["ok"] is False and "couldn't do that just now" in out.result["error"]
        assert "WhatsApp" not in out.result["error"] and "follow up" not in out.result["error"]
        assert out.run_llm is True and rec.spoken == [] and rec.ended == []


async def test_data_and_error_reach_the_llm() -> None:
    rec = Recorder()
    out = await dispatcher(Backend(ToolResult(ok=True, data={"business": "Ravi Stores", "status": "interested"})), rec).dispatch("getLead", {})
    assert out.result == {"ok": True, "data": {"business": "Ravi Stores", "status": "interested"}}
    assert out.run_llm is True and rec.spoken == []
    out = await dispatcher(Backend(ToolResult(ok=False, error="template_limit")), rec).dispatch("sendLink", {"kind": "preview"})
    assert out.result == {"ok": False, "error": "template_limit"} and out.run_llm is True
    out = await dispatcher(Backend(ToolResult(ok=True, say="Done.", data={"x": 1})), rec).dispatch("markOutcome", {})
    assert out.result == {"ok": True, "said": "Done.", "data": {"x": 1}} and out.run_llm is False


async def test_slow_failure_after_filler() -> None:
    rec = Recorder()
    out = await dispatcher(Backend(ControllerError("timeout"), delay_s=0.1), rec, filler_after_s=0.02).dispatch("x", {})
    assert len(rec.spoken) == 1 and rec.spoken[0][1] is False
    assert out.result["ok"] is False


def test_tool_schemas_accept_the_common_shapes() -> None:
    out = tool_schemas(
        [
            {"name": "optOut", "description": "Stop calls", "input_schema": {"type": "object", "properties": {}}},
            {
                "type": "function",
                "function": {
                    "name": "scheduleCallback",
                    "parameters": {"type": "object", "properties": {"when": {"type": "string"}}, "required": ["when"]},
                },
            },
            {"title": "markOutcome", "type": "object", "properties": {"outcome": {"type": "string"}}},
            {"description": "nameless"},
        ]
    )
    assert [t["name"] for t in out] == ["optOut", "scheduleCallback", "markOutcome"]
    assert out[1]["required"] == ["when"] and out[2]["properties"] == {"outcome": {"type": "string"}}


async def test_a_tool_that_does_not_answer_is_reported() -> None:
    failed: list[tuple[str, str]] = []
    d = dispatcher(Backend(ControllerError("tool x 500")), Recorder())
    d.on_failed = lambda tool, why: failed.append((tool, why))
    await d.dispatch("optOut", {})
    assert failed == [("optOut", "ControllerError")]


async def test_turn_cap_stops_chained_tools_until_the_caller_speaks() -> None:
    rec = Recorder()
    b = Backend(ToolResult(ok=True))
    d = dispatcher(b, rec)
    d.max_per_turn = 2
    await d.dispatch("addDetails", {"a": 1})
    await d.dispatch("addDetails", {"a": 2})
    over = await d.dispatch("addDetails", {"a": 3})
    assert len(b.calls) == 2 and over.result["ok"] is False and over.run_llm is True
    d.new_turn()
    await d.dispatch("addDetails", {"a": 4})
    assert len(b.calls) == 3


async def test_a_timed_out_tool_is_still_working_and_not_counted_as_a_failure() -> None:
    rec = Recorder()
    failed: list[tuple[str, str]] = []
    b = Backend(httpx.ReadTimeout("slow"))
    d = dispatcher(b, rec)
    d.on_failed = lambda tool, why: failed.append((tool, why))
    for _ in range(3):
        out = await d.dispatch("publishSite", {"a": 1})
        assert out.result["ok"] is False and out.result["error"] == "still_working" and "Do not call it again" in out.result["note"]
        assert out.run_llm is True and out.say is None and out.end is False
    # Never blocked as a repeated failure: every call still reached the backend.
    assert len(b.calls) == 3
    assert failed[0] == ("publishSite", "timeout")
    assert rec.spoken == [] and rec.ended == []


async def test_a_timeout_after_the_filler_is_still_working() -> None:
    rec = Recorder()
    out = await dispatcher(Backend(httpx.ReadTimeout("slow"), delay_s=0.1), rec, filler_after_s=0.02).dispatch("x", {})
    assert len(rec.spoken) == 1 and rec.spoken[0][1] is False
    assert out.result["error"] == "still_working"


def test_tool_meta_and_turn_cap_parsing() -> None:
    meta = tool_meta([
        {"name": "startPreview", "timeoutS": 30, "filler": " One moment. ", "cancelOnInterrupt": False},
        {"name": "addDetails", "timeoutS": 500, "cancelOnInterrupt": "no"},
        {"name": "plain"},
    ])
    assert meta["startPreview"].timeout_s == 30 and meta["startPreview"].filler == "One moment."
    assert meta["startPreview"].cancel_on_interrupt is False
    assert "addDetails" not in meta and "plain" not in meta
    assert max_tool_calls(3) == 3 and max_tool_calls(50) == 10
    assert max_tool_calls(0) is None and max_tool_calls(True) is None and max_tool_calls(None) is None


class BackgroundBackend(Backend):
    async def call_tool(self, call_id: str, tool: str, args: dict[str, Any], timeout_s: float = 20, background: bool = False,
                        tool_call_id: str | None = None) -> ToolResult:
        self.calls.append((call_id, tool, {**args, "_bg": background, "_id": tool_call_id}))
        return self.result  # type: ignore[return-value]


async def test_a_background_tool_answers_started_without_a_filler() -> None:
    rec = Recorder()
    b = BackgroundBackend(ToolResult(ok=True, data={"started": True}))
    d = dispatcher(b, rec, filler_after_s=0.0)
    d.meta = tool_meta([{"name": "requestChange", "background": True}])
    out = await d.dispatch("requestChange", {"instruction": "bigger logo"}, "tc-1")
    assert b.calls == [("c1", "requestChange", {"instruction": "bigger logo", "_bg": True, "_id": "tc-1"})]
    assert out.result["ok"] is True and out.result["status"] == "started" and out.run_llm is True
    assert rec.spoken == [] and rec.hooks == []


async def test_a_background_tool_the_controller_refuses_is_a_normal_failure() -> None:
    rec = Recorder()
    b = BackgroundBackend(ToolResult(ok=False, error="no_draft"))
    d = dispatcher(b, rec)
    d.meta = tool_meta([{"name": "requestChange", "background": True}])
    out = await d.dispatch("requestChange", {"instruction": "x"})
    assert out.result == {"ok": False, "error": "no_draft"}


async def test_a_waiting_tool_holds_the_turn_with_its_hold_text_and_is_traced() -> None:
    rec = Recorder()
    notes: list[tuple[str, str, str, str | None]] = []
    d = dispatcher(Backend(ToolResult(ok=True, data={"x": 1}), delay_s=0.1), rec, filler_after_s=0.02)
    d.meta = tool_meta([{"name": "startPreview", "filler": "Building it now."}])
    d.on_note = lambda *n: notes.append(n)
    out = await d.dispatch("startPreview", {})
    assert rec.spoken == [("Building it now.", False)] and rec.hooks == ["start", "finish"]
    assert out.result["ok"] is True
    assert notes == [("tool_started", "startPreview", "wait", None), ("tool_finished", "startPreview", "wait", "ok")]


async def test_a_background_tool_is_traced_as_started_and_never_holds_the_turn() -> None:
    rec = Recorder()
    notes: list[tuple[str, str, str, str | None]] = []
    d = dispatcher(BackgroundBackend(ToolResult(ok=True, data={"started": True})), rec, filler_after_s=0.0)
    d.meta = tool_meta([{"name": "publishSite", "background": True}])
    d.on_note = lambda *n: notes.append(n)
    await d.dispatch("publishSite", {}, "tc-9")
    assert notes == [("tool_started", "publishSite", "background", None)] and rec.hooks == []


async def test_a_failed_waiting_tool_is_traced_and_answered_gracefully() -> None:
    rec = Recorder()
    notes: list[tuple[str, str, str, str | None]] = []
    d = dispatcher(Backend(ControllerError("tool x 500")), rec)
    d.on_note = lambda *n: notes.append(n)
    out = await d.dispatch("sendLink", {})
    assert notes[-1] == ("tool_finished", "sendLink", "wait", "failed")
    assert out.result["ok"] is False and "Let's continue" in out.result["error"] and rec.spoken == []


# ── quiet tools: the talk doesn't wait for them ──


def quiet(backend: Any, rec: Recorder, *names: str) -> tuple[ToolDispatcher, list[tuple[str, dict[str, Any]]]]:
    d = dispatcher(backend, rec)
    d.meta = tool_meta([{"name": n, "quiet": True} for n in names or ("addDetails",)])
    told: list[tuple[str, dict[str, Any]]] = []

    async def news(tool: str, result: dict[str, Any]) -> None:
        told.append((tool, result))

    d.on_news = news
    return d, told


async def test_a_save_goes_on_behind_the_conversation() -> None:
    rec, b = Recorder(), Backend(ToolResult(ok=True), delay_s=0.05)
    d, told = quiet(b, rec)
    out = await asyncio.wait_for(d.dispatch("addDetails", {"hours": "9-9"}, spoke=True), 0.02)
    assert out.result == NOTED_RESULT and out.run_llm is False  # the model has said its next line already
    await d._behind
    assert b.calls == [("c1", "addDetails", {"hours": "9-9"})]
    assert rec.spoken == [] and rec.hooks == [] and told == []  # nothing to know


async def test_a_save_without_a_word_beside_it_lets_the_model_speak() -> None:
    d, _ = quiet(Backend(ToolResult(ok=True)), Recorder())
    assert (await d.dispatch("addDetails", {}, spoke=False)).run_llm is True


async def test_what_came_of_a_quiet_tool_reaches_the_model_not_the_line() -> None:
    rec = Recorder()
    d, told = quiet(Backend(ToolResult(ok=True, say="The link is on WhatsApp.", data={"linkSent": True})), rec, "startPreview")
    await d.dispatch("startPreview", {}, spoke=True)
    await d._behind
    assert told == [("startPreview", {"ok": True, "data": {"linkSent": True}, "news": "The link is on WhatsApp."})]
    assert rec.spoken == []


async def test_quiet_tools_run_one_after_another_and_the_others_after_them() -> None:
    done: list[str] = []

    class Slow(Backend):
        async def call_tool(self, call_id: str, tool: str, args: dict[str, Any], timeout_s: float = 20) -> ToolResult:
            await asyncio.sleep(0.03 if tool == "recordConsent" else 0)
            done.append(tool)
            return ToolResult(ok=True)

    d, _ = quiet(Slow(ToolResult(ok=True)), Recorder(), "recordConsent", "startPreview")
    await d.dispatch("recordConsent", {}, spoke=True)
    await d.dispatch("startPreview", {}, spoke=True)
    await d.dispatch("publishSite", {}, spoke=True)
    assert done == ["recordConsent", "startPreview", "publishSite"]


async def test_a_save_that_failed_is_sent_once_more(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(tools, "QUIET_RETRY_S", 0)
    failed: list[tuple[str, str]] = []

    class Shaky(Backend):
        async def call_tool(self, *a: Any, **kw: Any) -> ToolResult:
            self.result = ControllerError("503") if not self.calls else ToolResult(ok=True)
            return await super().call_tool(*a, **kw)

    b = Shaky(ToolResult(ok=True))
    d, told = quiet(b, Recorder())
    d.on_failed = lambda tool, why: failed.append((tool, why))
    await d.dispatch("addDetails", {}, spoke=True)
    await d._behind
    assert len(b.calls) == 2 and failed == [] and told == []
    b2 = Backend(ControllerError("503"))
    d, told = quiet(b2, Recorder())
    d.on_failed = lambda tool, why: failed.append((tool, why))
    await d.dispatch("addDetails", {}, spoke=True)
    await d._behind
    assert len(b2.calls) == 2 and failed == [("addDetails", "failed")] and told[0][1]["ok"] is False


async def test_a_slow_save_may_still_be_done_so_it_is_not_repeated() -> None:
    b = Backend(httpx.ReadTimeout("slow"))
    d, told = quiet(b, Recorder())
    await d.dispatch("addDetails", {}, spoke=True)
    await d._behind
    assert len(b.calls) == 1 and told == []


async def test_a_quiet_tool_waits_like_any_other_where_nobody_knows_what_was_said() -> None:
    rec = Recorder()  # a Gemini Live call
    d, _ = quiet(Backend(ToolResult(ok=True, say="The link is on WhatsApp.")), rec, "startPreview")
    out = await d.dispatch("startPreview", {})
    assert rec.spoken == [("The link is on WhatsApp.", True)] and out.result["ok"] is True and d._behind is None

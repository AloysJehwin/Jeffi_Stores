"""The call's model: every tool a reply calls runs, the voice learns when its words are complete, and the prompt is read ahead
in the form the call then asks with. A stand-in answers for Claude."""

import json
from types import SimpleNamespace as NS
from typing import Any

import pytest
from conftest import make_session
from pipecat.services.anthropic.llm import AnthropicLLMService

from voice_service.config import Settings
from voice_service.model import CONNECTED_NOTE, ToolRound, call_context, call_llm, read_ahead
from voice_service.provider_config import merge
from voice_service.openings import Opening

TOOLS = [
    {"name": "addDetails", "description": "Saves details.", "input_schema": {"type": "object", "properties": {"hours": {"type": "string"}}}},
    {"name": "startPreview", "description": "Sends the preview.", "input_schema": {"type": "object", "properties": {}}},
]
USED = NS(input_tokens=12, output_tokens=0, cache_creation_input_tokens=6000, cache_read_input_tokens=0, output_tokens_details=None)


class Claude:
    """Its answers, one after another: a string is said, a (name, arguments) pair is a tool."""

    def __init__(self, *answers: list[Any]) -> None:
        self.answers = list(answers)
        self.asked: list[dict[str, Any]] = []
        self.beta = NS(messages=NS(create=self.create))

    async def create(self, **params: Any) -> Any:
        self.asked.append(params)
        return self.stream(self.answers.pop(0)) if params.get("stream") else NS(usage=USED)

    async def stream(self, blocks: list[Any]) -> Any:
        yield NS(type="message_start", message=NS(usage=USED))
        for i, b in enumerate(blocks):
            if isinstance(b, str):
                yield NS(type="content_block_start", content_block=NS(type="text"))
                yield NS(type="content_block_delta", delta=NS(text=b))
                yield NS(type="content_block_stop")
            else:
                yield NS(type="content_block_start", content_block=NS(type="tool_use", id=f"t{i}", name=b[0]))
                args = json.dumps(b[1])
                for part in (args[:4], args[4:]):
                    yield NS(type="content_block_delta", delta=NS(partial_json=part))
        yield NS(type="message_delta", delta=NS(stop_reason="end_turn" if isinstance(blocks[-1], str) else "tool_use"), usage=USED)


@pytest.fixture
def out(monkeypatch: pytest.MonkeyPatch) -> list[Any]:
    """What the model's service hands on: its frames, and the tools it runs."""
    went: list[Any] = []

    async def push_frame(_llm: Any, frame: Any, *_a: Any) -> None:
        went.append(getattr(frame, "text", None) or type(frame).__name__)

    async def run_function_calls(_llm: Any, calls: Any) -> None:
        went.extend((c.function_name, c.tool_call_id, c.arguments) for c in calls)

    monkeypatch.setattr(AnthropicLLMService, "push_frame", push_frame)
    monkeypatch.setattr(AnthropicLLMService, "run_function_calls", run_function_calls)
    return went


async def test_every_tool_of_a_reply_runs_and_its_words_are_complete_before_them(settings: Settings, out: list[Any]) -> None:
    session = make_session(tools=TOOLS)
    claude = Claude(["Super! ", "Where is your shop?", ("addDetails", {"hours": "9-9"}), ("startPreview", {})], ["Okay."], [("startPreview", {})])
    llm = call_llm(merge(None, settings), settings, session, claude)
    await llm._process_context(call_context(session))
    assert out == [
        "LLMFullResponseStartFrame", "Super! ", "Where is your shop?", "WordsDoneFrame",
        ("addDetails", "t2", {"hours": "9-9"}), ("startPreview", "t3", {}), "LLMFullResponseEndFrame",
    ]
    assert llm.round == ToolRound(("addDetails", "startPreview"), words="Super! Where is your shop?", to_come=2)
    out.clear()
    await llm._process_context(call_context(session))
    assert out == ["LLMFullResponseStartFrame", "Okay.", "LLMFullResponseEndFrame"]
    out.clear()
    await llm._process_context(call_context(session))
    assert out == ["LLMFullResponseStartFrame", ("startPreview", "t0", {}), "LLMFullResponseEndFrame"]
    assert llm.round == ToolRound(("startPreview",), to_come=1)


async def test_a_bare_okay_is_not_said_before_a_tool(settings: Settings, out: list[Any]) -> None:
    session, claude = make_session(tools=TOOLS), Claude(["ठीक है जी।", ("startPreview", {})], ["ठीक है जी।"])
    llm = call_llm(merge(None, settings), settings, session, claude)
    llm.opening = lambda: Opening("hi", "ठीक है जी,")  # they have just heard it, and Claude speaks again behind the tool
    await llm._process_context(call_context(session))
    assert out == ["LLMFullResponseStartFrame", ("startPreview", "t1", {}), "LLMFullResponseEndFrame"]
    assert llm.round.words == ""
    out.clear()
    await llm._process_context(call_context(session))
    assert out == ["LLMFullResponseStartFrame", "ठीक है जी।", "LLMFullResponseEndFrame"]  # nothing comes behind this one


async def test_the_reminder_is_read_last_for_this_reply_only(settings: Settings, out: list[Any]) -> None:
    session, claude = make_session(tools=TOOLS), Claude(["Okay."], ["Okay."])
    llm, context = call_llm(merge(None, settings), settings, session, claude), call_context(session)
    context.add_message({"role": "user", "content": "We make sweets."})
    await llm._process_context(context)
    llm.reminder = lambda: "<line>One question at most.</line>"
    await llm._process_context(context)
    plain, reminded = (a["messages"] for a in claude.asked)
    said, line = reminded[-1]["content"][:-1], reminded[-1]["content"][-1]
    assert line == {"type": "text", "text": "<line>One question at most.</line>"}  # behind the mark the cache reads up to
    assert said == plain[-1]["content"] and reminded[:-1] == plain[:-1]
    assert "One question" not in str(context.get_messages())


def test_the_model_runs_again_once_for_all_tools_of_a_reply() -> None:
    r = ToolRound(("a", "b", "c"), to_come=3)
    assert [r.settled(False), r.settled(True), r.settled(False)] == [False, False, True]
    r = ToolRound(("a", "b"), to_come=2)
    assert [r.settled(False), r.settled(False)] == [False, False]


async def test_the_prompt_is_read_ahead_as_the_call_asks_with_it(settings: Settings, out: list[Any]) -> None:
    cfg, session, claude = merge(None, settings), make_session(tools=TOOLS), Claude(["Okay."])
    row = await read_ahead(cfg, settings, session, claude)
    assert row == {"provider": "anthropic", "model": settings.llm_model, "input": 12, "output": 0, "cacheRead": 0, "cacheWrite": 6000, "requests": 1}
    await call_llm(cfg, settings, session, claude)._process_context(call_context(session))
    ahead, first = claude.asked
    assert ahead["max_tokens"] == 0 and "stream" not in ahead
    assert CONNECTED_NOTE in str(ahead["messages"]) and session.greeting not in str(ahead["messages"])
    for part in ("model", "system", "tools", "thinking", "output_config", "betas"):  # else the cache of one is no use to the other
        assert ahead[part] == first[part], part
    assert "cache_control" in str(ahead["system"]) and [t["name"] for t in ahead["tools"]] == ["addDetails", "startPreview"]


async def test_a_tool_has_no_empty_list_of_required_arguments(settings: Settings, out: list[Any]) -> None:
    needs = {"type": "object", "properties": {"hours": {"type": "string"}}, "required": ["hours"]}
    session, claude = make_session(tools=[*TOOLS, {"name": "setHours", "input_schema": needs}]), Claude(["Okay."])
    await call_llm(merge(None, settings), settings, session, claude)._process_context(call_context(session))
    assert [t["input_schema"].get("required") for t in claude.asked[0]["tools"]] == [None, None, ["hours"]]
    session = make_session(tools=[])
    claude.answers = [["Okay."]]
    await call_llm(merge(None, settings), settings, session, claude)._process_context(call_context(session))
    assert not claude.asked[1].get("tools")

"""The call's model: which Claude, with what limits; its service, its tools and the context a call starts with; and the
request that has it read all of that while the phone rings.

The prompt and the tools are some 6,000 tokens. `read_ahead` signs in, connects and has them read (cached for five minutes)
before anyone picks up: the first answer is then as quick as the later ones (0.25 s sooner, 2026-12-27), and the cache write
it would have paid for is paid once either way.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass
from functools import lru_cache
from typing import TYPE_CHECKING, Any

from .config import LLM_EFFORTS, LLM_MODELS
from .tools import tool_schemas

if TYPE_CHECKING:
    from .controller import Session
    from .provider_config import VoiceConfig

CONNECTED_NOTE = "[The outbound phone call has connected. You opened with the greeting that follows; never greet or introduce yourself again.]"

# On a call nobody waits for thinking, and it counts toward the reply's cap: a run that spent it all comes back without a word.
# These models take a lower setting next to the effort (Pipecat sends its own only without one); the others refuse one.
THINKING = {"claude-haiku-5-5": "disabled", "claude-sonnet-5-5": "between_tools"}


def llm_settings(over: Any, cfg: VoiceConfig, s: Any) -> tuple[str, str, int]:
    """The call's model, effort and reply cap: a workflow AI Agent's pick when allowed, else the configured ones."""
    o = over if isinstance(over, dict) else {}
    model = o["model"] if o.get("model") in LLM_MODELS else (cfg.llm_model or s.llm_model)
    effort = o["effort"] if o.get("effort") in LLM_EFFORTS else s.llm_effort
    try:
        cap = int(o.get("maxTokens") or 0)
    except (TypeError, ValueError):
        cap = 0
    return model, effort, (min(1000, max(100, cap)) if cap > 0 else s.llm_max_tokens)


@dataclass
class ToolRound:
    """The tools one reply calls. The model runs again at most once for all of them, after the last."""

    names: tuple[str, ...] = ()
    words: str = ""  # what the reply says beside them
    to_come: int = 0
    due: bool = False

    def settled(self, reply: bool) -> bool:
        """One of them has its result, which asks for a reply or not. Whether the model runs now."""
        self.to_come -= 1
        self.due = self.due or reply
        return self.due and self.to_come <= 0


def reminded(messages: list[Any], line: str) -> list[Any]:
    """`line` behind the last thing they said. It isn't kept, and comes after the mark up to which the request is cached, so
    the next one still finds all of this one."""
    if not line or not messages or messages[-1]["role"] != "user":
        return messages
    said = messages[-1]["content"]
    blocks = [{"type": "text", "text": said}] if isinstance(said, str) else said
    return [*messages[:-1], {**messages[-1], "content": [*blocks, {"type": "text", "text": line}]}]


@lru_cache(maxsize=1)
def llm_class() -> Any:
    from pipecat.frames.frames import LLMFullResponseStartFrame, LLMTextFrame
    from pipecat.processors.frame_processor import FrameDirection
    from pipecat.services.anthropic.llm import AnthropicLLMService
    from pipecat.services.llm_service import FunctionCallFromLLM

    from .speech_services import WordsDoneFrame

    class CallLLM(AnthropicLLMService):
        """Runs every tool a reply calls (Pipecat's own keeps only the last one), knows whether the reply has words beside
        them, and tells the voice when those are complete, so the last sentence doesn't wait for the tools' arguments."""

        opening: Callable[[], Any] | None = None  # of the reply that begins (openings.Opening)
        reminder: Callable[[], str] | None = None  # what it reads last (reactions.reminder)
        round = ToolRound()
        _words = ""
        _asked: Any = ()  # of [tool_use block, its arguments as JSON]

        async def push_frame(self, frame: Any, direction: FrameDirection = FrameDirection.DOWNSTREAM) -> None:
            if isinstance(frame, LLMFullResponseStartFrame):
                self._words, self._asked = "", []
            elif isinstance(frame, LLMTextFrame):
                self._words += frame.text
            await super().push_frame(frame, direction)

        async def _get_llm_invocation_params(self, context: Any) -> Any:
            """Pipecat gives a tool without required arguments an empty `required`, and Claude's first word then comes 0.5 s
            later, every time (0.68 s against 1.2 s, the same prompt asked 28 times, 2026-12-27)."""
            params = await super()._get_llm_invocation_params(context)
            tools = [{**t, "input_schema": {k: v for k, v in t["input_schema"].items() if k != "required" or v}} for t in params["tools"] or []]
            messages = reminded(params["messages"], self.reminder() if self.reminder else "")
            return {**params, "messages": messages, **({"tools": tools} if tools else {})}

        async def _create_message_stream(self, api_call: Any, params: dict[str, Any]) -> Any:
            return self._noting(await super()._create_message_stream(api_call, params))

        async def _noting(self, events: Any) -> Any:
            opening, words, bare = self.opening() if self.opening else None, None, None
            async for e in events:
                if bare is not None:  # with a tool behind it Claude speaks again: "okay, okay" isn't needed until then
                    if not (e.type == "content_block_start" and e.content_block.type == "tool_use"):
                        yield words
                    yield bare
                    bare = None
                if opening and e.type == "content_block_delta" and hasattr(e.delta, "text"):
                    words, e.delta.text = e, opening.feed(e.delta.text)
                    if not e.delta.text:
                        continue
                elif words is not None and e.type == "content_block_stop" and (left := opening.end()):
                    words.delta.text = left
                    if opening.bare:
                        bare = e
                        continue
                    yield words
                if e.type == "content_block_start" and e.content_block.type == "tool_use":
                    if self._words.strip() and not self._asked:
                        await self.push_frame(WordsDoneFrame())
                    self._asked.append([e.content_block, ""])
                elif e.type == "content_block_delta" and self._asked and hasattr(e.delta, "partial_json"):
                    self._asked[-1][1] += e.delta.partial_json
                yield e
            if bare is not None:
                yield words
                yield bare

        async def run_function_calls(self, function_calls: Any) -> None:
            if function_calls and len(self._asked) > len(function_calls):
                function_calls = [
                    FunctionCallFromLLM(
                        context=function_calls[0].context, tool_call_id=block.id, function_name=block.name,
                        arguments=json.loads(args) if args else {},
                    )
                    for block, args in self._asked
                ]
            self.round = ToolRound(tuple(c.function_name for c in function_calls), self._words.strip(), len(function_calls))
            await super().run_function_calls(function_calls)

    return CallLLM


def call_llm(cfg: VoiceConfig, s: Any, session: Session, client: Any) -> Any:
    """The Claude service this call talks with."""
    from . import reactions

    model, effort, max_tokens = llm_settings(session.extra("llm"), cfg, s)
    cls = llm_class()
    return cls(
        api_key=cfg.anthropic_api_key,
        client=client,
        settings=cls.Settings(
            model=model,
            system_instruction=session.systemPrompt + reactions.note(session, s),
            enable_prompt_caching=True,
            max_tokens=max_tokens,
            effort=effort,
            **({"thinking": cls.ThinkingConfig(type=THINKING[model])} if model in THINKING else {}),
        ),
    )


def call_context(session: Session, greeted: bool = True) -> Any:
    """What the call starts with: its tools, and the greeting as said. (Speech heard while it plays must not make Claude
    greet again.)"""
    from pipecat.adapters.llm.schemas.function_schema import FunctionSchema
    from pipecat.adapters.llm.schemas.tools_schema import ToolsSchema
    from pipecat.processors.aggregators.llm_context import LLMContext

    messages: list[Any] = [{"role": "developer", "content": CONNECTED_NOTE}]
    if greeted:
        messages.append({"role": "assistant", "content": session.greeting})
    schemas = [
        FunctionSchema(name=t["name"], description=t["description"], properties=t["properties"], required=t["required"])
        for t in tool_schemas(session.tools)
    ]
    return LLMContext(messages=messages, tools=ToolsSchema(standard_tools=schemas)) if schemas else LLMContext(messages)


async def read_ahead(cfg: VoiceConfig, s: Any, session: Session, client: Any) -> dict[str, Any]:
    """Has the model read the prompt and the tools (`max_tokens: 0`: it answers nothing). Returns the usage row."""
    llm = call_llm(cfg, s, session, client)
    asked = llm._settings
    params = await llm._get_llm_invocation_params(call_context(session, greeted=False))
    r = await client.beta.messages.create(
        model=asked.model,
        max_tokens=0,
        betas=["interleaved-thinking-2025-05-14"],
        **({"thinking": asked.thinking.model_dump(exclude_unset=True)} if asked.model in THINKING else {}),
        output_config=llm._output_config(),
        **params,
    )
    return {**usage_row(asked.model), "input": r.usage.input_tokens or 0, "cacheRead": r.usage.cache_read_input_tokens or 0,
            "cacheWrite": r.usage.cache_creation_input_tokens or 0, "requests": 1}


def book(usage: dict[str, Any], row: dict[str, Any]) -> None:
    """What a request used, into the call's totals (calls.Call.usage)."""
    own = usage.setdefault("llm", usage_row(row["model"]))
    for k in ("input", "output", "cacheRead", "cacheWrite", "requests"):
        own[k] += row[k]


def usage_row(model: str) -> dict[str, Any]:
    return {"provider": "anthropic", "model": model, "input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0, "requests": 0}

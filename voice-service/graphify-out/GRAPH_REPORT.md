# Graph Report - voice-service  (2027-01-02)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 2124 nodes · 6882 edges · 79 communities (73 shown, 6 thin omitted)
- Extraction: 73% EXTRACTED · 27% INFERRED · 0% AMBIGUOUS · INFERRED: 1857 edges (avg confidence: 0.51)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `e5604373`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- [[_COMMUNITY_Community 0|Community 0]]
- [[_COMMUNITY_Community 1|Community 1]]
- [[_COMMUNITY_Community 2|Community 2]]
- [[_COMMUNITY_Community 3|Community 3]]
- [[_COMMUNITY_Community 4|Community 4]]
- [[_COMMUNITY_Community 5|Community 5]]
- [[_COMMUNITY_Community 6|Community 6]]
- [[_COMMUNITY_Community 7|Community 7]]
- [[_COMMUNITY_Community 8|Community 8]]
- [[_COMMUNITY_Community 9|Community 9]]
- [[_COMMUNITY_Community 10|Community 10]]
- [[_COMMUNITY_Community 11|Community 11]]
- [[_COMMUNITY_Community 12|Community 12]]
- [[_COMMUNITY_Community 13|Community 13]]
- [[_COMMUNITY_Community 14|Community 14]]
- [[_COMMUNITY_Community 15|Community 15]]
- [[_COMMUNITY_Community 16|Community 16]]
- [[_COMMUNITY_Community 17|Community 17]]
- [[_COMMUNITY_Community 18|Community 18]]
- [[_COMMUNITY_Community 19|Community 19]]
- [[_COMMUNITY_Community 20|Community 20]]
- [[_COMMUNITY_Community 21|Community 21]]
- [[_COMMUNITY_Community 22|Community 22]]
- [[_COMMUNITY_Community 23|Community 23]]
- [[_COMMUNITY_Community 24|Community 24]]
- [[_COMMUNITY_Community 25|Community 25]]
- [[_COMMUNITY_Community 26|Community 26]]
- [[_COMMUNITY_Community 27|Community 27]]
- [[_COMMUNITY_Community 28|Community 28]]
- [[_COMMUNITY_Community 29|Community 29]]
- [[_COMMUNITY_Community 30|Community 30]]
- [[_COMMUNITY_Community 31|Community 31]]
- [[_COMMUNITY_Community 32|Community 32]]
- [[_COMMUNITY_Community 33|Community 33]]
- [[_COMMUNITY_Community 34|Community 34]]
- [[_COMMUNITY_Community 35|Community 35]]
- [[_COMMUNITY_Community 36|Community 36]]
- [[_COMMUNITY_Community 37|Community 37]]
- [[_COMMUNITY_Community 38|Community 38]]
- [[_COMMUNITY_Community 39|Community 39]]
- [[_COMMUNITY_Community 40|Community 40]]
- [[_COMMUNITY_Community 41|Community 41]]
- [[_COMMUNITY_Community 42|Community 42]]
- [[_COMMUNITY_Community 43|Community 43]]
- [[_COMMUNITY_Community 44|Community 44]]
- [[_COMMUNITY_Community 45|Community 45]]
- [[_COMMUNITY_Community 46|Community 46]]
- [[_COMMUNITY_Community 47|Community 47]]
- [[_COMMUNITY_Community 48|Community 48]]
- [[_COMMUNITY_Community 49|Community 49]]
- [[_COMMUNITY_Community 50|Community 50]]
- [[_COMMUNITY_Community 51|Community 51]]
- [[_COMMUNITY_Community 52|Community 52]]
- [[_COMMUNITY_Community 53|Community 53]]
- [[_COMMUNITY_Community 54|Community 54]]
- [[_COMMUNITY_Community 55|Community 55]]
- [[_COMMUNITY_Community 56|Community 56]]
- [[_COMMUNITY_Community 57|Community 57]]
- [[_COMMUNITY_Community 58|Community 58]]
- [[_COMMUNITY_Community 59|Community 59]]
- [[_COMMUNITY_Community 60|Community 60]]
- [[_COMMUNITY_Community 61|Community 61]]
- [[_COMMUNITY_Community 62|Community 62]]
- [[_COMMUNITY_Community 63|Community 63]]
- [[_COMMUNITY_Community 64|Community 64]]
- [[_COMMUNITY_Community 65|Community 65]]
- [[_COMMUNITY_Community 66|Community 66]]
- [[_COMMUNITY_Community 67|Community 67]]
- [[_COMMUNITY_Community 68|Community 68]]
- [[_COMMUNITY_Community 69|Community 69]]
- [[_COMMUNITY_Community 70|Community 70]]
- [[_COMMUNITY_Community 71|Community 71]]
- [[_COMMUNITY_Community 72|Community 72]]
- [[_COMMUNITY_Community 73|Community 73]]
- [[_COMMUNITY_Community 74|Community 74]]
- [[_COMMUNITY_Community 75|Community 75]]
- [[_COMMUNITY_Community 76|Community 76]]
- [[_COMMUNITY_Community 77|Community 77]]
- [[_COMMUNITY_Community 78|Community 78]]

## God Nodes (most connected - your core abstractions)
1. `Call` - 112 edges
2. `CallService` - 108 edges
3. `VoiceConfig` - 102 edges
4. `Session` - 95 edges
5. `FakeController` - 84 edges
6. `Greeting` - 77 edges
7. `VoicemailDetector` - 77 edges
8. `ControllerClient` - 75 edges
9. `TurnState` - 74 edges
10. `Settings` - 72 edges

## Surprising Connections (you probably didn't know these)
- `test_an_exotel_stream_for_no_placed_call_is_an_incoming_one()` --calls--> `TestClient`  [INFERRED]
  voice-service/tests/test_inbound.py → infra/tests/voice-e2e/tests/test_stub_controller.py
- `test_a_failed_preload_stays_not_ready()` --calls--> `TestClient`  [INFERRED]
  voice-service/tests/test_app.py → infra/tests/voice-e2e/tests/test_stub_controller.py
- `test_media_sockets_reject_bad_keys()` --calls--> `TestClient`  [INFERRED]
  voice-service/tests/test_app.py → infra/tests/voice-e2e/tests/test_stub_controller.py
- `test_readyz_waits_for_the_model_preload()` --calls--> `TestClient`  [INFERRED]
  voice-service/tests/test_app.py → infra/tests/voice-e2e/tests/test_stub_controller.py
- `test_test_number_allowlist_fails_closed()` --calls--> `allowed_test_number()`  [INFERRED]
  voice-service/tests/test_transports.py → voice-service/src/voice_service/transports/twilio.py

## Import Cycles
- 1-file cycle: `voice-service/src/voice_service/app.py -> voice-service/src/voice_service/app.py`
- 3-file cycle: `voice-service/src/voice_service/greeting.py -> voice-service/src/voice_service/pipeline.py -> voice-service/src/voice_service/work.py -> voice-service/src/voice_service/greeting.py`
- 4-file cycle: `voice-service/src/voice_service/greeting.py -> voice-service/src/voice_service/live_engine.py -> voice-service/src/voice_service/pipeline.py -> voice-service/src/voice_service/work.py -> voice-service/src/voice_service/greeting.py`

## Communities (79 total, 6 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.07
Nodes (75): LiveBridge, being_greeted(), bridge(), FakeClient, FakeGateway, FakeTTS, greets(), lost() (+67 more)

### Community 1 - "Community 1"
Cohesion: 0.06
Nodes (84): about_to_greet(), broke_off(), FakeHold, FakeTTS, FakeWorker, GreetingTTS, happens(), picked_up() (+76 more)

### Community 2 - "Community 2"
Cohesion: 0.08
Nodes (67): BaseException, BaseModel, Protocol, Backend, BackgroundBackend, dispatcher(), quiet(), Recorder (+59 more)

### Community 3 - "Community 3"
Cohesion: 0.06
Nodes (59): Say, change(), The changes they ask for on a call (work.py): the lines while one is made, its o, One change asked for and being made since `at`., Ticks from `start` to `end`, both sides quiet but for what it says, each line ov, started(), talk(), test_a_change_is_read_strictly_where_it_must_and_leniently_elsewhere() (+51 more)

### Community 4 - "Community 4"
Cohesion: 0.06
Nodes (53): iso_now(), apply_action(), ask_after_empty_turns(), ask_again(), CallRuntime, cuts_reply(), drive(), drop_unheard() (+45 more)

### Community 5 - "Community 5"
Cohesion: 0.09
Nodes (45): Directory, TransportFactory, Uploader, Outcome, GET /api/internal/outreach/calls/{callId}/session. Unknown fields are kept (test, Session, Whether a change they asked for is still being made. Once none is, the silence i, The next bot audio is a filler: it must not count as the reply. (+37 more)

### Community 6 - "Community 6"
Cohesion: 0.10
Nodes (42): Config, Exception, FrameType, JSONResponse, allowed_test_number(), Fail closed: an empty allowlist allows nothing., _Handshake, The provider socket as pipecat's handshake parser sees it, keeping what it read (+34 more)

### Community 7 - "Community 7"
Cohesion: 0.07
Nodes (33): Span, TalkMetrics, fed(), Conversation timing from bot and caller speech, fed explicit times: no pipeline., report(), test_a_call_that_never_got_its_greeting_has_neither_time(), test_a_line_that_is_no_answer_has_no_wait(), test_a_monologue_runs_across_bot_segments_until_the_caller_speaks() (+25 more)

### Community 8 - "Community 8"
Cohesion: 0.09
Nodes (34): DataFrame, FixtureRequest, ReplyHold, AnyTts, asked_after(), at_once(), AzureTts, FakeStt (+26 more)

### Community 9 - "Community 9"
Cohesion: 0.12
Nodes (45): Greeting, claude(), no_models(), Provider, The greeting made while the phone rings (greeting.py): its audio from each speec, The line opened at 100 s and the greeting started at 102: (a voice?, until when), Has the prompt read, and `asks` what the test says., Sarvam's and Azure's text-to-speech behind the service's HTTP client: PCM, unles (+37 more)

### Community 10 - "Community 10"
Cohesion: 0.08
Nodes (31): test_a_failed_request_takes_back_its_own_characters_only(), GreetingCue, When the greeting starts, counted from the line opening. Nobody speaking after `, The next window of their audio, with a voice in it or not. True when they starte, When they were last found to have stopped speaking., The end of the last words heard so far., The end of their first words, known `quiet_s` later., Seconds still to wait (0 = speak now). They start or stop speaking: ask again. (+23 more)

### Community 11 - "Community 11"
Cohesion: 0.08
Nodes (19): InterruptionFrame, _Service, _CallLines, _MakesLinesWhole, _NoToolNames, Speaks one line from audio made beforehand (greeting.ReadyAudio): no request, no, Speaks the last sentence of a reply at WordsDoneFrame. Pipecat holds one back un, Leaves a sentence out that names a tool ("I'm putting that in with addDetails"), (+11 more)

### Community 12 - "Community 12"
Cohesion: 0.09
Nodes (16): CallService, Report calls a previous process left in flight as `error` (it can't resume them), No new calls from here; the live ones carry on., While it rings: the session, and the greeting made from it, so nothing is held u, A background tool's result for a live call; False when this pod has no media str, A change they asked for on a live call moved on (work.py); False when this pod h, A call to one of our numbers. The controller decides whether a workflow answers, An incoming call's media stream no workflow took: say `say` with the language's (+8 more)

### Community 13 - "Community 13"
Cohesion: 0.10
Nodes (35): BaseTransport, Client, boto(), FakeClientError, FakeVault, kv_env(), Boot secrets: Secrets Manager (boto3 mocked) or Key Vault over REST (httpx MockT, test_backend_and_names_match_the_node_library() (+27 more)

### Community 14 - "Community 14"
Cohesion: 0.09
Nodes (29): Client for the controller's internal Outreach endpoints (plan §8)., _besides(), only_hello(), picks_up(), The greeting, made while the phone rings: its audio, in the call's own voice, an, An "ok, thank you, bye", which needs no answer: no question ("Yes?"), and nothin, A hello, a yes, "tell me", "who is this": at most one of PICK_UPS, and nothing w, The samples of base64 WAV files that follow each other. (+21 more)

### Community 15 - "Community 15"
Cohesion: 0.10
Nodes (36): GreetingCue, heard(), A cue for a line that opened at 10 s, told what came down it: (a voice?, windows, run(), test_a_click_on_the_line_is_not_a_hello(), test_a_filler_does_not_count_as_the_reply(), test_a_hello_already_over_does_not_hold_the_greeting(), test_a_pipeline_that_starts_late_first_hears_what_it_missed() (+28 more)

### Community 16 - "Community 16"
Cohesion: 0.09
Nodes (23): assert_auth(), client(), test_a_tool_call_carries_the_callers_latest_words_only_when_given(), test_event_4xx_not_retried_and_unknown_type_rejected(), test_event_shape_and_retry(), test_non_terminal_event_keeps_the_short_retry_only(), test_session_fetch(), test_terminal_event_keeps_retrying_in_the_background() (+15 more)

### Community 17 - "Community 17"
Cohesion: 0.10
Nodes (21): EndOfTurnState, Model, When the caller's turn is over (turn_taking.py): the turn model is faked, the au, Pipecat's task manager; its timers never run out here., The turn model: finished from the `finished`th look on, or after 1.2 s of quiet., Tasks, test_a_full_stop_says_nothing(), test_an_unfinished_sentence_gets_the_longest_wait() (+13 more)

### Community 18 - "Community 18"
Cohesion: 0.17
Nodes (33): cfg_for(), lang(), Engine choice per call: Sarvam by default, Azure when chosen, the other one when, test_a_chosen_engine_that_fails_to_start_falls_back_to_the_other(), test_a_missing_azure_key_falls_back_to_sarvam_without_building_azure(), test_a_model_sarvam_does_not_have_gives_way_to_the_next(), test_a_node_that_names_azure_falls_back_to_sarvam_when_azure_cannot_start(), test_a_voice_of_another_model_is_logged_once() (+25 more)

### Community 19 - "Community 19"
Cohesion: 0.15
Nodes (31): hear(), heard(), The speech services as a call uses them: Sarvam's connect while the call goes on, Audio, or the end of speech, as the pipeline hands them to the service., say(), service(), sound(), test_a_line_given_up_before_its_audio_came_still_may_not_be_cut() (+23 more)

### Community 20 - "Community 20"
Cohesion: 0.15
Nodes (28): FakeTransport, Provider, Line, made_for_real(), mute_services(), next_audio(), no_models(), Calls that open with the greeting, made while they rang or spoken live, the last (+20 more)

### Community 21 - "Community 21"
Cohesion: 0.20
Nodes (26): nothing_made_ahead(), Calls here ask no speech provider for their greeting, load no models and have Cl, settings(), twilio_settings(), build(), client_with(), InboundController, signed() (+18 more)

### Community 22 - "Community 22"
Cohesion: 0.25
Nodes (27): FakeController, make_session(), Ends, on_the_line(), Whole calls over a local socket, with the real pipeline and turn models: how the, Every tool says goodbye and ends the call., A whole call, picked up when all that is made ahead is there: its pipeline.CallR, They speak before the greeting's turn has come (`greeting_delay_s` is long), and (+19 more)

### Community 23 - "Community 23"
Cohesion: 0.12
Nodes (15): Call, CallRegistry, end_detail(), In-flight calls: the registry (idempotency, concurrency cap, restart recovery) a, Why and by whom the call ended, only the parts known., Calls this process placed. `reserve` is synchronous so two concurrent POSTs for, (call, created). An existing callId returns the same call (idempotent); a new on, Placing failed before the provider took the call: forget it so a retry with the (+7 more)

### Community 24 - "Community 24"
Cohesion: 0.09
Nodes (14): _BackgroundConnect, loudness(), What the start of a call needs from Pipecat, mostly mixed into the speech servic, Until a service that connects in the background has done so, or failed. False: i, What is heard while the socket opens is kept and sent first, with the end-of-spe, A speech-to-text service that only has our name spelt (Azure's)., All the caller's words in it when the last ones are theirs; None: the model is a, On the scale of the VAD's `min_volume`: 0 at -110 dB, 1 at -10 dB. (+6 more)

### Community 25 - "Community 25"
Cohesion: 0.15
Nodes (25): NamedTuple, Opening, The beginning of one reply, as it streams in. `said`: the short word they have h, By what they said. None of them asks something back ("really?"): the caller woul, Words, note(), _prepare(), For the transport itself: the voice, which takes one line after the other, is le (+17 more)

### Community 26 - "Community 26"
Cohesion: 0.11
Nodes (18): test_an_interrupted_notice_does_not_open_the_gate(), test_gate_stays_closed_until_the_notice_has_played(), test_no_audio_is_kept_before_the_gate_opens(), test_nothing_passes_for_a_dropped_notice(), test_recording_key(), test_store_skips_without_a_bucket_and_survives_upload_errors(), test_store_uploads_only_after_consent(), test_wav_fallback_is_valid() (+10 more)

### Community 27 - "Community 27"
Cohesion: 0.14
Nodes (16): StrEnum, _boom(), FakeSocket, CallStatus, Provider call states, normalised across transports., VoiceConfig, AsyncClient, CallService (+8 more)

### Community 28 - "Community 28"
Cohesion: 0.12
Nodes (26): test_bearer_and_callback_tokens(), test_helpers_and_wiring(), <Connect><Stream>: a bidirectional media stream to our WebSocket for the whole c, An incoming call no one takes: say the line, then hang up., X-Twilio-Signature: base64(HMAC-SHA1(token, url + each key+value sorted by key)), say_twiml(), signature(), twiml() (+18 more)

### Community 29 - "Community 29"
Cohesion: 0.12
Nodes (13): test_exotel_status_callback_payloads(), PlaceRequest, Places the call; returns the provider's call id., ExotelTransport, AsyncClient, PlaceRequest, Any, Exception (+5 more)

### Community 30 - "Community 30"
Cohesion: 0.27
Nodes (24): auth(), build(), settle(), test_a_call_cut_off_by_a_restart_reports_what_was_said(), test_a_session_that_did_not_come_while_it_rang_is_asked_for_again(), test_answered_then_completed_waits_for_the_pipeline(), test_calls_requires_a_service_token(), test_concurrency_cap() (+16 more)

### Community 31 - "Community 31"
Cohesion: 0.24
Nodes (25): asgi(), auth(), cluster(), echo_stream(), place(), Pod, More than one replica: calls are routed to the pod that placed them (routing.py,, Stands in for the pipeline: says who served the stream, echoes one message, hang (+17 more)

### Community 32 - "Community 32"
Cohesion: 0.11
Nodes (24): add_usage(), build_dispatcher(), build_pipeline(), call_tts(), drop_quiet_run(), pipecat_language(), The session couldn't be fetched: say the apology (or `text`) with the default vo, What came of a quiet tool, beside the conversation: the model reads it with the (+16 more)

### Community 33 - "Community 33"
Cohesion: 0.20
Nodes (20): Clock, source(), test_azure_speech_env_fallback_and_defaults(), test_every_field_of_the_controllers_sample_lands_in_voice_config(), test_fail_closed_with_no_config_anywhere(), test_fetch_and_cache_for_60s(), test_field_by_field_fallback(), test_one_speech_engine_is_enough_to_take_calls() (+12 more)

### Community 34 - "Community 34"
Cohesion: 0.15
Nodes (10): as_int(), close_reason(), LiveClient, parse(), Client for the AI gateway's realtime voice socket (infra/docs/plans/AI_GATEWAY_R, Awaits the socket: a slow gateway slows the sender, nothing piles up here., Audio as bytes, events as dicts, until the socket closes; then `close_code` is s, Asks the gateway to end the session (it answers `closed` with the final usage), (+2 more)

### Community 35 - "Community 35"
Cohesion: 0.13
Nodes (7): FrameProcessor, LiveBridge, Caller audio up to the gateway, the model's audio down the line, its events into, A line for the caller (filler, say, apology). False: the fallback TTS (or nobody, Caller audio goes up only once the greeting has played., The session ended. Ours: nothing to do. The gateway's: 1000 ends the call, anyth, The greeting's watchdogs, before the shared tick.

### Community 36 - "Community 36"
Cohesion: 0.18
Nodes (19): Claude, out(), The call's model: every tool a reply calls runs, the voice learns when its words, Its answers, one after another: a string is said, a (name, arguments) pair is a, What the model's service hands on: its frames, and the tools it runs., test_a_bare_okay_is_not_said_before_a_tool(), test_a_tool_has_no_empty_list_of_required_arguments(), test_every_tool_of_a_reply_runs_and_its_words_are_complete_before_them() (+11 more)

### Community 37 - "Community 37"
Cohesion: 0.12
Nodes (22): live_url(), http(s) gateway base -> ws(s) Live endpoint., Real-time AI calling for Outreach: telephony stream -> Sarvam STT -> Claude -> S, connect(), live_language(), live_tools(), live_wanted(), _no_filler() (+14 more)

### Community 38 - "Community 38"
Cohesion: 0.18
Nodes (23): azure_voice(), _build_stt(), _build_tts(), chosen_engine(), engine_order(), _first(), is_azure_voice(), _model() (+15 more)

### Community 39 - "Community 39"
Cohesion: 0.13
Nodes (9): test_claims_are_exclusive_and_released_only_by_their_owner(), None when this pod now owns the callId; else the pod that already does., Live peers (not this pod) by address; forgets pods silent for POD_FORGET_S., `capacity` 0 = not taking spilled calls (warming up, or stopping)., The live peer with the most free slots, or None., callId and provider call id -> owner address, plus each pod's free slots (for sp, RedisDirectory, _s() (+1 more)

### Community 40 - "Community 40"
Cohesion: 0.16
Nodes (20): Reactions, Talk, nothing_made(), The short word they hear the moment they have finished, while the model still th, test_a_later_go_on_is_no_way_into_the_offer(), test_a_person_says_none_to_these(), test_a_word_fits_what_they_said_and_is_not_the_last_one(), test_a_word_that_cannot_be_made_costs_the_call_nothing() (+12 more)

### Community 41 - "Community 41"
Cohesion: 0.17
Nodes (20): cfg_for(), test_a_stray_env_auth_token_or_key_does_not_shadow_federation(), test_identity_from_env_when_the_controller_has_none(), test_identity_wins_over_a_key(), test_missing_names_what_is_absent(), test_no_credentials_refuses_to_build(), test_pod_env_overrides_the_controllers_identity_ids(), test_the_key_is_the_fallback_without_an_identity() (+12 more)

### Community 42 - "Community 42"
Cohesion: 0.12
Nodes (7): ProviderWatch, Notices a broken STT or LLM that pipecat treats as recoverable (a 5xx or a timeo, They are speaking, or have just spoken and it isn't transcribed yet., VAD speech start, back-dated to when the speech began., VAD speech stop, back-dated to when the speech ended., End of a user turn. Returns whether anything was transcribed in it (a reply is o, The user cut in: the LLM run is cancelled (it may never push its end frame).

### Community 43 - "Community 43"
Cohesion: 0.15
Nodes (14): build_live(), count_live(), live_result(), live_vad(), _num(), quiet_tools(), A dispatched tool's result for the model, and its scheduling. A controller `say`, A session's running total, as the gateway reports it, into the call's usage. A s (+6 more)

### Community 44 - "Community 44"
Cohesion: 0.22
Nodes (16): Built, LiveClient, ToolOutcome, LiveAhead, LiveReady, LiveRefused, A session opened while the phone rings: what the model says is kept until `relea, True when the session is open and the model has said nothing within `limit_s`. (+8 more)

### Community 45 - "Community 45"
Cohesion: 0.22
Nodes (17): TestClient, FakeController, FakeTransport, Records placements; parses status like Exotel., k8s routes calls only to a ready pod: /readyz is 503 until the VAD and Smart Tur, StaticConfig, test_a_failed_preload_stays_not_ready(), test_media_sockets_reject_bad_keys() (+9 more)

### Community 46 - "Community 46"
Cohesion: 0.20
Nodes (9): FakeService, A Pipecat websocket service: setup() connects, and the handshake ends when `answ, test_a_call_over_before_the_handshake_drops_it(), test_a_refused_connection_is_tried_once_more_before_it_is_reported(), test_an_error_that_is_not_the_connections_is_reported_at_once(), test_setup_does_not_wait_for_the_handshake_and_there_is_only_one(), test_the_greeting_can_wait_for_the_connection_but_not_for_ever(), Any (+1 more)

### Community 47 - "Community 47"
Cohesion: 0.19
Nodes (16): One reaction in front of a reply, never two., The reply as it streams in, a few letters at a time., spoken(), test_a_question_before_tell_me_that_first_is_answered(), test_a_reply_of_nothing_but_such_a_word_is_said(), test_every_language_has_its_words(), test_how_are_you_is_answered_once(), test_of_reactions_and_their_words_alone_their_words_are_left() (+8 more)

### Community 48 - "Community 48"
Cohesion: 0.15
Nodes (15): test_beep_is_a_loud_pure_tone(), test_beep_needs_consecutive_windows(), test_hello_then_pause_is_human(), test_human_openers_are_not_machines(), test_long_monologue_is_a_machine(), test_machine_phrases(), test_nothing_counts_after_the_window(), test_phrase_in_the_window_means_voicemail() (+7 more)

### Community 49 - "Community 49"
Cohesion: 0.24
Nodes (10): Transport, Transport, TransportError, build_transport(), Telephony transports. Exotel (AgentStream / Voicebot applet) is production; Twil, TwilioTransport, AsyncClient, VoiceConfig (+2 more)

### Community 50 - "Community 50"
Cohesion: 0.16
Nodes (3): With Sarvam's end of the socket: `answers_with` is what it sends., SarvamTts, SocketTts

### Community 51 - "Community 51"
Cohesion: 0.17
Nodes (13): provider_text(), Telephony transport interface: place and end calls through the provider's REST A, A provider's error text or code, trimmed and with phone numbers masked., _cause(), _error_message(), Exotel: outbound calls into an App Bazaar flow whose Voicebot (AgentStream) appl, The cause code and text, top level or on the last leg., _error_body() (+5 more)

### Community 52 - "Community 52"
Cohesion: 0.28
Nodes (13): call(), test_answered_call_waits_for_both_provider_and_pipeline(), test_conversation_timing_goes_out_with_the_terminal_event_when_measured(), test_each_way_a_call_ends_has_its_event_and_payload(), test_missing_provider_record_falls_back_to_the_local_clock_after_grace(), test_outcomes_voicemail_error_and_redial(), test_registry_idempotency_and_cap(), test_restart_recovery_reads_inflight_once() (+5 more)

### Community 53 - "Community 53"
Cohesion: 0.21
Nodes (14): test_the_greeting_times_come_from_env(), test_drain_seconds(), test_live_knobs_come_from_env(), _int(), load_secret_env(), load_settings(), normalize_number(), _num() (+6 more)

### Community 54 - "Community 54"
Cohesion: 0.16
Nodes (8): on_their_side(), Phone, The other end of the line: what is heard there, until somebody hangs up., A voice until the call notices it, or silence until it notices that., Its end of the voice's socket: it keeps what it is sent until a flush, then make, Sarvam, Any, ToolResult

### Community 55 - "Community 55"
Cohesion: 0.21
Nodes (15): book(), call_llm(), llm_class(), llm_settings(), The Claude service this call talks with., Has the model read the prompt and the tools (`max_tokens: 0`: it answers nothing, What a request used, into the call's totals (calls.Call.usage)., The call's model, effort and reply cap: a workflow AI Agent's pick when allowed, (+7 more)

### Community 56 - "Community 56"
Cohesion: 0.24
Nodes (4): FakeRedis, The few redis.asyncio calls RedisDirectory makes (TTLs ignored)., StaticConfig, test_spare_peer_picks_the_freest_live_peer()

### Community 57 - "Community 57"
Cohesion: 0.22
Nodes (13): apology(), base_language(), catalog(), filler(), fits(), _flatten(), _messages_dir(), Fixed lines spoken without the LLM: a filler while a tool runs, and the apology (+5 more)

### Community 58 - "Community 58"
Cohesion: 0.14
Nodes (13): Claude through federation, Compliance (plan §0), Configuration, Contract with the controller, Cost model (per connected minute, estimates: check current price sheets), Deploy and CI, Engines, Founder setup checklist (+5 more)

### Community 59 - "Community 59"
Cohesion: 0.18
Nodes (8): Match, Our name as the speech-to-text writes it (our_name.py). Every sentence here is m, _in_word(), _ours(), Our name as the person says it. Speech-to-text may spell "Jeffi Stores" as "Jeff, Their words with our name as it is spelt, where they said it; else just as they, _respell(), Pattern

### Community 60 - "Community 60"
Cohesion: 0.27
Nodes (11): test_outbound_token_claims_the_platform_tenant(), test_token_matches_the_service_auth_package_format(), test_verify_round_trip_tamper_and_expiry(), _b64(), outbound_token(), The repo's service-to-service token (infra/shared/service-auth/src/index.ts), in, voice-service -> controller: the platform tenant, internal., sign_service_token() (+3 more)

### Community 61 - "Community 61"
Cohesion: 0.26
Nodes (8): make(), test_drain_gives_up_after_its_timeout(), test_drain_takes_no_new_calls_and_waits_for_the_live_one(), test_first_signal_drains_before_uvicorn_stops(), test_zero_drain_is_plain_uvicorn(), DrainingServer, uvicorn, except that the first SIGTERM/SIGINT drains (`drain`, up to `drain_s`), Settings

### Community 62 - "Community 62"
Cohesion: 0.29
Nodes (11): Popen, main(), Run voice-service locally for real test calls (README: Local development).  Load, VOICE_TUNNEL=cloudflared|ngrok picks one; by default cloudflared, then ngrok., Keeps ~/.jeffi/wif/token fresh for as long as this runs (1 h tokens, renewed eve, read_env_file(), renew_token(), service_env() (+3 more)

### Community 63 - "Community 63"
Cohesion: 0.24
Nodes (9): mock(), test_exotel_errors_raise(), test_exotel_places_into_the_voicebot_flow(), test_exotel_status_mapping(), test_provider_errors_carry_code_and_reason_with_numbers_masked(), test_test_number_allowlist_fails_closed(), test_twilio_places_with_inline_twiml(), test_twilio_status_mapping() (+1 more)

### Community 64 - "Community 64"
Cohesion: 0.21
Nodes (9): Whether a piece of a reply only says back what the caller has just said ("RS Pur, English words and numbers without the ending of another language behind them ("r, `piece` is up to a pause. Three in four of its words are theirs., _same(), says_back(), _words(), _openers(), What a reply opens with. The caller has just heard a short word (reactions.py), (+1 more)

### Community 65 - "Community 65"
Cohesion: 0.20
Nodes (4): Ends the gateway session (its `closed` carries the final usage); safe to call tw, The greeting's frames survive an interruption., The caller's turn so far into the transcript (it closes when the model answers o, The caller spoke over the model: drop the queued audio now (the transport flushe

### Community 66 - "Community 66"
Cohesion: 0.22
Nodes (9): called_for(), going(), The short words of reactions.py, and what calls for each: nobody says "okay" to, They end the call: no question behind it any more., The kinds of word that fit what they said (fields of Words), the best one first., _said(), For the reply that is asked for now., reminder() (+1 more)

### Community 67 - "Community 67"
Cohesion: 0.50
Nodes (3): _FieldsAdapter, log.info("msg", callId=..., status=...) -> fields in the JSON line., Any

### Community 68 - "Community 68"
Cohesion: 0.33
Nodes (5): _int(), map_status(), Any, CallStatus, StatusUpdate

### Community 69 - "Community 69"
Cohesion: 0.33
Nodes (5): _int(), map_status(), Any, CallStatus, StatusUpdate

### Community 70 - "Community 70"
Cohesion: 0.33
Nodes (3): _get(), _s(), Any

### Community 71 - "Community 71"
Cohesion: 0.33
Nodes (3): The first reaction, what comes behind all that is taken off, and whether that is, What can be spoken by now., No more words come. If all of it was to be taken off, their own word said back i

### Community 76 - "Community 76"
Cohesion: 0.67
Nodes (3): SileroVADAnalyzer, Imports the call path and loads the Silero VAD and Smart Turn models once, so th, warmup()

## Knowledge Gaps
- **28 isolated node(s):** `LogRecord`, `Match`, `VADState`, `Code map`, `Claude through federation` (+23 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **6 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Call` connect `Community 23` to `Community 0`, `Community 1`, `Community 32`, `Community 35`, `Community 4`, `Community 5`, `Community 37`, `Community 6`, `Community 8`, `Community 9`, `Community 10`, `Community 43`, `Community 44`, `Community 12`, `Community 14`, `Community 52`, `Community 25`?**
  _High betweenness centrality (0.066) - this node is a cross-community bridge._
- **Why does `ReadyAudio` connect `Community 8` to `Community 1`, `Community 5`, `Community 6`, `Community 40`, `Community 9`, `Community 10`, `Community 44`, `Community 46`, `Community 14`, `Community 50`, `Community 19`, `Community 20`, `Community 23`, `Community 25`, `Community 27`?**
  _High betweenness centrality (0.057) - this node is a cross-community bridge._
- **Why does `CallService` connect `Community 12` to `Community 5`, `Community 6`, `Community 42`, `Community 45`, `Community 20`, `Community 21`, `Community 22`, `Community 54`, `Community 56`, `Community 23`, `Community 27`, `Community 28`, `Community 61`, `Community 30`, `Community 31`?**
  _High betweenness centrality (0.056) - this node is a cross-community bridge._
- **Are the 92 inferred relationships involving `Call` (e.g. with `Built` and `Directory`) actually correct?**
  _`Call` has 92 INFERRED edges - model-reasoned connections that need verification._
- **Are the 77 inferred relationships involving `CallService` (e.g. with `Config` and `FrameType`) actually correct?**
  _`CallService` has 77 INFERRED edges - model-reasoned connections that need verification._
- **Are the 83 inferred relationships involving `VoiceConfig` (e.g. with `Directory` and `StaticConfig`) actually correct?**
  _`VoiceConfig` has 83 INFERRED edges - model-reasoned connections that need verification._
- **Are the 84 inferred relationships involving `Session` (e.g. with `Built` and `Directory`) actually correct?**
  _`Session` has 84 INFERRED edges - model-reasoned connections that need verification._
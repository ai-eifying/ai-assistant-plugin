# Changelog

## Unreleased — acknowledgements

- **Credit where it is due.** Two community pull requests described where this plugin ended up
  before it got there, even though neither could be merged:
  - [#2 Route LLM calls through host HTTP](https://github.com/ai-eifying/ai-assistant-plugin/pull/2)
    by [@FanaticExplorer](https://github.com/FanaticExplorer) — diagnosed the Android CORS failure
    and proposed routing completions through the host with a curated `allowedHosts` list. That is
    the transport shipped in v2.0.1 (host bridge + `PluginAPI.request` + host-only key storage).
  - [#3 add Claude and Gemini providers, model picker](https://github.com/ai-eifying/ai-assistant-plugin/pull/3)
    by [@BigWebstas](https://github.com/BigWebstas) — proposed the provider abstraction, per-provider
    request adapters and a live model picker that v2.1.0 implements.
  - Also thanks to [@Noggin79s](https://github.com/Noggin79s), whose install report in
    [#4](https://github.com/ai-eifying/ai-assistant-plugin/issues/4) led to the Releases-only
    installation instructions in the README.

## 2.1.3 — hosts for the whole provider list

- **`allowedHosts` went from 7 to 30 entries**, so the popular OpenAI-compatible endpoints work
  without editing the manifest: API.01, Anthropic, Cohere, Cerebras, DeepInfra, DeepSeek,
  Fireworks, Groq, Hunyuan, Hyperbolic, MiniMax, Mistral, Moonshot, OpenAI, Perplexity,
  SambaNova, SiliconFlow, Together, xAI, Z.ai, Volcengine Ark, DashScope, Google Gemini,
  NVIDIA NIM, BigModel (Zhipu), OpenRouter, Baidu Qianfan, HuggingFace Router, plus
  `localhost`/`127.0.0.1`.
- `dataSharing.hosts` mirrors the same list (the installer rejects an allowed host that no
  destination declares), the panel's host check mirrors the manifest again, and the warning for an
  unknown host no longer pastes the whole list into the chat.
- Tests now assert manifest ↔ panel host consistency, that every allowed host is declared in
  `dataSharing`, and that there are no duplicates.

## 2.1.2 — the model list is a real list

- **The model picker no longer uses `<datalist>`.** Its popup is painted by the WebView rather
  than by the page, and in the app it came out transparent, so the suggestion list looked empty.
  It is now the plugin's own dropdown: a `▾` toggle next to the field, filtering as you type,
  click an entry to fill the field, click outside or press Escape to close. It has its own opaque
  dark surface, so it cannot inherit the theme's transparency.
- The **Provider `<select>`** options also get explicit colours, so its native popup is not
  see-through either.

## 2.1.1 — the settings panel renders again

- **Fixed a broken modal introduced in 2.1.0.** Adding the provider field left one extra
  `</div>`, which closed `.settings-panel` early: the remaining fields became siblings in
  the overlay's row flex container, the panel was squeezed to a sliver, and it read as a
  transparent box with no text. The markup is balanced again.
- The panel now paints a literal dark colour underneath the theme gradient, so an empty
  theme custom property can no longer make it see-through.
- A markup check is part of the test run: unclosed or stray `div` tags fail the suite.

## 2.1.0 — Anthropic and Gemini support, with a model picker

- **Three provider families instead of one.** Settings now has a *Provider* selector:
  OpenAI-compatible (OpenAI, DeepSeek, OpenRouter, local servers), **Anthropic Claude** and
  **Google Gemini**. Each gets its own request builder, response normaliser and auth scheme:
  bearer header, `x-api-key` + `anthropic-version`, or the key as a query parameter. All three go
  through the same host bridge, so the key still never enters the panel.
- **Conversion layer in the panel:** OpenAI-style history is translated per request — Anthropic gets
  a top-level `system`, `tool_use`/`tool_result` blocks and merged same-role turns; Gemini gets
  `contents` with `functionCall`/`functionResponse` parts and `systemInstruction`. Responses are
  normalised back into the internal `{ content, tool_calls }` shape, so the tool loop is unchanged.
- **Model picker:** *Load the model list* calls the provider's `/models` through the host bridge
  (`GET`), fills a datalist on the model field, and filters Gemini models to those that support
  `generateContent`.
- **Streaming stays OpenAI-only** and the stream switches are disabled for the other providers;
  Anthropic and Gemini always use the bridge (whole response).
- `manifest.json`: `allowedHosts`/`dataSharing` now include `api.anthropic.com` and
  `generativelanguage.googleapis.com`.
- Settings fixes: provider defaults replace the base URL when switching, the malformed *Max Tokens*
  field is closed again, and *Test* runs against the provider selected in the dialog.
- Tests: 147 offline assertions (provider bodies, response normalisers, model-id extraction, routing).

## 2.0.3 — keyed storage, smaller prompt, endpoint guard

- **Synced data is split into keyed entries.** Instead of reading and rewriting the whole
  plugin blob on every turn, the plugin now uses `settings`, `conv-index` and one
  `conv:<id>` entry per conversation: a turn writes a single conversation, and two devices
  can no longer clobber unrelated conversations through last-writer-wins. The old
  single-blob store is migrated once and then emptied. There is no API to delete a synced
  key, so a deleted conversation is tombstoned with an empty value.
- **The tool schema shrank from 11.0 KB to 7.8 KB (~29%).** Same 25 tools, terser
  descriptions and fewer per-parameter texts; it is sent with every request.
- **`get_tasks` costs less.** Notes are opt-in (`include_notes`), `limit` defaults to 100,
  and the result is now `{ tasks, total }` so a truncated list is obvious. The context
  snapshot caps projects and tags at 40 entries each.
- **Custom endpoints are explained instead of failing silently.** A base URL whose host is
  not in `allowedHosts` now shows an actionable message in Settings, on *Test* and at the
  start of a turn, instead of a host-bridge error.
- Tests: 117 offline assertions.

## 2.0.2 — watchdog, stale reads, scheduled tasks, scrolling

- **The idle watchdog no longer kills slow answers.** One fixed 90 s timer covered the
  whole turn (up to 10 tool rounds) while a single host request may take 120 s, so a slow
  model could be reported as a hung panel. It is now a 180 s idle timer that is re-armed
  before every request and every tool call.
- **Writes drop the read cache synchronously.** The 2 s read cache used to be invalidated
  only by the `dataChanged` hook, which arrives over `postMessage` and could lose the race
  against the next tool call of the same round (`complete_task` → `get_tasks` returned the
  old list). Tools that change data now call `cacheDrop()` before returning.
- **Scheduled tasks are reported honestly.** `dueDay` does not win against `dueWithTime`
  or a reminder, and the API cannot clear those yet: `update_task` (`due_day`) and
  `plan_tasks_for_today` now return a `warning` the model can relay, instead of claiming a
  move that did not happen.
- **Scrolling respects the reader.** The panel only follows new content when it is already
  near the bottom (80 px); opening or switching a conversation still jumps to the newest
  message.
- Tests: 83 offline assertions.

## 2.0.1 — aligned with the current plugin API

Checked against the app's own docs (`docs/plugin-development.md`) and `@super-productivity/plugin-api`
`types.ts`, and against the API surface SP 20.1.0 actually injects into an iframe.

- **`plugin.js` is now the host-side controller.** It registers the *AI Assistant: open chat*
  shortcut, keeps `currentTaskChange` state, and answers the panel's message round-trips
  (`PLUGIN_MESSAGE`): secrets, tracked task, chat call.
- **The API key moved to secret storage** (`setSecret`/`getSecret`/`deleteSecret`): local-only,
  never synced, exported or backed up. A key left in the synced plugin data by an older
  version is migrated on first start and removed from the blob. The panel never receives it.
- **The chat call runs in `plugin.js`** through `PluginAPI.request` (`"http"` +
  `allowedHosts`). A plain message round-trip is not bound by the iframe bridge's 30 s
  API-call timeout, which cut off long answers; the old `bridgeChat` in the iframe is gone.
  Streaming stays opt-in via a direct request with a 12 s deadline, then the bridge.
- **Current task fields:** `getDayContext()` supplies the logical day (`todayStr`); “on
  Today” is `dueDay === todayStr` — the legacy `plannedAt` field is gone from the code,
  the tool schema and the filters. `addTask`/`updateTask` pass
  `isIgnoreShortSyntax: true` for model-written titles.
- **Current methods:** `startTracking()`/`stopTracking()` instead of `ToggleStart` +
  `SetCurrentTask` dispatches, `reorderTasks()` instead of rewriting `project.taskIds`,
  `showSnack()` instead of the `[Snack] Show` action, `getSelectedTask()` and
  `getActiveWorkContext()` in the context snapshot.
- **Hooks instead of monkey-patching:** `dataChanged` invalidates the read cache,
  `dayChange` refreshes the day, `currentTaskChange` feeds the timer tools — so
  `PluginAPI` is no longer wrapped.
- `manifest.json`: `minSupVersion` 20.1.0, permission list reduced to what is used
  (plus the secret methods), `hooks: [currentTaskChange, dataChanged, dayChange]`,
  `uiKit: true`; `allowedHosts` and `dataSharing` kept consistent.
- Settings: the key field is empty with a “saved on this device” hint and a
  *Remove the saved key* action; **Test** now uses the same transport as the chat,
  with the typed key, so it can be checked before saving.
- Tests: 69 offline assertions (day helpers, secret bridge, host chat, param fallback,
  HTTP error passthrough) and an e2e fake `plugin.js` for the browser harness.

## 1.9.4 — no more 12s probe by default

`PluginAPI.request` (the host bridge) is now the default transport as soon as the host
offers it. Direct `fetch` is opt-in via *Try direct network first (needed for streaming)*,
because in the Android app it stalls for 12s before the fallback — and that probe was
paid on every request that started with a fresh config.

## 1.9.3 — repack for install

No behavioural change: the 1.9.2 archive was rebuilt under the same file name, which left a stale MediaStore entry and made the installer read a truncated ZIP ("解压失败"). Repacked as a new file name.

## 1.9.2 — deadline that does not depend on abort

In the app's WebView a fetch stuck before the response headers never settles, not even after `abort()`, so the 1.9.1 deadline never fired its fallback. The direct-fetch attempt is now raced against a timer (`Promise.race`): after 12s the turn abandons it and continues with `PluginAPI.request`. The orphaned request is left to die on its own.

## 1.9.1 — make the bridge fallback actually run

- The 12s first-response deadline abort was reported as `AbortError`, which the turn treated as a user Stop, so the `PluginAPI.request` fallback never ran. A deadline abort is now an ordinary error and the bridge is tried.
- The 90s watchdog resets the panel instead of only aborting a fetch the WebView never rejects.

## 1.9.0 — align with the current plugin API docs

Following `docs/plugin-development.md` (master) and `@super-productivity/plugin-api` `types.ts`:

- **Network access now uses the documented path.** Direct `fetch` from the iframe is not part of the plugin contract ("remote assets depend on the app/runtime CSP"), so the plugin first tries `fetch` (the only way to stream) with a 12s first-response deadline and then falls back to `PluginAPI.request`, which is the host's guarded HTTP bridge. The working transport is remembered in the config.
- `manifest.json` declares `"http"` in `permissions` plus `allowedHosts` (`api.deepseek.com`, `api.openai.com`, `openrouter.ai`, `localhost`, `127.0.0.1`) — without them the host rejects `PluginAPI.request`. It also declares `dataSharing`, so the install dialog can state what leaves the device.
- `buildContext()` falls back to `getTasks()` when `getCurrentContextTasks()` is missing or slow, because iframe plugins only receive a filtered API surface.
- Diagnostics name the transport in use (`POST …` vs `POST(bridge) …`).

## 1.8.2 — in-panel request diagnostics

- Each request now prints its phases into the chat (endpoint, model, `stream` flag, HTTP status, content-type, body/reader availability, first chunk size, stream end, errors and aborts). The host iframe console is not reachable on a phone, so the panel is the only place to look.
- Stop now resets the panel immediately (guarded by a run token) even if the transport never settles, and a 90s watchdog aborts a request that never completes.
- New setting: *Show request diagnostics* (on by default, `config.debug = false` silences it).

## 1.8.1 — in-app robustness

- `buildContext()` and every tool call are now bounded by a timeout (4s / 20s). A host API call that never settles can no longer wedge the chat in "Thinking..." forever — the turn proceeds without context, or the tool reports `Tool timed out: <name>` to the model.
- `tests/e2e/server.py` now streams real SSE (text deltas and fragmented `tool_calls`), so the streaming parser can be exercised end to end locally.

## 1.8.0 — optimization pass

### Fixed

- `stop_task` no longer toggles the timer blindly — with no timer running the old code *started* one. It now resolves the real timer state (and refuses to guess when the host cannot report it).
- `start_task` is idempotent for the already-running task, checks that the task exists and is not completed, and stops a previous timer explicitly.
- `createConversation()` could produce duplicate ids for two conversations created in the same millisecond.
- Message pruning (`slice(-50)`) could cut an `assistant(tool_calls)` message away from its `tool` replies, which makes OpenAI-compatible endpoints reject the whole request. Pruning now always starts on a user turn.
- `get_tasks` accepted `include_archived` but ignored it; archived tasks are now merged in.
- `reorder_tasks` wrote a non-existent `_order` field; it now updates `project.taskIds` / `task.subTaskIds`.
- Stored messages kept the whole app-context snapshot inside every user turn, so history grew and every follow-up re-sent stale context.
- Markdown: `*`/`+` bullets rendered as literal asterisks, code fences with `~~~` or a missing closing fence were not rendered, `snake_case` identifiers could be italicised.
- Messages could stay invisible (opacity 0) when the host throttles or pauses CSS animations; the entry animation now only moves the bubble.
- `showSnack()` built HTML from a string; it now sets text content.

### Added

- Streaming responses (SSE) with a live preview, including incremental `tool_calls` assembly, with automatic fallback to non-streamed requests.
- Stop button — aborts the in-flight request (`AbortController`) instead of disabling the send button.
- Retry with backoff on 429/5xx, honouring `Retry-After`.
- `max_completion_tokens` / temperature compatibility retry for models that reject the classic parameters.
- "Test" button in settings to check endpoint + key before chatting.
- "Stream responses" toggle.
- Per-tool progress text in the thinking indicator (`Running get_tasks...`).
- Fresh system prompt (date/time) per request instead of once at load.
- Short read cache for `PluginAPI` reads, invalidated on any write.
- Offline unit tests (`tests/unit.test.js`, 46 assertions) and a local e2e harness (`tests/e2e/server.py` + `mock-plugin.js`).

### Changed

- History trimming now has a 48k character budget, and the app-context snapshot is attached only at request time (never persisted).
- Tool-call loop limit raised from 5 to 10 rounds, with an explicit message when the limit is hit.
- Conversation saves are debounced to avoid rewriting the whole synced blob on every token and on every rename.

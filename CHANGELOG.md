# Changelog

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

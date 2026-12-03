# AI Assistant Plugin for Super Productivity

An AI assistant plugin for Super Productivity. Chat with a model to manage tasks, projects and tags.
Works with **OpenAI-compatible APIs**, **Anthropic Claude** and **Google Gemini**, and loads the model
list from the provider you pick.

## Features

- 🤖 Chat with AI to manage your tasks
- 📋 Create, update, delete, complete tasks — single or bulk
- 📁 Manage projects and tags
- ⏱️ Start/stop timers, set current task, plan for today
- 🏷️ Add/remove individual tags without replacing others
- 📊 Worklog reports: time per day/project/tag, estimate accuracy
- 🔄 Agentic tool calling — AI auto-executes operations (up to 10 rounds)
- 📝 Markdown rendering for AI responses (headers, tables, code blocks, lists)
- 🔐 The API key lives in the app's device-only secret storage — never synced, exported or backed up
- 🌐 Requests run through the host HTTP bridge (`plugin.js` + `PluginAPI.request`), so the key never enters the panel and there is no 30 s bridge cap
- ⚡ Optional streaming via a direct request, with an automatic fall back to the bridge
- 🛑 Stop button — cancel a running request at any time
- 🔁 Automatic retry on 429/5xx with `Retry-After` support, plus `max_completion_tokens` compatibility for newer models
- 💬 Multiple conversations with a dropdown selector
- 🔌 Three provider families: OpenAI-compatible (OpenAI, DeepSeek, OpenRouter, local), Anthropic, Google Gemini
- 📋 Model picker: pulls the provider's live model list into the field
- ⚙️ Configurable: provider, base URL, model, max tokens, temperature, streaming

## Installation

1. Download `ai-assistant-plugin.zip` from [Releases](https://github.com/ai-eifying/ai-assistant-plugin/releases/latest)
2. Open Super Productivity → Settings → Plugins → *Choose plugin file* (at the bottom of the list)
3. Select the zip file and confirm the data-sharing notice
4. Open the panel (plugin side panel, or the *AI Assistant: open chat* shortcut) and click ⚙️ to add your API key

> Use the archive attached to a **Release**. The green *Code → Download ZIP* button produces a
> folder-wrapped archive (`ai-assistant-plugin-master/manifest.json`, …); the installer needs
> `manifest.json` at the **root** of the zip and otherwise fails with
> *“Plugin manifest (manifest.json) not found in Zip File”*. Check any archive with
> `unzip -l your.zip | head` — the four plugin files must be listed without a directory prefix.

## Configuration

Click the ⚙️ button in the top-right corner of the plugin panel:

| Field | Default | Description |
|-------|---------|-------------|
| Provider | OpenAI-compatible | OpenAI-compatible / Anthropic Claude / Google Gemini. Claude and Gemini always use the host bridge, so they do not stream |
| API Key | *(required)* | Your OpenAI-compatible API key. Kept in the app's device-only secret store; the panel never receives it |
| Base URL | `https://api.openai.com/v1` | OpenAI-compatible endpoint |
| Model | `gpt-4o` | Model id; the *Load the model list* link fills it from the provider |
| Max Tokens | `4096` | Max response tokens |
| Temperature | `0.7` | Response creativity (0-2), omitted when left empty |
| Stream answers | off | Needs a direct request from the panel; on Android that can stall, so the turn falls back to the host bridge after ~12 s |
| Show request diagnostics | on | Prints request phases into the chat |

The **Test** button sends a one-token request through the same transport the chat uses
(with the key currently typed, so it can be tested before saving).

A key saved by an older version inside the synced plugin data is moved into secret
storage on first start and removed from the synced blob.

Supports any OpenAI-compatible API (DeepSeek, Claude via proxy, local models, etc.)

## Supported Operations

| Category | Tools | Description |
|----------|-------|-------------|
| **Tasks** | `create_task`, `get_tasks`, `update_task`, `complete_task`, `delete_task` | Full CRUD with advanced filters (search, overdue, planned, recurring) |
| **Bulk** | `bulk_complete_tasks`, `bulk_update_tasks` | Batch operations, up to 100 tasks |
| **Tags** | `add_tag_to_task`, `remove_tag_from_task` | Add/remove single tags without replacing others |
| **Subtasks** | `create_task_with_subtasks` | Create parent + subtasks in one call |
| **Planning** | `plan_tasks_for_today` | Add/remove tasks from Today view |
| **Timer** | `get_current_task`, `start_task`, `stop_task` | Time tracking control (never starts a timer by accident) |
| **Reorder** | `reorder_tasks`, `move_task_to_project` | Reorder via `project.taskIds` / `task.subTaskIds`, move between projects |
| **Worklog** | `get_worklog` | Time reports by day/project/tag with estimate accuracy |
| **Projects** | `get_projects`, `create_project`, `update_project` | Project management |
| **Tags** | `get_tags`, `create_tag`, `update_tag` | Tag management |
| **Context** | `set_active_work_context` | Switch active project/tag view |
| **UI** | `show_notification` | Show snackbar notifications |

### Task Filters (`get_tasks`)

| Filter | Description |
|--------|-------------|
| `project_id` | Filter by project |
| `tag_id` | Filter by tag |
| `include_done` | Include completed tasks |
| `include_archived` | Also merge archived tasks into the result |
| `search_query` | Case-insensitive title/notes search |
| `parents_only` | Exclude subtasks |
| `overdue` | Due date before today |
| `unscheduled` | No due date set |
| `planned_for_today` | Planned for today |
| `recurring_only` | Only recurring tasks |

## How it talks to Super Productivity (v2.0.0)

The plugin uses the current plugin API (`docs/plugin-development.md`, `types.ts`):

- **`plugin.js` is the host-side controller.** It registers the *AI Assistant: open chat*
  shortcut, listens to `currentTaskChange`, and answers the panel's message round-trips:
  secrets (`getSecret`/`setSecret`/`deleteSecret`), the tracked task, and the chat call.
- **The panel (`index.html`) never sees the API key.** It asks `plugin.js` for a completion;
  the host script reads the key from secret storage and calls `PluginAPI.request`
  (declared with `"http"` + `allowedHosts`). The message round-trip is not bound by the
  iframe bridge's 30 s API-call timeout, which a chat completion easily exceeds.
- **Streaming stays opt-in.** Only a direct `fetch` can stream; in the Android app the
  WebView can stall one before the response headers, so it is raced against a 12 s
  deadline and the turn continues through the bridge. The config remembers the result.
- **One request builder per provider.** OpenAI-compatible calls post to `/chat/completions` with a
  bearer token; Anthropic posts to `/messages` with `x-api-key` + `anthropic-version` and blocks for
  tool use/results; Gemini posts to `/models/<model>:generateContent` with the key in the query string
  and `functionCall`/`functionResponse` parts. The panel builds the body, `plugin.js` adds the key.
- **30 hosts are pre-allowed** (OpenAI, DeepSeek, OpenRouter, Groq, Mistral, Moonshot, SiliconFlow,
  DashScope, Volcengine Ark, Z.ai, MiniMax, Cohere, Together, Fireworks, Perplexity, xAI,
  Cerebras, DeepInfra, SambaNova, HuggingFace Router, NVIDIA NIM, BigModel, Qianfan, Gemini,
  Anthropic, …). Anything else needs its host in `allowedHosts` **and** in `dataSharing.hosts`;
  the installer rejects a host that no data destination declares.
- **Custom endpoints must be declared.** A base URL whose host is not in
  `allowedHosts` cannot be reached through the host bridge; the plugin says so in Settings
  and refuses the turn instead of failing with an opaque error. Add the host to
  `manifest.json` and reinstall to use a self-hosted server.
- **Tasks use the current fields:** the logical day comes from `getDayContext()`
  (`todayStr`, start-of-next-day offset) instead of UTC dates, "on Today" means
  `dueDay === todayStr` — there is no `plannedAt` any more. Titles created or renamed by
  the model are passed with `isIgnoreShortSyntax: true`.
- **Timers use `startTracking()` / `stopTracking()`** and the tracked task is read from the
  `currentTaskChange` hook (plugin.js keeps it even while the panel is closed). Task
  ordering uses `reorderTasks()`, notifications use `showSnack()`.
- **Synced data is keyed**, not one blob: `settings`, `conv-index` and `conv:<id>`, so a
  turn writes one conversation and the plugin store stays syncable. Keys cannot be deleted
  through the API, so a deleted conversation is emptied instead.
- `manifest.json` declares `hooks`, `permissions` (including the secret methods),
  `allowedHosts`, `dataSharing`, `sidePanel`, `uiKit` and `minSupVersion` accordingly;
  `minSupVersion` is 20.1.0, the release every method here is verified against.

## How requests are built (v1.8.0+)

- The app context snapshot (current tasks, projects, tags) is attached **only to the newest user turn at request time** and is never persisted, so stored history stays small and each follow-up costs fewer tokens.
- History is trimmed to a character budget (48k) before each request and always starts on a user turn, so an `assistant(tool_calls)` message is never split from its `tool` replies.
- Read-only `PluginAPI` calls are cached for 2s and invalidated by any write, which removes the repeated `getTasks()` round-trips inside a tool loop.
- Non-`user` API parameters (temperature) are omitted unless configured; `max_tokens` is retried once as `max_completion_tokens` if the model rejects it.

## Development

```
├── manifest.json        # Plugin metadata, permissions, hooks, allowedHosts, dataSharing
├── plugin.js            # Host side: secret storage, chat request, shortcut, tracking hook
├── index.html           # Chat UI + tool execution (all inline)
├── icon.svg             # Plugin icon
└── tests/               # Offline unit tests + local e2e harness
```

### Tests

```bash
node tests/unit.test.js          # 150 assertions, no dependencies
python3 tests/e2e/server.py 8765 # mock PluginAPI, mock plugin.js, mock OpenAI endpoint
curl -s http://127.0.0.1:8765/index.html | head -3
```

The e2e harness serves the real `index.html` with a mocked `PluginAPI` and a mock
`/v1/chat/completions` endpoint (one tool-call round, then a markdown answer), so the
chat loop, tool execution, markdown renderer and persistence can be checked in a browser.

### Build / Package

```bash
cd ~/server/ai-assistant-plugin && python3 -c "
import zipfile
with zipfile.ZipFile('ai-assistant-plugin.zip', 'w', zipfile.ZIP_DEFLATED) as zf:
    for f in ['manifest.json', 'plugin.js', 'index.html', 'icon.svg']:
        zf.write(f, f)
        print(f'  added: {f}')
"
```

Output: `ai-assistant-plugin.zip` in the project root.

## Requirements

- Super Productivity v20.1.0+
- An OpenAI-compatible API key (entered in the plugin, stored on the device only)

## Acknowledgements

Built with input from the Super Productivity community:

- **[@FanaticExplorer](https://github.com/FanaticExplorer)** — [PR #2](https://github.com/ai-eifying/ai-assistant-plugin/pull/2)
  routed LLM calls through the host instead of calling providers from the iframe, which is what
  fixed requests failing on Android. The host bridge in v2.0.1 follows that proposal, including
  the curated `allowedHosts` approach.
- **[@BigWebstas](https://github.com/BigWebstas)** — [PR #3](https://github.com/ai-eifying/ai-assistant-plugin/pull/3)
  proposed the provider abstraction (OpenAI / Claude / Gemini) with per-provider request adapters
  and a model picker fed from each provider's `/models` endpoint; v2.1.0 ships that design.
- **[@Noggin79s](https://github.com/Noggin79s)** — [Issue #4](https://github.com/ai-eifying/ai-assistant-plugin/issues/4)
  reported the `manifest.json not found` installer error, which is why the installation steps now
  point at the Releases archive.

Both pull requests were closed as superseded because `master` had been rewritten before they could
land, not because the ideas were wrong — the shipped code follows them.

## License

MIT

# AI Assistant Plugin for Super Productivity

An OpenAI-powered AI assistant plugin that lets you manage tasks, projects, and tags via natural language chat.

## Features

- 🤖 Chat with AI to manage your tasks
- 📋 Create, update, delete, complete tasks — single or bulk
- 📁 Manage projects and tags
- ⏱️ Start/stop timers, set current task, plan for today
- 🏷️ Add/remove individual tags without replacing others
- 📊 Worklog reports: time per day/project/tag, estimate accuracy
- 🔄 Agentic tool calling — AI auto-executes operations (up to 10 rounds)
- 📝 Markdown rendering for AI responses (headers, tables, code blocks, lists)
- ⚡ Streaming responses with a live preview (falls back to plain requests when the endpoint does not support it)
- 🛑 Stop button — cancel a running request at any time
- 🔁 Automatic retry on 429/5xx with `Retry-After` support, plus `max_completion_tokens` compatibility for newer models
- 💬 Multiple conversations with a dropdown selector
- ⚙️ Configurable: API key, base URL, model, max tokens, temperature, streaming

## Installation

1. Download the latest `ai-assistant-plugin.zip` from Releases
2. Open Super Productivity → Settings → Plugins → Load unpacked
3. Select the zip file
4. Click the ⚙️ button in the plugin panel to configure your API key

## Configuration

Click the ⚙️ button in the top-right corner of the plugin panel:

| Field | Default | Description |
|-------|---------|-------------|
| API Key | *(required)* | Your OpenAI API key |
| Base URL | `https://api.openai.com/v1` | OpenAI-compatible endpoint |
| Model | `gpt-4o` | Model name |
| Max Tokens | `4096` | Max response tokens |
| Temperature | `0.7` | Response creativity (0-2), omitted when left empty |
| Stream responses | on | Turn off if the endpoint rejects streamed tool calls |

The **Test** button sends a one-token request and reports whether the endpoint and key work.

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

## Network transport (v1.9.0+)

Plugin iframes are served through `srcdoc` and, per the plugin guide, "remote assets
depend on the app/runtime CSP and should not be relied on". On the Android app a direct
`fetch()` from the panel hangs before the response headers and never settles — not even
after `abort()`. So:

1. The plugin first tries `fetch` (the only way to stream) and races it against a 12s
   deadline (`Promise.race`, because abort does not settle a stuck fetch in that WebView).
2. On timeout it switches to `PluginAPI.request`, the host's guarded HTTP bridge, and
   stores `transport: "bridge"` in its config, so later turns skip step 1.
3. `manifest.json` therefore declares `"http"` in `permissions`, an `allowedHosts` list and
   a `dataSharing` block (the host rejects `PluginAPI.request` without the first two).

Consequence: replies are not streamed in the app (the bridge returns whole JSON). The
Stream toggle still applies to runtimes where direct `fetch` works.

## How requests are built (v1.8.0+)

- The app context snapshot (current tasks, projects, tags) is attached **only to the newest user turn at request time** and is never persisted, so stored history stays small and each follow-up costs fewer tokens.
- History is trimmed to a character budget (48k) before each request and always starts on a user turn, so an `assistant(tool_calls)` message is never split from its `tool` replies.
- Read-only `PluginAPI` calls are cached for 2s and invalidated by any write, which removes the repeated `getTasks()` round-trips inside a tool loop.
- Non-`user` API parameters (temperature) are omitted unless configured; `max_tokens` is retried once as `max_completion_tokens` if the model rejects it.

## Development

```
├── manifest.json        # Plugin metadata
├── plugin.js            # Background: register buttons/shortcuts
├── index.html           # Chat UI + AI integration (all inline)
├── icon.svg             # Plugin icon
└── tests/               # Offline unit tests + local e2e harness
```

### Tests

```bash
node tests/unit.test.js          # 46 assertions, no dependencies
python3 tests/e2e/server.py 8765 # mock PluginAPI + mock OpenAI endpoint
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

- Super Productivity v13.0.0+
- OpenAI-compatible API key

## License

MIT

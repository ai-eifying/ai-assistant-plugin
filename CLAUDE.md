# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Super Productivity plugin (manifest v1) that provides an AI chat panel for task management via OpenAI-compatible APIs. Single-file architecture — all CSS, HTML, and JS live inline in `index.html` (~1400 lines). No build system, no dependencies at runtime; tests run on plain Node.

## File map

| File | Role |
|------|------|
| `manifest.json` | Plugin metadata, Super Productivity API permissions, hooks |
| `plugin.js` | Background script — minimal, just logs load |
| `index.html` | The entire plugin: CSS, settings modal, chat UI, tool definitions, AI loop, markdown renderer |
| `icon.svg` | Plugin icon |
| `tests/unit.test.js` | Offline unit tests; extracts the inline script and runs it in a `vm` sandbox with stubs |
| `tests/e2e/server.py` | Mock OpenAI endpoint + serves `index.html` with a mocked `PluginAPI` |
| `tests/e2e/mock-plugin.js` | In-browser `PluginAPI` mock (tasks/projects/tags/persistence) |

## Key architecture (index.html)

**Runtime environment:** The Super Productivity host injects `PluginAPI` globally. All data operations go through it — there are no direct DB or filesystem calls.

**Data flow:**
1. `sendMessage()` appends the raw user text to `messages[]` (no context blob is stored)
2. Each round builds a payload: `buildSystemPrompt()` + `trimHistory(...)` + `withAppContext(...)` (context goes on the newest user turn only)
3. `chatCompletion()` streams when possible (`config.stream`), parses SSE deltas incl. `tool_calls` fragments, and falls back to a plain request if the endpoint ignores `stream: true`
4. `executeTool()` dispatches to `PluginAPI`; results go back as `tool` messages and the loop continues (max 10 rounds)
5. Final text is rendered with `renderMarkdown()`; every turn persists through a debounced `scheduleSaveConversations()`

**Cancellation:** `activeRequest` holds an `AbortController`; the send button turns into a stop button while `isProcessing` and calls `stopGeneration()`.

**Reads and caching:** `cacheGet('tasks'|'projects'|'tags', loader)` caches read-only `PluginAPI` calls for 2s. `patchPluginWrites()` wraps mutating `PluginAPI` methods at init to drop that cache. New write paths must go through the wrapped methods or call `cacheDrop()`.

**Timer state:** `resolveCurrentTaskId()` prefers `PluginAPI.getAppState()` and sets `currentTaskKnown`; `stop_task` refuses to toggle blindly when the state is unknown (toggling with no timer running would start one).

**Persistence:** config and conversations live in `loadSyncedData()`/`persistDataSynced()` under `ai-assistant-config` and `ai-assistant-conversations` (legacy `ai-assistant-conversation` is migrated). Stored conversations are pruned with `pruneMessages()` (never splits tool-call groups), max 20 conversations × 50 messages.

**Tool definitions** (`var tools = [...]`): 24 tools covering tasks (CRUD, bulk, subtasks, reorder, tags, planning, worklog), projects, tags, app context, and notifications. These are passed to the function-calling API.

**Markdown rendering:** Custom regex-based renderer in `renderMarkdown()` — not a library. Code fences (` ``` ` and `~~~`, closing fence optional) and inline code are stashed behind `\u0000CB<n>\u0000` tokens before HTML escaping; lists accept `-`, `*`, `+` and `1.` markers. All model output is HTML-escaped and `javascript:`/`data:` links are dropped.

## Tests

```bash
node tests/unit.test.js           # 46 assertions (history trimming, markdown, SSE parsing, retries)
python3 tests/e2e/server.py 8765  # then open http://127.0.0.1:8765/index.html
```

When changing `index.html`, keep the `<script>` block self-contained: the unit test instantiates it in a `vm` context and only stubs `document`, `fetch`, `PluginAPI`.

## CI/CD

Push to `master` triggers `.github/workflows/release.yml`: reads version from `manifest.json`, creates a GitHub Release with a zipped plugin package (manifest + index.html + plugin.js + icon.svg + README). No-op if the version tag already exists.

**Release flow:** bump `version` in `manifest.json` → commit → push to master. CI handles the rest.

## Build / Package

```bash
cd ~/server/ai-assistant-plugin && python3 -c "
import zipfile
with zipfile.ZipFile('ai-assistant-plugin.zip', 'w', zipfile.ZIP_DEFLATED) as zf:
    for f in ['manifest.json', 'plugin.js', 'index.html', 'icon.svg']:
        zf.write(f, f)
"
```

## Version history convention

Commit messages follow the pattern `vX.Y.Z: short description`. Tags are `vX.Y.Z`. User-visible changes go into `CHANGELOG.md`.

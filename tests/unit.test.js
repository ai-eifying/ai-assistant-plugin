#!/usr/bin/env node
// Offline unit tests for the plugin script inside index.html.
// Usage: node tests/unit.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const match = html.match(/<script>([\s\S]*)<\/script>/);
if (!match) {
  console.error('cannot find the inline <script> in index.html');
  process.exit(2);
}
// Drop the bootstrap so the sandbox only declares things.
const src = match[1].replace(/waitForPlugin\(\);\s*$/m, '');

const listeners = {};
const host = { handler: null, calls: [] };
const sandbox = {
  console, setTimeout, clearTimeout, AbortController, TextDecoder, TextEncoder,
  Promise, Date, Math, JSON, isNaN, parseInt, parseFloat, String, Number, Array, Object, URL,
  fetch: null,
  addEventListener(type, fn) {
    (listeners[type] = listeners[type] || []).push(fn);
  },
  document: {
    getElementById: () => null,
    createElement: () => ({
      appendChild() {}, querySelector: () => null, setAttribute() {},
      classList: { toggle() {}, add() {}, remove() {}, contains: () => false }
    })
  }
};
sandbox.window = sandbox;

function reply(payload) {
  (listeners.message || []).forEach((fn) => fn({ source: sandbox.parent, data: payload }));
}

sandbox.parent = {
  postMessage(message) {
    host.calls.push(message);
    Promise.resolve()
      .then(() => host.handler(message.message))
      .then(
        (result) => reply({ type: 'PLUGIN_MESSAGE_RESPONSE', messageId: message.messageId, result }),
        (err) => reply({ type: 'PLUGIN_MESSAGE_ERROR', messageId: message.messageId, error: String((err && err.message) || err) })
      );
  }
};

sandbox.PluginAPI = {};
vm.createContext(sandbox);
vm.runInContext(src, sandbox, { filename: 'index.html<script>' });

let pass = 0;
const fails = [];
function ok(name, cond, extra) {
  if (cond) pass++; else fails.push(name + (extra ? ' :: ' + extra : ''));
}
function eq(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), 'got ' + JSON.stringify(actual));
}

// ---------- day helpers ----------
eq('localDayString pads', sandbox.localDayString(new Date(2026, 0, 5)), '2026-01-05');
eq('localDayString full', sandbox.localDayString(new Date(2026, 10, 30)), '2026-11-30');
sandbox.dayCtx = { todayStr: '2026-11-30', startOfNextDayDiffMs: 7200000 };
eq('todayStr uses day context', sandbox.todayStr(), '2026-11-30');
sandbox.dayCtx = null;
eq('todayStr falls back to the calendar', sandbox.todayStr(), sandbox.localDayString(new Date()));

// ---------- context / history helpers ----------
eq('stripAppContext', sandbox.stripAppContext('hi\n\n---\n[App Context]\n{"a":1}'), 'hi');
eq('stripAppContext no-op', sandbox.stripAppContext('plain'), 'plain');

const long = [];
for (let i = 0; i < 60; i++) {
  if (i % 3 === 0) long.push({ role: 'user', content: 'u' + i });
  else if (i % 3 === 1) long.push({ role: 'assistant', content: null, tool_calls: [{ id: 'c' + i }] });
  else long.push({ role: 'tool', tool_call_id: 'c' + (i - 1), content: 'r' + i });
}
const pruned = sandbox.pruneMessages(long, 50);
ok('pruneMessages keeps <=50', pruned.length <= 50, pruned.length);
ok('pruneMessages starts at user', pruned[0].role === 'user', pruned[0].role);

const tiny = sandbox.trimHistory(long, 20);
ok('trimHistory always starts at user', tiny[0] && tiny[0].role === 'user', tiny[0] && tiny[0].role);
const trimmed = sandbox.trimHistory(long, 120);
ok('trimHistory starts at user', trimmed[0] && trimmed[0].role === 'user', trimmed[0] && trimmed[0].role);
ok('trimHistory keeps the tail', trimmed[trimmed.length - 1].content === long[long.length - 1].content);

const hist = [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }];
const withCtx = sandbox.withAppContext(hist, 'CTX');
eq('withAppContext attaches to last user', withCtx[2].content, 'c\n\n---\n[App Context]\nCTX');
eq('withAppContext does not mutate input', hist[2].content, 'c');

const stripped = sandbox.withStrippedContent({ role: 'user', content: 'q\n\n---\n[App Context]\nzzz', extra: 1 });
eq('withStrippedContent strips', stripped.content, 'q');
eq('withStrippedContent keeps fields', stripped.extra, 1);

// ---------- markdown ----------
const md = sandbox.renderMarkdown;
ok('md heading', md('# Title').includes('<h1>Title</h1>'), md('# Title'));
ok('md dash list', md('- a\n- b').includes('<ul><li>a</li><li>b</li></ul>'), md('- a\n- b'));
ok('md star list', md('* a\n* b').includes('<ul><li>a</li><li>b</li></ul>'), md('* a\n* b'));
ok('md ordered list', md('1. a\n2. b').includes('<ol><li>a</li><li>b</li></ol>'), md('1. a\n2. b'));
ok('md bold', md('this is **bold** ok').includes('<strong>bold</strong>'), md('this is **bold** ok'));
ok('md snake_case untouched', md('use snake_case_name here').includes('snake_case_name'), md('use snake_case_name here'));
ok('md inline code escaped', md('run `a<b` now').includes('<code>a&lt;b</code>'), md('run `a<b` now'));
const fenced = md('```js\nif (a < b) { call() } // *not italic*\n```');
ok('md fenced block escaped', fenced.includes('&lt; b'), fenced);
ok('md fenced block not italicised', !fenced.includes('<em>'), fenced);
const unclosed = md('```\nconst a = 1;');
ok('md unclosed fence still renders', unclosed.includes('<pre><code>') && unclosed.includes('const a = 1;'), unclosed);
ok('md json fence', md('```json\n{"a": 1}\n```').includes('a&quot;: 1'), md('```json\n{"a": 1}\n```'));
const table = md('| a | b |\n|---|---|\n| 1 | 2 |');
ok('md table', table.includes('<th>a</th>') && table.includes('<td>1</td>'), table);
const link = md('[x](javascript:alert(1))');
ok('md blocks javascript url', !link.includes('<a '), link);
ok('md normal link', md('[x](https://a.b/c)').includes('<a href="https://a.b/c"'), md('[x](https://a.b/c)'));
ok('md escaped html', md('hi <img src=x onerror=alert(1)>').includes('&lt;img'), md('hi <img src=x onerror=alert(1)>'));
ok('md blockquote', md('> quoted').includes('<blockquote>quoted</blockquote>'), md('> quoted'));
ok('md code placeholder not leaked', !md('```\nx\n```').includes('\u0000'));

// ---------- streaming ----------
function sseResponse(chunks) {
  let i = 0;
  return {
    headers: { get: () => 'text/event-stream' },
    body: {
      getReader() {
        return {
          read() {
            if (i >= chunks.length) return Promise.resolve({ done: true, value: undefined });
            return Promise.resolve({ done: false, value: new TextEncoder().encode(chunks[i++]) });
          },
          cancel() {}
        };
      }
    }
  };
}

(async () => {
  const chunks = [
    ': keepalive\r\n',
    'data: {"choices":[{"delta":{"content":"Hel"}}]}\r\n',
    'data: {"choices":[{"delta":{"content":"lo"}}]}\r\n',
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"get_tasks","arguments":"{\\"a\\":"}}]}}]}\r\n',
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"1}"}}]}}]}\r\n',
    'data: [DONE]\r\n'
  ];
  const streamed = await sandbox.readStream(sseResponse(chunks));
  eq('stream content', streamed.content, 'Hello');
  ok('stream tool call parsed', streamed.tool_calls && streamed.tool_calls.length === 1, JSON.stringify(streamed.tool_calls));
  eq('stream tool args', streamed.tool_calls[0].function.arguments, '{"a":1}');
  eq('stream tool name', streamed.tool_calls[0].function.name, 'get_tasks');

  // ---------- request building / direct-fetch fallbacks (no host script yet) ----------
  sandbox.config = { apiKey: 'k', baseUrl: 'https://api.example/v1', model: 'm', maxTokens: 4096 };
  const body = sandbox.buildRequestBody([{ role: 'user', content: 'x' }]);
  ok('body has no temperature when unset', body.temperature === undefined, JSON.stringify(body));
  eq('body max_tokens', body.max_tokens, 4096);
  sandbox.config.temperature = 0.3;
  eq('body temperature', sandbox.buildRequestBody([]).temperature, 0.3);
  eq('normalizeBaseUrl strips slashes', sandbox.normalizeBaseUrl(), 'https://api.example/v1');

  const calls = [];
  sandbox.fetch = async (url, opts) => {
    const b = JSON.parse(opts.body);
    calls.push(b);
    eq('fetch auth header', opts.headers.Authorization, 'Bearer k');
    if (b.stream) {
      return { ok: false, status: 400, headers: { get: () => 'application/json' }, text: async () => '{"error":{"message":"stream not supported"}}' };
    }
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ choices: [{ message: { content: 'plain answer' }, finish_reason: 'stop' }] }) };
  };
  sandbox.config.stream = undefined;
  const fb = await sandbox.chatCompletion([{ role: 'user', content: 'hi' }], new AbortController().signal);
  eq('fallback content', fb.content, 'plain answer');
  eq('fallback call count', calls.length, 2);
  ok('fallback second call not streamed', calls[1].stream === undefined);

  let n = 0;
  sandbox.fetch = async (url, opts) => {
    const b = JSON.parse(opts.body);
    n++;
    if (b.max_tokens && n === 1) {
      return { ok: false, status: 400, headers: { get: () => 'application/json' }, text: async () => '{"error":{"message":"Unsupported parameter: max_tokens"}}' };
    }
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ choices: [{ message: { content: 'ok2' } }] }) };
  };
  sandbox.config.stream = false;
  const pr = await sandbox.chatCompletion([{ role: 'user', content: 'hi' }], new AbortController().signal);
  eq('param fallback content', pr.content, 'ok2');

  let m = 0;
  sandbox.fetch = async () => {
    m++;
    if (m < 3) return { ok: false, status: 429, headers: { get: () => '0' }, text: async () => 'rate limited' };
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ choices: [{ message: { content: 'after retry' } }] }) };
  };
  const rr = await sandbox.chatCompletion([{ role: 'user', content: 'hi' }], new AbortController().signal);
  eq('429 retry content', rr.content, 'after retry');
  eq('429 attempts', m, 3);

  sandbox.fetch = async () => { const e = new Error('aborted'); e.name = 'AbortError'; throw e; };
  let aborted = false;
  try { await sandbox.chatCompletion([{ role: 'user', content: 'hi' }], new AbortController().signal); }
  catch (e) { aborted = e.name === 'AbortError'; }
  ok('abort propagates', aborted);

  // ---------- system prompt ----------
  sandbox.dayCtx = { todayStr: '2026-11-30', startOfNextDayDiffMs: 0 };
  const sys = sandbox.buildSystemPrompt();
  ok('system prompt has the logical day', /logical day\) is 2026-11-30/.test(sys), sys.slice(-180));
  ok('system prompt explains due_day', /due_day is 2026-11-30/.test(sys), sys.slice(-180));
  ok('system prompt has no app context', !sys.includes('App Context'));

  // ---------- host bridge (plugin.js) ----------
  ok('host not ready before init', sandbox.host.ready === false);
  sandbox.PluginAPI = {};               // iframe API surface, no secret methods
  sandbox.initHostBridge();
  ok('host ready after init', sandbox.host.ready === true);

  const seen = [];
  let secretValue = null;
  host.handler = async (message) => {
    seen.push(message);
    switch (message.type) {
      case 'secret:get': return secretValue;
      case 'secret:set': secretValue = message.value; return true;
      case 'secret:clear': secretValue = null; return true;
      case 'state:tracking': return { taskId: 't9', known: true };
      case 'chat:complete': return { ok: true, data: { choices: [{ message: { content: 'from host' } }] } };
      default: throw new Error('unknown ' + message.type);
    }
  };

  eq('hostCall secret:get', await sandbox.hostSecretGet(), null);
  await sandbox.hostSecretSet('sk-test');
  eq('hostCall secret:set', secretValue, 'sk-test');
  eq('hostSecretGet returns the value', await sandbox.hostSecretGet(), 'sk-test');
  await sandbox.hostSecretClear();
  eq('hostCall secret:clear', secretValue, null);

  eq('tracking state via host', await sandbox.resolveCurrentTaskId(), 't9');
  ok('tracking became known', sandbox.trackedKnown === true);

  secretValue = 'sk-test';
  sandbox.hasApiKey = true;
  ok('hasKey sees the secret', sandbox.hasKey() === true);

  sandbox.config = { baseUrl: 'https://api.example/v1', model: 'm', maxTokens: 100 };
  const hosted = await sandbox.chatCompletion([{ role: 'user', content: 'hi' }], new AbortController().signal);
  eq('host content', hosted.content, 'from host');
  const chatMessage = seen.filter((s) => s.type === 'chat:complete').pop();
  eq('host chat url', chatMessage.url, 'https://api.example/v1/chat/completions');
  ok('host chat body drops stream', chatMessage.body.stream === undefined);
  ok('host chat body keeps messages', Array.isArray(chatMessage.body.messages));

  // HTTP errors from the API are reported, and max_tokens is swapped on 400
  let hostChats = 0;
  host.handler = async (message) => {
    if (message.type !== 'chat:complete') return true;
    hostChats++;
    if (message.body.max_tokens) {
      return { ok: false, status: 400, message: 'status 400 Unsupported parameter: max_tokens' };
    }
    return { ok: true, data: { choices: [{ message: { content: 'host fallback' } }] } };
  };
  const hf = await sandbox.chatCompletion([{ role: 'user', content: 'hi' }], new AbortController().signal);
  eq('host param fallback content', hf.content, 'host fallback');
  eq('host param fallback calls', hostChats, 2);

  host.handler = async (message) => {
    if (message.type !== 'chat:complete') return true;
    return { ok: false, status: 401, message: 'status 401 Unauthorized' };
  };
  let httpStatus = null;
  try { await sandbox.chatCompletion([{ role: 'user', content: 'hi' }], new AbortController().signal); }
  catch (e) { httpStatus = e.status; }
  eq('host http error keeps its status', httpStatus, 401);

  // Unknown message types surface as rejections
  host.handler = async () => { throw new Error('unknown message type'); };
  let rejected = false;
  try { await sandbox.hostCall({ type: 'nope' }); } catch (e) { rejected = /unknown/i.test(e.message); }
  ok('unknown host message rejects', rejected);

  // ---------- keyed persistence ----------
  const kv = {};
  sandbox.PluginAPI.loadSyncedData = async (key) => {
    const k = key || '__legacy';
    return Object.prototype.hasOwnProperty.call(kv, k) ? kv[k] : null;
  };
  sandbox.PluginAPI.persistDataSynced = async (data, key) => {
    kv[key || '__legacy'] = data;
  };

  sandbox.config = null;
  await sandbox.saveConfig({ baseUrl: 'https://api.example/v1', model: 'm3', maxTokens: 256, apiKey: 'sk-legacy' });
  ok('settings written to its own key', !!kv.settings);
  ok('no apiKey in synced settings', JSON.parse(kv.settings).apiKey === undefined, kv.settings);
  eq('settings model kept', JSON.parse(kv.settings).model, 'm3');
  ok('legacy key held in memory only', sandbox.legacyApiKey === 'sk-legacy');

  sandbox.config = null;
  const loadedCfg = await sandbox.loadConfig();
  ok('loadConfig reads the settings key', loadedCfg === true);
  eq('loadConfig model', sandbox.config.model, 'm3');

  // ---------- conversations as separate entries ----------
  sandbox.conversations = null;
  sandbox.messages = [];
  const conv = sandbox.createConversation('New Chat');
  await new Promise((r) => setTimeout(r, 0));
  ok('conv-index written', !!kv['conv-index']);
  ok('conversation written under its key', !!kv['conv:' + conv.id]);
  sandbox.messages.push({ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' });
  await sandbox.saveActiveConversation();
  const index = JSON.parse(kv['conv-index']);
  eq('index active id', index.activeId, conv.id);
  eq('index message count', index.list[0].count, 2);
  const stored = JSON.parse(kv['conv:' + conv.id]);
  eq('stored messages', stored.messages.length, 2);

  sandbox.conversations = null;
  sandbox.messages = [];
  ok('loadConversations from the index', (await sandbox.loadConversations()) === true);
  eq('index alone loads no messages', sandbox.messages.length, 0);
  await sandbox.loadActiveMessages();
  eq('messages loaded from the key', sandbox.messages.length, 2);
  eq('loaded first message', sandbox.messages[0].content, 'hi');

  const conv2 = sandbox.createConversation('Second');
  sandbox.messages.push({ role: 'user', content: 'x' });
  await sandbox.saveActiveConversation();
  await sandbox.switchConversation(conv.id);
  eq('switch flushes and reloads', sandbox.messages.length, 2);
  ok('second conversation kept', !!kv['conv:' + conv2.id]);

  await sandbox.deleteConversation(conv2.id);
  ok('deleted conversation tombstoned', kv['conv:' + conv2.id] === '');
  ok('index after delete', JSON.parse(kv['conv-index']).list.length === 1);

  // ---------- legacy single-blob migration ----------
  kv.__legacy = JSON.stringify({
    'ai-assistant-config': { baseUrl: 'https://api.example/v1', model: 'legacy-model' },
    'ai-assistant-conversations': {
      activeId: 'c1',
      list: [{ id: 'c1', title: 'Old', createdAt: 1, updatedAt: 2, messages: [{ role: 'user', content: 'old msg' }] }],
    },
  });
  delete kv.settings;
  delete kv['conv-index'];
  delete kv['conv:c1'];
  ok('legacy store migrated', (await sandbox.migrateLegacyStore()) === true);
  eq('migrated settings', JSON.parse(kv.settings).model, 'legacy-model');
  eq('migrated conversation messages', JSON.parse(kv['conv:c1']).messages.length, 1);
  eq('migrated index', JSON.parse(kv['conv-index']).activeId, 'c1');
  eq('legacy blob freed', kv.__legacy, '{}');

  // ---------- allowedHosts guard ----------
  eq('known host is fine', sandbox.endpointHostWarning('https://api.deepseek.com/v1'), null);
  ok('unknown host explained', /not in this plugin's allowedHosts/.test(sandbox.endpointHostWarning('https://example.com/v1')), sandbox.endpointHostWarning('https://example.com/v1'));
  ok('garbage url explained', /full URL/.test(sandbox.endpointHostWarning('nonsense')));

  // ---------- get_tasks payload ----------
  sandbox.PluginAPI.getTasks = async () => ([
    { id: 'a', title: 'A', isDone: false, tagIds: [], notes: 'note-a', dueDay: null, subTaskIds: [] },
    { id: 'b', title: 'B', isDone: false, tagIds: [], notes: 'note-b', dueDay: null, subTaskIds: [] },
  ]);
  sandbox.cacheDrop();
  const gt = await sandbox.executeToolInner('get_tasks', {});
  eq('get_tasks total', gt.total, 2);
  eq('get_tasks rows', gt.tasks.length, 2);
  ok('get_tasks omits notes by default', gt.tasks[0].notes === undefined);
  sandbox.cacheDrop();
  const gt2 = await sandbox.executeToolInner('get_tasks', { include_notes: true, limit: 1 });
  eq('get_tasks notes on demand', gt2.tasks[0].notes, 'note-a');
  eq('get_tasks limit honoured', gt2.tasks.length, 1);
  eq('get_tasks total stays honest', gt2.total, 2);

  // ---------- tool schema size ----------
  const schemaBytes = JSON.stringify(sandbox.tools).length;
  ok('tool schema under 8 KB', schemaBytes < 8000, schemaBytes + ' bytes');

  // ---------- providers ----------
  sandbox.config = { provider: 'anthropic', model: 'claude-x', maxTokens: 100, baseUrl: 'https://api.anthropic.com/v1' };
  eq('anthropic chat url', sandbox.chatUrl(), 'https://api.anthropic.com/v1/messages');
  eq('anthropic models url', sandbox.modelsUrl(), 'https://api.anthropic.com/v1/models?limit=100');
  eq('anthropic auth kind', sandbox.authKind(), 'x-api-key');
  const aBody = sandbox.toAnthropicBody([
    { role: 'system', content: 'SYS' },
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_tasks', arguments: '{"limit":1}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: '{"tasks":[]}' },
    { role: 'tool', tool_call_id: 'c1', content: '{"tasks":[]}' },
  ]);
  eq('anthropic system prompt', aBody.system, 'SYS');
  eq('anthropic tool_use block', aBody.messages[1].content[0].type, 'tool_use');
  eq('anthropic tool_use input', aBody.messages[1].content[0].input.limit, 1);
  eq('anthropic tool results merged into one turn', aBody.messages[2].content.length, 2);
  eq('anthropic tool schema', !!aBody.tools[0].input_schema, true);
  eq('anthropic max_tokens', aBody.max_tokens, 100);

  sandbox.config = { provider: 'gemini', model: 'gemini-x', maxTokens: 100, baseUrl: 'https://generativelanguage.googleapis.com/v1beta' };
  eq('gemini chat url', sandbox.chatUrl(), 'https://generativelanguage.googleapis.com/v1beta/models/gemini-x:generateContent');
  eq('gemini auth kind', sandbox.authKind(), 'query');
  const gBody = sandbox.toGeminiBody([
    { role: 'system', content: 'SYS' },
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_tasks', arguments: '{"limit":1}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: '{"total":0,"tasks":[]}' },
  ]);
  eq('gemini system instruction', gBody.systemInstruction.parts[0].text, 'SYS');
  eq('gemini functionCall name', gBody.contents[1].parts[0].functionCall.name, 'get_tasks');
  eq('gemini functionResponse name', gBody.contents[2].parts[0].functionResponse.name, 'get_tasks');
  eq('gemini functionResponse payload', gBody.contents[2].parts[0].functionResponse.response.total, 0);
  eq('gemini declarations', !!gBody.tools[0].functionDeclarations, true);

  sandbox.config = { provider: 'anthropic', model: 'x', maxTokens: 10 };
  const an = sandbox.normalizeCompletion({ content: [{ type: 'text', text: 'Hi ' }, { type: 'tool_use', id: 't1', name: 'get_tasks', input: { a: 1 } }], stop_reason: 'tool_use' });
  eq('anthropic text', an.content, 'Hi ');
  eq('anthropic call name', an.tool_calls[0].function.name, 'get_tasks');
  eq('anthropic call arguments', an.tool_calls[0].function.arguments, '{"a":1}');
  eq('anthropic finish reason', an.finish, 'tool_use');

  sandbox.config = { provider: 'gemini', model: 'x', maxTokens: 10 };
  const gm = sandbox.normalizeCompletion({ candidates: [{ content: { parts: [{ text: 'Hi ' }, { functionCall: { name: 'get_tasks', args: { b: 2 } } }] }, finishReason: 'STOP' }] });
  eq('gemini text', gm.content, 'Hi ');
  eq('gemini call arguments', gm.tool_calls[0].function.arguments, '{"b":2}');
  eq('gemini finish reason', gm.finish, 'STOP');

  eq('openai style model ids', sandbox.extractModelIds({ data: [{ id: 'gpt-4o' }, { id: 'o3' }] }), ['gpt-4o', 'o3']);
  eq('gemini model ids filter', sandbox.extractModelIds({ models: [
    { name: 'models/gemini-2.0-flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
  ] }), ['gemini-2.0-flash']);

  // routing: the host message must carry the provider URL and auth scheme
  sandbox.config = { provider: 'anthropic', model: 'claude-x', maxTokens: 100, baseUrl: 'https://api.anthropic.com/v1' };
  const routed = [];
  host.handler = async (m) => {
    routed.push(m);
    return { ok: true, data: { content: [{ type: 'text', text: 'from claude' }], stop_reason: 'end_turn' } };
  };
  const claude = await sandbox.chatCompletion([{ role: 'system', content: 'S' }, { role: 'user', content: 'hi' }], new AbortController().signal);
  eq('anthropic answer', claude.content, 'from claude');
  const lastSent = routed[routed.length - 1];
  eq('anthropic routed url', lastSent.url, 'https://api.anthropic.com/v1/messages');
  eq('anthropic routed auth', lastSent.auth, 'x-api-key');
  eq('anthropic routed system', lastSent.body.system, 'S');

  sandbox.host.ready = false;
  let refused = false;
  try { await sandbox.chatCompletion([{ role: 'user', content: 'x' }], new AbortController().signal); }
  catch (e) { refused = /host script/.test(e.message); }
  ok('non-openai provider needs the host script', refused);
  sandbox.host.ready = true;

  // ---------- scroll behaviour ----------
  ok('isNearBottom without an element', sandbox.isNearBottom(null) === true);
  eq('isNearBottom at the bottom', sandbox.isNearBottom({ scrollHeight: 1000, scrollTop: 600, clientHeight: 400 }), true);
  eq('isNearBottom scrolled up', sandbox.isNearBottom({ scrollHeight: 1000, scrollTop: 100, clientHeight: 400 }), false);
  const scrolled = { scrollHeight: 1000, scrollTop: 0 };
  sandbox.stickToBottom(scrolled, true);
  eq('stickToBottom follows the stream', scrolled.scrollTop, 1000);
  const kept = { scrollHeight: 1000, scrollTop: 0 };
  sandbox.stickToBottom(kept, false);
  eq('stickToBottom leaves a reader alone', kept.scrollTop, 0);

  // ---------- schedule warnings ----------
  ok('dayScheduleWarning for a plain task', sandbox.dayScheduleWarning({ id: 't1' }) === null);
  ok('dayScheduleWarning for a due time', /scheduled time/.test(sandbox.dayScheduleWarning({ dueWithTime: 1 })), sandbox.dayScheduleWarning({ dueWithTime: 1 }));
  ok('dayScheduleWarning for a reminder', /reminder/.test(sandbox.dayScheduleWarning({ remindAt: 1 })));
  ok('dayScheduleWarning ignores nothing', sandbox.dayScheduleWarning(null) === null);

  // ---------- write tools invalidate the cache ----------
  ok('WRITE_TOOLS covers update_task', sandbox.WRITE_TOOLS.update_task === 1);
  ok('WRITE_TOOLS covers plan_tasks_for_today', sandbox.WRITE_TOOLS.plan_tasks_for_today === 1);
  ok('WRITE_TOOLS excludes get_tasks', !sandbox.WRITE_TOOLS.get_tasks);

  // ---------- watchdog ----------
  const sendSrc = src.slice(src.indexOf('async function sendMessage'));
  ok('watchdog allows a slow host request', /WATCHDOG_MS = 180000/.test(sendSrc), (sendSrc.match(/WATCHDOG_MS = \d+/) || [''])[0]);
  ok('watchdog is re-armed per round', (sendSrc.match(/touchWatchdog\(\)/g) || []).length >= 3);

  // ---------- markup ----------
  const divs = (html.match(/<div\b/g) || []).length;
  const closes = (html.match(/<\/div>/g) || []).length;
  eq('every <div> is closed', divs, closes);
  const panelStart = html.indexOf('<div id="settings-overlay"');
  const scriptStart = html.indexOf('<script>', panelStart);
  const panelHtml = html.slice(panelStart, scriptStart);
  ok('panel holds the save button', panelHtml.indexOf('settings-save') !== -1);
  eq('panel div tags balanced', (panelHtml.match(/<div\b/g) || []).length, (panelHtml.match(/<\/div>/g) || []).length);
  ok('model picker is not a native datalist', html.indexOf('<datalist id=') === -1 && html.indexOf('list="cfg-model-options"') === -1);
  ok('model dropdown elements exist', html.indexOf('id="cfg-model-list"') !== -1 && html.indexOf('id="cfg-model-toggle"') !== -1);
  // ---------- manifest ----------
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  const hosts = manifest.allowedHosts || [];
  ok('allowedHosts covers the provider list', hosts.length >= 30, hosts.length);
  const declaredHosts = new Set();
  (manifest.dataSharing || []).forEach((d) => (d.hosts || []).forEach((h) => declaredHosts.add(h)));
  eq('every allowed host is declared in dataSharing', hosts.filter((h) => !declaredHosts.has(h)), []);
  eq('panel host list mirrors the manifest', hosts.filter((h) => html.indexOf("'" + h + "'") === -1), []);
  ok('no duplicate hosts', hosts.length === new Set(hosts).size);

  console.log('PASS ' + pass + ' / FAIL ' + fails.length);
  fails.forEach((f) => console.log('  ✗ ' + f));
  process.exit(fails.length ? 1 : 0);
})().catch((e) => {
  console.error('TEST CRASH', e);
  process.exit(2);
});

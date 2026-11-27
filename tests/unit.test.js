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

const sandbox = {
  console, setTimeout, clearTimeout, AbortController, TextDecoder, TextEncoder,
  Promise, Date, Math, JSON, isNaN, parseInt, parseFloat, String, Number, Array, Object,
  fetch: null,
  document: {
    getElementById: () => null,
    createElement: () => ({
      appendChild() {}, querySelector: () => null, setAttribute() {},
      classList: { toggle() {}, add() {}, remove() {}, contains: () => false }
    })
  }
};
sandbox.window = sandbox;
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
eq('withAppContext keeps count', withCtx.length, 3);

const stripped = sandbox.withStrippedContent({ role: 'user', content: 'q\n\n---\n[App Context]\nzzz', extra: 1 });
eq('withStrippedContent strips', stripped.content, 'q');
eq('withStrippedContent keeps fields', stripped.extra, 1);

// ---------- markdown ----------
const md = sandbox.renderMarkdown;
ok('md heading', md('# Title').includes('<h1>Title</h1>'), md('# Title'));
ok('md dash list', md('- a\n- b').includes('<ul><li>a</li><li>b</li></ul>'), md('- a\n- b'));
ok('md star list', md('* a\n* b').includes('<ul><li>a</li><li>b</li></ul>'), md('* a\n* b'));
ok('md plus list', md('+ a\n+ b').includes('<ul><li>a</li><li>b</li></ul>'), md('+ a\n+ b'));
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

  // ---------- request building / retry ----------
  sandbox.config = { apiKey: 'k', baseUrl: 'https://api.example/v1', model: 'm', maxTokens: 4096 };
  const body = sandbox.buildRequestBody([{ role: 'user', content: 'x' }]);
  ok('body has no temperature when unset', body.temperature === undefined, JSON.stringify(body));
  eq('body max_tokens', body.max_tokens, 4096);
  sandbox.config.temperature = 0.3;
  eq('body temperature', sandbox.buildRequestBody([]).temperature, 0.3);

  // stream unsupported -> non-stream fallback
  const calls = [];
  sandbox.fetch = async (url, opts) => {
    const b = JSON.parse(opts.body);
    calls.push(b);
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

  // max_tokens rejected -> retry with max_completion_tokens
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

  // 429 retry then success
  let m = 0;
  sandbox.fetch = async () => {
    m++;
    if (m < 3) return { ok: false, status: 429, headers: { get: () => '0' }, text: async () => 'rate limited' };
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ choices: [{ message: { content: 'after retry' } }] }) };
  };
  const rr = await sandbox.chatCompletion([{ role: 'user', content: 'hi' }], new AbortController().signal);
  eq('429 retry content', rr.content, 'after retry');
  eq('429 attempts', m, 3);

  // abort surfaces AbortError
  sandbox.fetch = async () => { const e = new Error('aborted'); e.name = 'AbortError'; throw e; };
  let aborted = false;
  try { await sandbox.chatCompletion([{ role: 'user', content: 'hi' }], new AbortController().signal); }
  catch (e) { aborted = e.name === 'AbortError'; }
  ok('abort propagates', aborted);

  // ---------- system prompt ----------
  const sys = sandbox.buildSystemPrompt();
  ok('system prompt has fresh date', /Current date: \d{4}-\d{2}-\d{2}/.test(sys), sys.slice(-80));
  ok('system prompt has no app context', !sys.includes('App Context'));

  // ---------- host bridge transport (PluginAPI.request) ----------
  sandbox.config = { apiKey: 'k', baseUrl: 'https://api.example/v1', model: 'm', maxTokens: 100, transport: 'bridge' };
  let bridgeCalls = 0;
  sandbox.PluginAPI.request = async (url, opts) => {
    bridgeCalls++;
    eq('bridge url', url, 'https://api.example/v1/chat/completions');
    ok('bridge body drops stream', JSON.parse(JSON.stringify(opts.body)).stream === undefined);
    eq('bridge auth header', opts.headers.Authorization, 'Bearer k');
    return { choices: [{ message: { content: 'from bridge' } }] };
  };
  sandbox.fetch = async () => { throw new Error('fetch must not be used when transport=bridge'); };
  const bridged = await sandbox.chatCompletion([{ role: 'user', content: 'hi' }], new AbortController().signal);
  eq('bridge content', bridged.content, 'from bridge');
  eq('bridge calls', bridgeCalls, 1);

  console.log('PASS ' + pass + ' / FAIL ' + fails.length);
  fails.forEach((f) => console.log('  ✗ ' + f));
  process.exit(fails.length ? 1 : 0);
})().catch((e) => {
  console.error('TEST CRASH', e);
  process.exit(2);
});

/* AI Assistant — host-side controller.
 *
 * Runs in the Super Productivity renderer (via the plugin API's `new Function`
 * loader), so it can use the parts of the API that are never injected into the
 * plugin iframe: secret storage and the guarded HTTP bridge.
 *
 * The iframe (`index.html`) only talks to the UI API and to this script:
 *
 *   { type: 'secret:get' }                    -> string | null
 *   { type: 'secret:set', value }             -> true
 *   { type: 'secret:clear' }                  -> true
 *   { type: 'state:tracking' }                -> { taskId, known }
 *   { type: 'chat:complete', url, body, timeoutMs } -> { ok: true, data }
 *                                                    | { ok: false, status, message }
 *   { type: 'panel:open' }                    -> true
 *
 * Keeping the chat call here also lifts the iframe bridge's 30 s API-call cap:
 * a plain message round-trip is not bound by it.
 */
(function () {
  'use strict';

  var PLUGIN_ID = 'ai-assistant';
  var SECRET_KEY = 'openai-api-key';
  var DEFAULT_TIMEOUT_MS = 120000;

  var trackedTaskId = null; // id of the tracked task, from the last hook payload
  var trackingKnown = false; // whether the host reported any state since load

  function api() {
    return typeof PluginAPI !== 'undefined' ? PluginAPI : null;
  }

  function openPanel() {
    var p = api();
    if (!p) return;
    try {
      // Documented way to reveal a plugin's own side panel.
      p.dispatchAction({ type: '[Layout] Show PluginPanel', pluginId: PLUGIN_ID });
    } catch (e) {
      // Older hosts do not know the action; the panel is still reachable from the UI.
    }
  }

  function errorInfo(e) {
    var msg = e && e.message ? String(e.message) : String(e);
    var m = /(?:status|HTTP)\s*(\d{3})/i.exec(msg);
    return { ok: false, status: m ? parseInt(m[1], 10) : null, message: msg };
  }

  // Each provider authenticates differently: OpenAI-compatible APIs use a bearer
  // header, Anthropic an x-api-key header plus a version header, Gemini a query
  // parameter. The key never leaves this file.
  function withAuth(url, headers, kind, key) {
    if (!key) {
      return { error: { ok: false, status: 401, code: 'no-key', message: 'No API key saved on this device.' } };
    }
    if (kind === 'x-api-key') {
      headers['x-api-key'] = key;
      headers['anthropic-version'] = '2023-06-01';
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
    } else if (kind === 'query') {
      url = url + (url.indexOf('?') === -1 ? '?' : '&') + 'key=' + encodeURIComponent(key);
    } else {
      headers['Authorization'] = 'Bearer ' + key;
    }
    return { url: url, headers: headers };
  }

  var handlers = {
    'secret:get': function () {
      return api()
        .getSecret(SECRET_KEY)
        .then(function (value) {
          return value || null;
        });
    },

    'secret:set': function (message) {
      var value = String((message && message.value) || '').trim();
      if (!value) throw new Error('The API key is empty.');
      return api()
        .setSecret(SECRET_KEY, value)
        .then(function () {
          return true;
        });
    },

    'secret:clear': function () {
      return api()
        .deleteSecret(SECRET_KEY)
        .then(function () {
          return true;
        });
    },

    'state:tracking': function () {
      return { taskId: trackedTaskId, known: trackingKnown };
    },

    'panel:open': function () {
      openPanel();
      return true;
    },

    'chat:complete': function (message) {
      var p = api();
      var url = message && message.url;
      if (!url) throw new Error('chat:complete needs a url');
      return p.getSecret(SECRET_KEY).then(function (stored) {
        var prepared = withAuth(
          url,
          Object.assign({ 'Content-Type': 'application/json' }, (message && message.headers) || {}),
          (message && message.auth) || 'bearer',
          message && message.key ? String(message.key) : stored,
        );
        if (prepared.error) return prepared.error;
        return p
          .request(prepared.url, {
            method: 'POST',
            headers: prepared.headers,
            body: message.body || {},
            timeout: message.timeoutMs || DEFAULT_TIMEOUT_MS,
          })
          .then(
            function (data) {
              return { ok: true, data: data };
            },
            function (e) {
              return errorInfo(e);
            },
          );
      });
    },

    // The model picker: GET /models per provider, same auth scheme as the chat call.
    'models:list': function (message) {
      var p = api();
      var url = message && message.url;
      if (!url) throw new Error('models:list needs a url');
      return p.getSecret(SECRET_KEY).then(function (stored) {
        var prepared = withAuth(
          url,
          Object.assign({}, (message && message.headers) || {}),
          (message && message.auth) || 'bearer',
          message && message.key ? String(message.key) : stored,
        );
        if (prepared.error) return prepared.error;
        return p.request(prepared.url, {
          method: 'GET',
          headers: prepared.headers,
          timeout: message.timeoutMs || 20000,
        }).then(
          function (data) {
            return { ok: true, data: data };
          },
          function (e) {
            return errorInfo(e);
          },
        );
      });
    },
  };

  function onMessage(message) {
    var type = message && message.type;
    var handler = type && handlers[type];
    if (!handler) throw new Error('Unknown message type: ' + String(type));
    return handler(message);
  }

  function register() {
    var p = api();
    if (!p) return;

    // Inbound messages from the plugin's own iframe.
    if (typeof p.onMessage === 'function') {
      p.onMessage(onMessage);
    }

    if (typeof p.registerHook === 'function' && p.Hooks) {
      try {
        p.registerHook(p.Hooks.CURRENT_TASK_CHANGE || 'currentTaskChange', function (payload) {
          trackingKnown = true;
          trackedTaskId = payload && payload.current ? payload.current.id : null;
        });
      } catch (e) {
        console.warn('[AI Assistant] could not register the tracking hook', e);
      }
    }

    if (typeof p.registerShortcut === 'function') {
      try {
        p.registerShortcut({
          id: 'open-panel',
          label: 'AI Assistant: open chat',
          onExec: openPanel,
        });
      } catch (e) {
        console.warn('[AI Assistant] could not register the shortcut', e);
      }
    }
  }

  // Registered at load time on purpose: onReady waits for the desktop IPC
  // bridge, which never answers on the web/Android builds.
  register();
})();

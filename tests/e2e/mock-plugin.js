(function () {
  var base = window.location.origin;
  var settings = {
    baseUrl: base + '/v1',
    model: 'mock-model',
    maxTokens: 1024,
    temperature: 0.2,
    stream: false
  };
  var store = {
    settings: JSON.stringify(settings),
    'conv-index': JSON.stringify({
      activeId: 'conv_e2e',
      list: [{ id: 'conv_e2e', title: 'Plan my day', createdAt: 1795783417596, updatedAt: 1795783421007, count: 1 }]
    }),
    'conv:conv_e2e': JSON.stringify({
      id: 'conv_e2e',
      title: 'Plan my day',
      createdAt: 1795783417596,
      updatedAt: 1795783421007,
      messages: [{ role: 'user', content: 'Plan my day' }]
    })
  };
  var tasks = [
    { id: 't1', title: 'Write report', isDone: false, projectId: 'p1', tagIds: ['g1'], dueDay: '2026-11-30', timeEstimate: 3600000, timeSpent: 0, notes: 'quarterly', subTaskIds: [], parentId: null },
    { id: 't2', title: 'Call dentist', isDone: false, projectId: null, tagIds: [], dueDay: null, timeEstimate: 1800000, timeSpent: 0, notes: '', subTaskIds: [], parentId: null }
  ];
  var projects = [{ id: 'p1', title: 'Work', taskIds: ['t1'] }];
  var tags = [{ id: 'g1', title: 'urgent', color: '#f00' }];

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  window.__mockCalls = [];
  window.__persisted = null;
  window.__actions = [];
  window.__secrets = { 'openai-api-key': 'test-key' };

  window.PluginAPI = {
    cfg: { theme: 'light', appVersion: '20.1.0', platform: 'android', isDev: false },
    Hooks: {
      CURRENT_TASK_CHANGE: 'currentTaskChange',
      DAY_CHANGE: 'dayChange',
      DATA_CHANGED: 'dataChanged',
      PERSISTED_DATA_CHANGED: 'persistedDataChanged'
    },
    registerHook: function () { return true; },
    loadSyncedData: function (key) {
      var k = key || '__legacy';
      return Promise.resolve(Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null);
    },
    persistDataSynced: function (json, key) {
      window.__persisted = { key: key || null, data: json };
      store[key || '__legacy'] = json;
      try { fetch(base + '/__persist', { method: 'POST', body: JSON.stringify(window.__persisted) }); } catch (e) {}
      return Promise.resolve();
    },
    getTasks: function () { window.__mockCalls.push('getTasks'); return Promise.resolve(clone(tasks)); },
    getArchivedTasks: function () { window.__mockCalls.push('getArchivedTasks'); return Promise.resolve([]); },
    getCurrentContextTasks: function () { window.__mockCalls.push('getCurrentContextTasks'); return Promise.resolve(clone(tasks)); },
    getSelectedTask: function () { return Promise.resolve(null); },
    getActiveWorkContext: function () { return Promise.resolve({ id: 'p1', type: 'PROJECT', title: 'Work', taskIds: ['t1'] }); },
    getDayContext: function () { return Promise.resolve({ todayStr: today(), startOfNextDayDiffMs: 0 }); },
    getAllProjects: function () { window.__mockCalls.push('getAllProjects'); return Promise.resolve(clone(projects)); },
    getAllTags: function () { window.__mockCalls.push('getAllTags'); return Promise.resolve(clone(tags)); },
    addTask: function (t) {
      window.__mockCalls.push('addTask');
      var id = 't' + (tasks.length + 1);
      tasks.push({ id: id, title: t.title || '', isDone: false, projectId: t.projectId || null, parentId: t.parentId || null, tagIds: t.tagIds || [], subTaskIds: [], dueDay: t.dueDay || null, timeEstimate: t.timeEstimate || 0, timeSpent: 0, notes: t.notes || '' });
      return Promise.resolve(id);
    },
    updateTask: function (id, updates) {
      window.__mockCalls.push('updateTask');
      for (var i = 0; i < tasks.length; i++) { if (tasks[i].id === id) { for (var k in updates) tasks[i][k] = updates[k]; } }
      return Promise.resolve();
    },
    deleteTask: function (id) {
      window.__mockCalls.push('deleteTask');
      tasks = tasks.filter(function (t) { return t.id !== id; });
      return Promise.resolve();
    },
    reorderTasks: function (ids, ctx) {
      window.__mockCalls.push('reorderTasks');
      return Promise.resolve();
    },
    selectTask: function () { return Promise.resolve(); },
    startTracking: function (id) { window.__mockCalls.push('startTracking:' + id); return Promise.resolve(); },
    stopTracking: function () { window.__mockCalls.push('stopTracking'); return Promise.resolve(); },
    addProject: function () { return Promise.resolve('p2'); },
    updateProject: function () { return Promise.resolve(); },
    addTag: function () { return Promise.resolve('g2'); },
    updateTag: function () { return Promise.resolve(); },
    dispatchAction: function (a) { window.__actions.push(a); return Promise.resolve(); },
    showSnack: function (cfg) { window.__actions.push({ type: 'snack', cfg: cfg }); },
    showIndexHtmlAsView: function () {}
  };

  // Stand-in for plugin.js: answer the iframe's PLUGIN_MESSAGE round-trips.
  var SECRET_KEY = 'openai-api-key';
  function handle(message) {
    var type = message && message.type;
    if (type === 'secret:get') return Promise.resolve(window.__secrets[SECRET_KEY] || null);
    if (type === 'secret:set') { window.__secrets[SECRET_KEY] = String(message.value || ''); return Promise.resolve(true); }
    if (type === 'secret:clear') { delete window.__secrets[SECRET_KEY]; return Promise.resolve(true); }
    if (type === 'state:tracking') return Promise.resolve({ taskId: null, known: true });
    if (type === 'panel:open') return Promise.resolve(true);
    if (type === 'chat:complete') {
      var key = message.key || window.__secrets[SECRET_KEY] || '';
      var auth = message.auth || 'bearer';
      var headers = { 'Content-Type': 'application/json' };
      var url = message.url;
      if (auth === 'x-api-key') { headers['x-api-key'] = key; headers['anthropic-version'] = '2023-06-01'; }
      else if (auth === 'query') { url += (url.indexOf('?') === -1 ? '?' : '&') + 'key=' + encodeURIComponent(key); }
      else { headers['Authorization'] = 'Bearer ' + key; }
      return fetch(url, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify(message.body)
      }).then(function (resp) {
        return resp.text().then(function (text) {
          if (!resp.ok) return { ok: false, status: resp.status, message: 'status ' + resp.status + ' ' + text.slice(0, 200) };
          return { ok: true, data: JSON.parse(text) };
        });
      });
    }
    if (type === 'models:list') {
      return Promise.resolve({ ok: true, data: { data: [{ id: 'mock-model' }, { id: 'mock-model-mini' }] } });
    }
    throw new Error('Unknown message type: ' + type);
  }

  window.addEventListener('message', function (event) {
    var data = event.data || {};
    if (data.type !== 'PLUGIN_MESSAGE' || !data.messageId) return;
    Promise.resolve()
      .then(function () { return handle(data.message); })
      .then(
        function (result) {
          window.postMessage({ type: 'PLUGIN_MESSAGE_RESPONSE', messageId: data.messageId, result: result }, '*');
        },
        function (err) {
          window.postMessage({ type: 'PLUGIN_MESSAGE_ERROR', messageId: data.messageId, error: String((err && err.message) || err) }, '*');
        }
      );
  });
})();

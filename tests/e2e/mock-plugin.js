(function () {
  var base = window.location.origin;
  var store = {
    'ai-assistant-config': {
      apiKey: 'test-key',
      baseUrl: base + '/v1',
      model: 'mock-model',
      maxTokens: 1024,
      temperature: 0.2,
      stream: false
    }
  };
  var tasks = [
    { id: 't1', title: 'Write report', isDone: false, projectId: 'p1', tagIds: ['g1'], dueDay: '2026-11-30', timeEstimate: 3600000, timeSpent: 0, notes: 'quarterly', subTaskIds: [], parentId: null },
    { id: 't2', title: 'Call dentist', isDone: false, projectId: null, tagIds: [], dueDay: null, timeEstimate: 1800000, timeSpent: 0, notes: '', subTaskIds: [], parentId: null }
  ];
  var projects = [{ id: 'p1', title: 'Work', taskIds: ['t1'] }];
  var tags = [{ id: 'g1', title: 'urgent', color: '#f00' }];

  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  window.__mockCalls = [];
  window.__persisted = null;
  window.__actions = [];

  window.PluginAPI = {
    loadSyncedData: function () { return Promise.resolve(JSON.stringify(store)); },
    persistDataSynced: function (json) {
      window.__persisted = json;
      try { store = JSON.parse(json); } catch (e) {}
      try { fetch(base + '/__persist', { method: 'POST', body: json }); } catch (e) {}
      return Promise.resolve();
    },
    getTasks: function () { window.__mockCalls.push('getTasks'); return Promise.resolve(clone(tasks)); },
    getArchivedTasks: function () { window.__mockCalls.push('getArchivedTasks'); return Promise.resolve([]); },
    getCurrentContextTasks: function () { window.__mockCalls.push('getCurrentContextTasks'); return Promise.resolve(clone(tasks)); },
    getAllProjects: function () { window.__mockCalls.push('getAllProjects'); return Promise.resolve(clone(projects)); },
    getAllTags: function () { window.__mockCalls.push('getAllTags'); return Promise.resolve(clone(tags)); },
    getAppState: function () { return Promise.resolve({ currentTaskId: null }); },
    addTask: function (t) {
      window.__mockCalls.push('addTask');
      var id = 't' + (tasks.length + 1);
      var row = { id: id, title: t.title || '', isDone: false, projectId: t.projectId || null, parentId: t.parentId || null, tagIds: t.tagIds || [], subTaskIds: [], dueDay: t.dueDay || null, plannedAt: t.plannedAt || null, timeEstimate: t.timeEstimate || 0, timeSpent: 0, notes: t.notes || '' };
      tasks.push(row);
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
    addProject: function () { return Promise.resolve('p2'); },
    updateProject: function () { return Promise.resolve(); },
    addTag: function () { return Promise.resolve('g2'); },
    updateTag: function () { return Promise.resolve(); },
    dispatchAction: function (a) { window.__actions.push(a); return Promise.resolve(); },
    showSnack: function () {},
    notify: function () {},
    openDialog: function () {}
  };
})();

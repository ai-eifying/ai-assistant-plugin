// AI Assistant Plugin - Background Script
console.log('AI Assistant Plugin loaded');

// Relay LLM API calls from the iframe through the host renderer, where CORS
// does not apply: Electron's webRequest bypass (desktop) and Capacitor's
// native HTTP (mobile) both handle it. See PluginAPI.request in the SP docs.
PluginAPI.onMessage(async function (message) {
  if (!message || message.type !== 'llm') return null;
  try {
    var payload = message.payload || {};
    var apiKey = payload.apiKey;
    if (!apiKey) throw new Error('No API key configured');
    var baseUrl = (payload.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    var body = {
      model: payload.model,
      messages: payload.messages,
      tools: payload.tools,
      tool_choice: payload.tool_choice,
      max_tokens: payload.max_tokens,
      temperature: payload.temperature
    };
    return await PluginAPI.request(baseUrl + '/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + apiKey
      },
      body: JSON.stringify(body),
      responseType: 'json',
      timeout: 120000
    });
  } catch (e) {
    var msg = e && e.status
      ? 'API ' + e.status + ': ' + (typeof e.error === 'string' ? e.error : JSON.stringify(e.error || '')).slice(0, 300)
      : (e.message || String(e));
    return { __error: msg };
  }
});

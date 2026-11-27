import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765


def build_page():
    """Serve the real plugin page with a mocked PluginAPI injected."""
    src = open(os.path.join(ROOT, "..", "..", "index.html"), encoding="utf-8").read()
    marker = "\n  <script>\n    // ==================== STATE ===================="
    if marker not in src:
        raise SystemExit("index.html layout changed: marker not found")
    return src.replace(marker, '\n  <script src="mock-plugin.js"></script>' + marker, 1)


def final_text(tasks_note):
    return (
        "## Today's plan\n\n"
        "You have **2 open tasks**:\n\n"
        "- Write report (due 2026-11-30)\n"
        "- Call dentist\n\n"
        "| task | estimate |\n|---|---|\n| Write report | 1h |\n| Call dentist | 30m |\n\n"
        "```text\n" + tasks_note + "\n```\n\n"
        "> Tip: start with the report.\n"
    )


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        sys.stderr.write("[mock] " + (fmt % args) + "\n")

    def _send(self, code, body, ctype="application/json"):
        data = body.encode("utf-8") if isinstance(body, str) else body
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "POST, GET, OPTIONS")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        path = self.path.split("?")[0]
        if path in ("/", "/index.html"):
            return self._send(200, build_page().encode("utf-8"), "text/html; charset=utf-8")
        if path == "/mock-plugin.js":
            return self._send(200, open(os.path.join(ROOT, "mock-plugin.js"), "rb").read(), "application/javascript")
        if path == "/__state":
            return self._send(200, json.dumps({"ok": True}))
        return self._send(404, "not found", "text/plain")

    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length).decode("utf-8") if length else "{}"
        if self.path.split("?")[0] == "/__persist":
            with open(os.path.join(ROOT, "persisted.json"), "w", encoding="utf-8") as fh:
                fh.write(raw)
            sys.stderr.write("[mock] persisted %d bytes\n" % len(raw))
            return self._send(200, '{"ok":true}')
        if self.path.split("?")[0] != "/v1/chat/completions":
            return self._send(404, "not found", "text/plain")
        try:
            body = json.loads(raw)
        except Exception:
            return self._send(400, '{"error":{"message":"bad json"}}')

        msgs = body.get("messages", [])
        auth = self.headers.get("Authorization") or ""
        if "test-key" not in auth:
            return self._send(401, '{"error":{"message":"bad key"}}')

        has_tool_result = any(m.get("role") == "tool" for m in msgs)
        sys.stderr.write("[mock] chat: %d msgs, stream=%s, tools=%s, tool_result=%s\n" % (
            len(msgs), body.get("stream"), bool(body.get("tools")), has_tool_result))

        if not has_tool_result:
            payload = {
                "id": "chatcmpl-mock-1",
                "object": "chat.completion",
                "choices": [{
                    "index": 0,
                    "finish_reason": "tool_calls",
                    "message": {
                        "role": "assistant",
                        "content": "Let me check your tasks.",
                        "tool_calls": [{
                            "id": "call_mock_1",
                            "type": "function",
                            "function": {"name": "get_tasks", "arguments": "{\"planned_for_today\":false}"}
                        }]
                    }
                }]
            }
            return self._send(200, json.dumps(payload))

        tool_contents = [m.get("content", "") for m in msgs if m.get("role") == "tool"]
        payload = {
            "id": "chatcmpl-mock-2",
            "object": "chat.completion",
            "choices": [{
                "index": 0,
                "finish_reason": "stop",
                "message": {"role": "assistant", "content": final_text(tool_contents[0][:120] if tool_contents else "no tools")}
            }]
        }
        return self._send(200, json.dumps(payload))


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()

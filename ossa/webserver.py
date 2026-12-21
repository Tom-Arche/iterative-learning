"""`ossa web`: the Ossa page on your own computer.

Serves the same page as streetai.org/ossa, runs the world engine locally (no
internet needed), and lets you watch the runs in your runs folder live, in the
same visual world. The run API mirrors the live API on streetai.org."""
import glob, json, mimetypes, os, threading, webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from . import webui

WEB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web")
_lock = threading.Lock()


def _read(path, default=None):
    if not os.path.exists(path):
        return default
    with open(path, encoding="utf-8", errors="replace") as f:
        return f.read()


def run_payload(run_dir, since=0):
    cfg = json.loads(_read(os.path.join(run_dir, "config.json"), "{}"))
    events = []
    for l in (_read(os.path.join(run_dir, "log.jsonl"), "") or "").splitlines():
        if l.strip():
            e = json.loads(l)
            if e["n"] > since:
                events.append({k: e.get(k) for k in ("n", "day", "hour", "place", "cmd", "args", "predict", "text", "events")})
    total = since + len(events)
    quizzes = [{"at_action": q["at_action"], "day": q["day"], "correct": q["correct"]}
               for q in (json.loads(l) for l in (_read(os.path.join(run_dir, "quiz.jsonl"), "") or "").splitlines() if l.strip())]
    card = _read(os.path.join(run_dir, "scorecard.json"))
    live = _read(os.path.join(run_dir, "live.json"))
    return {"meta": {"id": os.path.basename(run_dir), "world": cfg.get("world"), "days": cfg.get("days"),
                     "quiz_every": cfg.get("quiz_every", 20), "protocol": cfg.get("protocol"), "model": cfg.get("model"),
                     "created": cfg.get("created"), "done": card is not None,
                     "live_id": json.loads(live)["id"] if live else None},
            "events": events, "total": total, "quizzes": quizzes,
            "notebook": _read(os.path.join(run_dir, "notebook.md")), "findings": _read(os.path.join(run_dir, "findings.md")),
            "scorecard": json.loads(card) if card else None}


def make_handler(runs_dir):
    class H(BaseHTTPRequestHandler):
        def log_message(self, *a): pass

        def _send(self, code, body, ctype="application/json"):
            data = body if isinstance(body, bytes) else body.encode()
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            u = urlparse(self.path); q = parse_qs(u.query)
            if u.path == "/api/ping":
                return self._send(200, json.dumps({"mode": "local"}))
            if u.path == "/api/ossa/runs":
                runs = []
                for c in sorted(glob.glob(os.path.join(runs_dir, "*", "config.json")), key=os.path.getmtime, reverse=True):
                    d = os.path.dirname(c); cfg = json.loads(_read(c))
                    n = len([l for l in (_read(os.path.join(d, "log.jsonl"), "") or "").splitlines() if l.strip()])
                    runs.append({"id": os.path.basename(d), "world": cfg.get("world"), "days": cfg.get("days"),
                                 "protocol": cfg.get("protocol"), "model": cfg.get("model"), "actions": n,
                                 "done": os.path.exists(os.path.join(d, "scorecard.json"))})
                return self._send(200, json.dumps({"runs": runs}))
            if u.path.startswith("/api/ossa/runs/"):
                name = u.path.split("/")[4]
                d = os.path.join(runs_dir, os.path.basename(name))
                if not os.path.exists(os.path.join(d, "config.json")):
                    return self._send(404, json.dumps({"error": "no such run"}))
                return self._send(200, json.dumps(run_payload(d, int(q.get("since", ["0"])[0]))))
            path = u.path
            if path in ("/", "/ossa", "/ossa/"):
                path = "/index.html"
            f = os.path.normpath(os.path.join(WEB, path.lstrip("/")))
            if not f.startswith(WEB) or not os.path.isfile(f):
                return self._send(404, "not found", "text/plain")
            with open(f, "rb") as fh:
                self._send(200, fh.read(), mimetypes.guess_type(f)[0] or "application/octet-stream")

        def do_POST(self):
            u = urlparse(self.path)
            if not u.path.startswith("/api/engine/"):
                return self._send(404, json.dumps({"error": "not found"}))
            fn = u.path.rsplit("/", 1)[1]
            allowed = {"start", "act", "answer", "finish", "watch_start", "watch_apply", "watch_key"}
            if fn not in allowed:
                return self._send(404, json.dumps({"error": "unknown function"}))
            args = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or "[]")
            with _lock:
                try:
                    out = getattr(webui, fn)(*args)
                except Exception as e:  # report engine errors to the page instead of dropping the connection
                    return self._send(500, json.dumps({"error": str(e)}))
            self._send(200, out)
    return H


def serve(port=8787, runs_dir="ossa_runs", open_browser=True, watch=None):
    os.makedirs(runs_dir, exist_ok=True)
    srv = ThreadingHTTPServer(("127.0.0.1", port), make_handler(os.path.abspath(runs_dir)))
    url = f"http://127.0.0.1:{port}/" + (f"?watch=local:{watch}" if watch else "")
    print(f"Ossa is running at {url}  (runs folder: {os.path.abspath(runs_dir)}). Press Ctrl+C to stop.")
    if open_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("Stopped.")

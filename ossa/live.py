"""Share a run live on streetai.org (opt-in with --live).

What is sent: the world number and settings, each action with its prediction and
result text, quiz scores, the agent's notebook and findings, and the final score
card. Nothing else, and never an API key. Anyone with the run's link can watch it.
If the site cannot be reached, the run continues normally and a warning is printed once.
"""
import hashlib, json, os, sys, urllib.error, urllib.request

LIVE_BASE = os.environ.get("OSSA_LIVE_URL", "https://streetai.org").rstrip("/")
CHUNK = 50
_warned = False


def _post(url, payload, timeout=8):
    req = urllib.request.Request(url, data=json.dumps(payload).encode(), method="POST",
                                 headers={"Content-Type": "application/json", "User-Agent": "ossa-live"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode() or "{}")


def _warn(msg):
    global _warned
    if not _warned:
        print(f"[ossa live] {msg} The run continues; it just isn't being shared live.", file=sys.stderr)
        _warned = True


def _path(run_dir): return os.path.join(run_dir, "live.json")


def enabled(run_dir): return os.path.exists(_path(run_dir))


def start(run_dir, protocol=None, model=None):
    """Register the run on the site. Returns the watch URL, or None if the site is unreachable."""
    with open(os.path.join(run_dir, "config.json")) as f:
        cfg = json.load(f)
    try:
        r = _post(f"{LIVE_BASE}/api/ossa/runs", {"world": cfg["world"], "days": cfg["days"], "quiz_every": cfg["quiz_every"],
                                                "protocol": protocol or cfg.get("protocol"), "model": model})
    except (urllib.error.URLError, OSError, ValueError) as e:
        _warn(f"Could not reach {LIVE_BASE} ({e}).")
        return None
    state = {"id": r["id"], "token": r["token"], "base": LIVE_BASE, "sent": 0, "quizzes": 0, "notebook": "", "findings": ""}
    with open(_path(run_dir), "w") as f:
        json.dump(state, f)
    return f"{LIVE_BASE}/ossa?watch={r['id']}"


def _digest(path):
    if not os.path.exists(path):
        return "", None
    with open(path, encoding="utf-8", errors="replace") as f:
        text = f.read()
    return hashlib.sha1(text.encode()).hexdigest(), text


def sync(run_dir, final=False):
    """Send anything new since the last sync. Safe to call after every action."""
    if not enabled(run_dir):
        return
    with open(_path(run_dir)) as f:
        s = json.load(f)
    url = f"{s['base']}/api/ossa/runs/{s['id']}/events"
    events = []
    lp = os.path.join(run_dir, "log.jsonl")
    if os.path.exists(lp):
        with open(lp, encoding="utf-8") as f:
            lines = f.readlines()
        for l in lines[s["sent"]:]:
            e = json.loads(l)
            events.append({k: e.get(k) for k in ("n", "day", "hour", "place", "cmd", "args", "predict", "text", "events")})
    quizzes = []
    qp = os.path.join(run_dir, "quiz.jsonl")
    if os.path.exists(qp):
        with open(qp, encoding="utf-8") as f:
            qs = [json.loads(l) for l in f]
        quizzes = [{"at_action": q["at_action"], "day": q["day"], "correct": q["correct"]} for q in qs[s["quizzes"]:]]
    payload = {"token": s["token"]}
    h, text = _digest(os.path.join(run_dir, "notebook.md"))
    if text is not None and h != s["notebook"]:
        payload["notebook"] = text[-200000:]
    hf, ftext = _digest(os.path.join(run_dir, "findings.md"))
    if ftext is not None and hf != s["findings"]:
        payload["findings"] = ftext[-100000:]
    if quizzes:
        payload["quizzes"] = quizzes
    if final and os.path.exists(os.path.join(run_dir, "scorecard.json")):
        with open(os.path.join(run_dir, "scorecard.json"), encoding="utf-8") as f:
            payload["scorecard"] = json.load(f)
        payload["done"] = True
    batches = [events[i:i + CHUNK] for i in range(0, len(events), CHUNK)] or [[]]
    try:
        for i, batch in enumerate(batches):
            body = dict(payload) if i == len(batches) - 1 else {"token": s["token"]}
            body["events"] = batch
            if batch or len(body) > 2:
                _post(url, body)
            s["sent"] += len(batch)
        s["quizzes"] += len(quizzes)
        if "notebook" in payload: s["notebook"] = h
        if "findings" in payload: s["findings"] = hf
    except (urllib.error.URLError, OSError, ValueError) as e:
        _warn(f"Could not send to {s['base']} ({e}).")
    with open(_path(run_dir), "w") as f:
        json.dump(s, f)


def watch_url(run_dir):
    if not enabled(run_dir):
        return None
    with open(_path(run_dir)) as f:
        s = json.load(f)
    return f"{s['base']}/ossa?watch={s['id']}"
